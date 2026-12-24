import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import estaticos from '@fastify/static';
import Fastify from 'fastify';
import { lerModulos, type Modulo } from '../shared/modulos.ts';
import { PAGINAS } from '../shared/paginas.ts';
import type { Modo } from './acesso.ts';
import { LIMITE_ARQUIVO, TIPOS_ARQUIVO } from './arquivos.ts';
import { exigirDono, exigirLogin, lerSessao, rotasAuth } from './auth.ts';
import { buscarResultado, comMemoria, type BuscarCaixa } from './caixa.ts';
import type { Banco } from './db.ts';
import { rotasDuasEtapas } from './duas-etapas.ts';
import { criarRegistro } from './registro.ts';
import { rotasAvisos } from './avisos.ts';
import { rotasBoloes } from './rotas-boloes.ts';
import { rotasCampanhas } from './rotas-campanhas.ts';
import type { ConfigGoogle } from './google.ts';
import { rotasEnquetes } from './rotas-enquetes.ts';
import { rotasContas } from './rotas-contas.ts';
import { rotasMinhaConta } from './rotas-minha-conta.ts';
import { rotasConvidados } from './rotas-convidados.ts';
import { rotasConvites } from './rotas-convites.ts';
import { rotasEventos } from './rotas-eventos.ts';
import { rotasPublicas } from './rotas-publicas.ts';
import { rotasEntrada } from './rotas-entrada.ts';
import { rotasTurmas } from './rotas-turmas.ts';
import { criarTentativas, type Tentativas } from './tentativas.ts';

declare module 'fastify' {
  interface FastifyInstance {
    /** Rotas da API, como "GET /api/eu". O teste de isolamento exige que todas estejam classificadas. */
    rotas: string[];
    /** Nome do cookie de sessão. Com HTTPS, o prefixo __Host- impede que outro subdomínio o substitua. */
    cookieSessao: string;
    /** Senhas erradas de cada conta. */
    tentativas: Tentativas;
  }
}

export interface Opcoes {
  db: Banco;
  modo?: Modo;
  /** Módulos ligados. Sem informar, valem os padrões do modo. */
  modulos?: Modulo[];
  /** Exige HTTPS no cookie de sessão. */
  seguro?: boolean;
  /** Quantos proxies existem na frente do servidor. */
  proxies?: number;
  buscar?: BuscarCaixa;
  /** Entrada com o Google. Sem isso, o botão não aparece. */
  google?: ConfigGoogle | null;
  log?: boolean;
  /** Pasta com as telas prontas. */
  dist?: string;
}

/** Quantos proxies existem na frente. Com um valor errado, todas as pessoas pareceriam vir do mesmo endereço e dividiriam um só limite de tentativas de senha. */
export function lerProxies(texto: string): number {
  if (!/^\d$/.test(texto.trim())) throw new Error(`PROXIES tem "${texto}", mas precisa ser um número de 0 a 9.`);
  return Number(texto);
}

