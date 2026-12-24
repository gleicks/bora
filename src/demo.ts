import { CONTA_DEMO } from '../shared/demo.ts';

/**
 * Entrada da demonstração, uma página da landing page sem servidor nenhum. As telas são as do sistema;
 * as respostas da API vêm do arquivo que `npm run demo:site` grava, e nada do que a pessoa muda é salvo.
 */
interface Gravacao { em: string; respostas: Record<string, unknown> }

const pedir = window.fetch.bind(window);
const { em, respostas }: Gravacao = await (await pedir(`${import.meta.env.BASE_URL}dados.json`)).json();

// O relógio parte do instante da gravação. Com o de verdade, em poucos dias todos os eventos já teriam passado.
const Relogio = Date;
const atraso = Relogio.now() - Relogio.parse(em);
window.Date = new Proxy(Relogio, {
  construct: (D, args: [], alvo) => Reflect.construct(D, args.length ? args : [D.now() - atraso], alvo),
  get: (D, nome) => (nome === 'now' ? () => D.now() - atraso : Reflect.get(D, nome)),
});

const CHAVE = 'demo-entrou';
const erro = (status: number, texto: string) => Response.json({ erro: texto }, { status });
window.fetch = async (alvo, opcoes) => {
  const url = String(alvo);
  if (!url.startsWith('/api/')) return pedir(alvo, opcoes);
  if (url === '/api/login') {
    const { email, senha } = JSON.parse(String(opcoes?.body));
    if (email.trim().toLowerCase() !== CONTA_DEMO.email || senha !== CONTA_DEMO.senha) return erro(401, 'E-mail ou senha incorretos.');
    sessionStorage.setItem(CHAVE, 'sim');
    return Response.json(respostas['/api/eu']);
  }
  if (url === '/api/logout') {
    sessionStorage.removeItem(CHAVE);
    return Response.json({ ok: true });
  }
  if ((opcoes?.method ?? 'GET') !== 'GET') return erro(403, 'Esta é uma demonstração: dá para ver tudo, mas nada é salvo.');
  if (!url.startsWith('/api/publico/') && !sessionStorage.getItem(CHAVE)) return erro(401, 'Entre para continuar.');
  return url in respostas ? Response.json(respostas[url]) : erro(404, 'Esta parte não está na demonstração.');
};

await import('./main.tsx');
