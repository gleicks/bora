import assert from 'node:assert/strict';
import { bancoEmbutido } from '../scripts/pglite.ts';
import { criarApp, type Opcoes } from '../server/app.ts';
import { criarPrimeiroUsuario } from '../server/auth.ts';
import { migrar } from '../server/db.ts';

export const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
export const daqui = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
export const convidado = (t: string) => `/api/publico/convidado/${t}`;
export const SENHA = 'senha-bem-grande';

/** Um servidor de teste com o dono já dentro, e atalhos para montar turmas e eventos. */
export async function cenario(opcoes: Partial<Opcoes> = {}) {
  const db = bancoEmbutido();
  await migrar(db);
  await criarPrimeiroUsuario(db, { nome: 'Dono Silva', email: 'dono@exemplo.com', senha: 'senha-do-dono' });
  const app = await criarApp({ db, buscar: async () => null, ...opcoes });
  let n = 0;

  async function chamar(cookie: string, metodo: string, url: string, corpo?: unknown) {
    const foto = Buffer.isBuffer(corpo);
    const r = await app.inject({
      // Cada chamada vem de um IP, para o limite por endereço não interferir.
      method: metodo as any, url, remoteAddress: `10.2.${(n >> 8) & 255}.${n++ & 255}`,
      headers: { ...(cookie ? { cookie } : {}), ...(foto ? { 'content-type': 'image/png' } : {}) }, ...(corpo === undefined ? {} : { payload: corpo as any }),
    });
    const cookies = [r.headers['set-cookie'] ?? []].flat().map((c) => c.split(';')[0]!);
    return { status: r.statusCode, corpo: r.headers['content-type']?.toString().includes('json') ? r.json() : null, headers: r.headers, cookies, cookie: cookies.find((c) => c.startsWith('sessao=')) ?? '' };
  }
  async function ok(...a: Parameters<typeof chamar>): Promise<any> {
    const r = await chamar(...a);
    assert.equal(r.status, 200, `${a[1]} ${a[2]}: ${JSON.stringify(r.corpo)}`);
    return r.corpo;
  }
  async function recusa(status: number, texto: RegExp, ...a: Parameters<typeof chamar>) {
    const r = await chamar(...a);
    assert.equal(r.status, status, `${a[1]} ${a[2]}: ${JSON.stringify(r.corpo)}`);
    assert.match(r.corpo.erro, texto);
  }
  const dono = (await chamar('', 'POST', '/api/login', { email: 'dono@exemplo.com', senha: 'senha-do-dono' })).cookie;

  /** Turma com estes contatos. `p` leva do primeiro nome ao cadastro. */
  async function turmaCom(...nomes: string[]) {
    const { id } = await ok(dono, 'POST', '/api/turmas', { nome: 'Amigos', pixTipo: 'email', pixChave: 'turma@exemplo.com', pixTitular: 'Turma' });
    if (nomes.length) await ok(dono, 'POST', `/api/turmas/${id}/pessoas`, { pessoas: nomes.map((nome) => ({ nome })) });
    const { pessoas } = await ok(dono, 'GET', `/api/turmas/${id}`);
    return { id: id as string, p: Object.fromEntries(pessoas.map((x: any) => [x.nome.split(' ')[0], x.id])) as Record<string, string> };
  }
  /** Cria a conta de um contato pelo convite e devolve a sessão dela. */
  async function comConta(turma: string, pessoaId: string, nome: string) {
    const { token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, { pessoaId });
    const email = `${nome.toLowerCase()}${n}@exemplo.com`;
    return { cookie: (await chamar('', 'POST', `/api/publico/convite/${token}/conta`, { nome, email, senha: SENHA })).cookie, email };
  }
  const primeiros = (l: any[]) => Object.fromEntries(l.map((x) => [x.nome.split(' ')[0], x])) as Record<string, any>;
  async function evento(turma: string, corpo: object, cookie = dono) {
    const { id } = await ok(cookie, 'POST', `/api/turmas/${turma}/eventos`, { titulo: 'Evento', em: daqui(100), incluirTodos: true, ...corpo });
    const e = await ok(cookie, 'GET', `/api/eventos/${id}`);
    return { id: id as string, e, c: primeiros(e.convidados) };
  }
  const vou = (t: string, mais: object = {}) => ok('', 'POST', `${convidado(t)}/presenca`, { resposta: 'vou', ...mais });
  /** Avisos de uma conta, do mais novo para o mais antigo. */
  const avisos = async (cookie: string) => (await ok(cookie, 'GET', '/api/avisos')).avisos as { id: number; titulo: string; texto: string; para: string; lido: boolean }[];

  return { db, app, dono, chamar, ok, recusa, turmaCom, comConta, evento, vou, avisos, primeiros, fechar: async () => { await app.close(); await db.fechar(); } };
}
export type Cenario = Awaited<ReturnType<typeof cenario>>;