export async function criarApp({ db, modo = 'privado', modulos = lerModulos('', modo === 'publico'), seguro = false, proxies = 0, buscar = comMemoria(buscarResultado), google = null, log = false, dist = fileURLToPath(new URL('../dist/', import.meta.url)) }: Opcoes) {
  const app = Fastify({
    logger: log ? { level: 'warn' } : false,
    // Só acredita no IP informado pelos proxies que realmente existem.
    trustProxy: proxies ? (_ip: string, salto: number) => salto < proxies : false,
    bodyLimit: 256 * 1024,
    // Quem abre a conexão e não termina o pedido não a segura para sempre. Folga para fotos em internet lenta.
    requestTimeout: 120_000,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });

  const rotas: string[] = [];
  app.decorate('rotas', rotas);
  app.decorate('cookieSessao', seguro ? '__Host-sessao' : 'sessao');
  app.decorate('tentativas', criarTentativas());
  app.addHook('onRoute', (r) => {
    for (const m of [r.method].flat()) if (m !== 'HEAD' && r.url.startsWith('/api/')) rotas.push(`${m} ${r.url}`);
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'], fontSrc: ["'self'"],
        objectSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'self'"],
        upgradeInsecureRequests: seguro ? [] : null,
      },
    },
    strictTransportSecurity: seguro,
    // Os links pessoais são segredos: não podem vazar pelo cabeçalho Referer.
    referrerPolicy: { policy: 'no-referrer' },
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    max: 300, timeWindow: '1 minute',
    // Imagens e fontes não contam: várias pessoas no mesmo Wi-Fi dividem um só IP.
    // Vale a rota encontrada, e não o texto do endereço: /%61pi/login chega à mesma rota que /api/login.
    allowList: (req) => !req.routeOptions.url?.startsWith('/api/'),
    errorResponseBuilder: (_req, ctx) => Object.assign(new Error(`Muitas tentativas seguidas. Aguarde ${ctx.after.replace(/minutes?/, 'min').replace(/seconds?/, 's')} e tente de novo.`), { statusCode: ctx.statusCode }),
  });

  app.addContentTypeParser(TIPOS_ARQUIVO, { parseAs: 'buffer', bodyLimit: LIMITE_ARQUIVO }, (_req, corpo, pronto) => pronto(null, corpo));

  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Robots-Tag', 'noindex, nofollow');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    if (req.is404 || req.routeOptions.url?.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    // Barra envios disparados por outros sites com o cookie do organizador.
    const origem = req.headers.origin;
    if (origem && !['GET', 'HEAD'].includes(req.method) && URL.parse(origem)?.host !== req.headers.host) {
      return reply.code(403).send({ erro: 'Origem não permitida.' });
    }
  });

  const registro = criarRegistro();
  app.setErrorHandler(async (erro: any, req, reply) => {
    const status = erro.status ?? erro.statusCode ?? 500;
    if (erro.validation) return reply.code(400).send({ erro: 'Confira os campos preenchidos.', detalhe: erro.message });
    if (erro.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return reply.code(413).send({ erro: TIPOS_ARQUIVO.includes(req.headers['content-type'] ?? '') ? 'O arquivo passa de 6 MB. Envie uma versão menor.' : 'O texto enviado é grande demais. Envie em partes menores.' });
    if (erro.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') return reply.code(415).send({ erro: 'Envie uma foto (JPG, PNG ou WebP) ou um PDF.' });
    if (status < 500 && String(erro.code).startsWith('FST_')) return reply.code(status).send({ erro: 'O pedido chegou incompleto. Atualize a página e tente de novo.' });
    // Caractere nulo: o PostgreSQL recusa, e o engano é de quem enviou.
    if (erro.code === '22021' || erro.code === '22P05') return reply.code(400).send({ erro: 'O texto tem um caractere inválido. Apague e digite de novo.' });
    if (status >= 500 && !erro.status) {
      const { codigo, ...tecnico } = registro.anotar(`${req.method} ${req.routeOptions.url ?? '?'}`, erro);
      // Registro repetido ou espera cruzada no banco: dois pedidos mudaram a mesma coisa ao mesmo tempo, e repetir resolve.
      if (erro.code === '23505' || erro.code === '40P01') return reply.code(409).send({ erro: 'Isto acabou de mudar em outra tela. Atualize a página e tente de novo.' });
      // O caminho dos arquivos e a mensagem do banco ajudam quem ataca. Só o dono do servidor recebe; os outros passam o código a ele.
      const dono = modo === 'privado' && (await lerSessao(db, req).catch(() => undefined))?.dono_servidor;
      return reply.code(500).send({ erro: 'Algo falhou no servidor. Tente de novo em instantes.', codigo, ...(dono ? { tecnico } : {}) });
    }
    return reply.code(status).send({ erro: erro.message });
  });

  app.get('/api/saude', async () => {
    await db.q('SELECT 1');
    return { ok: true };
  });
  await app.register(rotasAuth, { db, modo, modulos, seguro });
  await app.register(rotasDuasEtapas, { db, modo, modulos, seguro });
  app.get('/api/erros', { preParsing: exigirLogin(db) }, async (req) => {
    exigirDono(req.usuario, modo);
    return registro.listar();
  });
  await app.register(rotasContas, { db, modo, seguro, google });
  await app.register(rotasMinhaConta, { db, seguro });
  await app.register(rotasAvisos, { db });
  await app.register(rotasTurmas, { db, modo, modulos });
  await app.register(rotasConvites, { db, modo, modulos, seguro });
  await app.register(rotasEventos, { db, modulos });
  await app.register(rotasCampanhas, { db, modulos });
  await app.register(rotasConvidados, { db, modulos });
  await app.register(rotasEntrada, { db, modo, modulos });
  await app.register(rotasEnquetes, { db });
  // Desligado, o módulo Bolões não tem nem rotas nem links.
  if (modulos.includes('boloes')) {
    await app.register(rotasBoloes, { db, buscar });
    await app.register(rotasPublicas, { db });
  }

  const temTelas = existsSync(dist);
  if (temTelas) {
    await app.register(estaticos, {
      // A montagem deixa uma cópia comprimida ao lado de cada arquivo de texto.
      root: dist, wildcard: false, cacheControl: false, preCompressed: true,
      setHeaders: (res, caminho) => { res.header('Cache-Control', /[\\/]assets[\\/]/.test(caminho) ? 'public, max-age=31536000, immutable' : 'no-cache'); },
    });
    for (const pagina of PAGINAS) if (pagina !== '/') app.get(pagina, (_req, reply) => reply.sendFile('index.html'));
  }
  app.setNotFoundHandler((req, reply) => {
    // Quem abre no navegador vê a tela de página não encontrada; programas recebem a resposta em JSON.
    if (temTelas && req.method === 'GET' && req.headers.accept?.includes('text/html')) return reply.code(404).sendFile('index.html');
    return reply.code(404).send({ erro: 'Endereço não encontrado.' });
  });
  return app;
}
