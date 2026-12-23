import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import estaticos from '@fastify/static';
import Fastify from 'fastify';
import { LIMITE_ARQUIVO, TIPOS_ARQUIVO } from './arquivos.ts';
import { rotasAuth } from './auth.ts';
import { buscarResultado, comMemoria, type BuscarCaixa } from './caixa.ts';
import type { Banco } from './db.ts';
import { rotasBoloes } from './rotas-boloes.ts';
import { rotasGrupos } from './rotas-grupos.ts';
import { rotasPublicas } from './rotas-publicas.ts';

export interface Opcoes {
  db: Banco;
  /** Exige HTTPS no cookie de sessão. */
  seguro?: boolean;
  /** Quantos proxies existem na frente do servidor. */
  proxies?: number;
  buscar?: BuscarCaixa;
  log?: boolean;
}

export async function criarApp({ db, seguro = false, proxies = 0, buscar = comMemoria(buscarResultado), log = false }: Opcoes) {
  const app = Fastify({
    logger: log ? { level: 'warn' } : false,
    // Só acredita no IP informado pelos proxies que realmente existem.
    trustProxy: proxies ? (_ip: string, salto: number) => salto < proxies : false,
    bodyLimit: 256 * 1024,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'],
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
    errorResponseBuilder: (_req, ctx) => Object.assign(new Error(`Muitas tentativas seguidas. Aguarde ${ctx.after.replace(/minutes?/, 'min').replace(/seconds?/, 's')} e tente de novo.`), { statusCode: ctx.statusCode }),
  });

  app.addContentTypeParser(TIPOS_ARQUIVO, { parseAs: 'buffer', bodyLimit: LIMITE_ARQUIVO }, (_req, corpo, pronto) => pronto(null, corpo));

  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Robots-Tag', 'noindex, nofollow');
    if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    // Barra envios disparados por outros sites com o cookie do organizador.
    const origem = req.headers.origin;
    if (origem && !['GET', 'HEAD'].includes(req.method) && URL.parse(origem)?.host !== req.headers.host) {
      return reply.code(403).send({ erro: 'Origem não permitida.' });
    }
  });

  app.setErrorHandler((erro: any, req, reply) => {
    const status = erro.status ?? erro.statusCode ?? 500;
    if (erro.validation) return reply.code(400).send({ erro: 'Confira os campos preenchidos.', detalhe: erro.message });
    if (erro.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return reply.code(413).send({ erro: 'O arquivo passa de 6 MB. Envie uma versão menor.' });
    if (erro.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') return reply.code(415).send({ erro: 'Envie uma foto (JPG, PNG ou WebP) ou um PDF.' });
    if (status >= 500 && !erro.status) {
      console.error(`${req.method} ${req.routeOptions.url ?? '?'} falhou:`, erro);
      return reply.code(500).send({ erro: 'Algo falhou no servidor. Tente de novo em instantes.' });
    }
    return reply.code(status).send({ erro: erro.message });
  });

  app.get('/api/saude', async () => {
    await db.q('SELECT 1');
    return { ok: true };
  });
  await app.register(rotasAuth, { db, seguro });
  await app.register(rotasGrupos, { db });
  await app.register(rotasBoloes, { db, buscar });
  await app.register(rotasPublicas, { db });

  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  if (existsSync(dist)) {
    await app.register(estaticos, {
      root: dist, wildcard: false, cacheControl: false,
      setHeaders: (res, caminho) => { res.header('Cache-Control', caminho.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'); },
    });
  }
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/') || req.method !== 'GET' || !existsSync(dist)) return reply.code(404).send({ erro: 'Endereço não encontrado.' });
    return reply.sendFile('index.html');
  });
  return app;
}
