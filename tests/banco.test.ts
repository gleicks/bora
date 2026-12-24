import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import test from 'node:test';
import { bancoEmbutido } from '../scripts/pglite.ts';
import { criarApp } from '../server/app.ts';
import { criarPrimeiroUsuario } from '../server/auth.ts';
import { bancoPostgres, migrar, naTurma, type Banco, type Consulta } from '../server/db.ts';

const mensagem = (tipo: string, corpo: Buffer) => {
  const tamanho = Buffer.alloc(4);
  tamanho.writeInt32BE(corpo.length + 4);
  return Buffer.concat([Buffer.from(tipo), tamanho, corpo]);
};
const pronto = (estado: string) => mensagem('Z', Buffer.from(estado));

/** Fala o mínimo do protocolo do PostgreSQL: aceita a conexão, responde ao BEGIN e cai no comando seguinte. */
async function bancoQueCai() {
  const aberturas: string[] = [];
  const servidor = createServer((s) => {
    s.on('error', () => {});
    s.once('data', (abertura) => {
      aberturas.push(abertura.toString('latin1', 8));
      s.write(Buffer.concat([mensagem('R', Buffer.alloc(4)), pronto('I')]));
      s.on('data', (d) => { if (d.includes('BEGIN')) s.write(Buffer.concat([mensagem('C', Buffer.from('BEGIN\0')), pronto('T')])); else s.destroy(); });
    });
  }).listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  // Se o teste falhar, o servidor falso não segura o processo.
  servidor.unref();
  return { aberturas, endereco: `postgres://bora:x@127.0.0.1:${(servidor.address() as AddressInfo).port}/bora` };
}

test('o banco cair no meio de uma transação falha só aquele pedido, e nenhum comando espera para sempre', async (t) => {
  t.mock.method(console, 'error', () => {});
  const falso = await bancoQueCai();
  process.env.DATABASE_URL = falso.endereco;
  const db = bancoPostgres();
  // Sem ouvir a queda, o processo inteiro terminaria aqui.
  for (let i = 0; i < 2; i++) await assert.rejects(db.tx((q) => q('SELECT 1')), /terminated|closed|reset/i);
  assert.equal(falso.aberturas.length, 2, 'a conexão que caiu não é usada de novo');
  assert.match(falso.aberturas[0]!, /statement_timeout\0\d+/);
  await db.fechar();
});

test('gravar muita gente de uma vez não faz uma ida ao banco por pessoa, e a ordem digitada fica', async () => {
  const cru = bancoEmbutido();
  let idas = 0;
  const contando = (q: Consulta): Consulta => (sql, params) => { idas++; return q(sql, params); };
  const tx: Banco['tx'] = (fn) => cru.tx((q) => fn(contando(q)));
  const db: Banco = { ...cru, q: contando(cru.q), tx, turma: naTurma(tx) };
  await migrar(db);
  await criarPrimeiroUsuario(db, { nome: 'Dono Silva', email: 'dono@exemplo.com', senha: 'senha-do-dono' });
  const app = await criarApp({ db, buscar: async () => null });
  const entrada = await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'dono@exemplo.com', senha: 'senha-do-dono' } });
  const cookie = String(entrada.headers['set-cookie']).split(';')[0]!;
  const daqui = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

  /** Passa por todas as telas que gravam em lista e devolve quantas consultas cada uma fez. */
  async function gastos(pessoas: number) {
    const contas: Record<string, number> = {};
    const ok = async (metodo: 'GET' | 'POST', url: string, payload?: object, nome?: string) => {
      idas = 0;
      const r = await app.inject({ method: metodo, url, headers: { cookie }, ...(payload ? { payload } : {}) });
      assert.equal(r.statusCode, 200, `${metodo} ${url}: ${r.body}`);
      if (nome) contas[nome] = idas;
      return r.json();
    };
    const { id: turma } = await ok('POST', '/api/turmas', { nome: 'Amigos', pixTipo: 'email', pixChave: 'turma@exemplo.com', pixTitular: 'Turma' });
    await ok('POST', `/api/turmas/${turma}/pessoas`, { pessoas: Array.from({ length: pessoas }, (_, i) => ({ nome: `Pessoa ${i}`, telefone: `4399999${1000 + i}` })) }, 'pessoas');
    const ids = (await ok('GET', `/api/turmas/${turma}`)).pessoas.map((p: any) => p.id) as string[];

    const { id: evento } = await ok('POST', `/api/turmas/${turma}/eventos`, { modulo: 'churrasco', titulo: 'Churrasco', em: daqui(100), incluirTodos: true }, 'evento');
    const itens = Array.from({ length: pessoas }, (_, i) => ({ nome: `Item ${(i * 7) % pessoas}, "com" {tudo}`, quantidade: `${i}` }));
    const e = await ok('POST', `/api/eventos/${evento}/itens`, { itens }, 'itens');
    assert.deepEqual(e.itens.map((i: any) => [i.nome, i.quantidade]), itens.map((i) => [i.nome, i.quantidade]));
    assert.equal(e.convidados.length, ids.length);
    assert.equal(new Set(e.convidados.map((c: any) => c.token)).size, ids.length, 'cada um com o seu link');

    const { id: amigo } = await ok('POST', `/api/turmas/${turma}/eventos`, { modulo: 'amigo', titulo: 'Amigo', em: daqui(100), incluirTodos: true });
    await cru.q(`UPDATE convidados SET resposta = 'vou' WHERE evento_id = $1`, [amigo]);
    await ok('POST', `/api/eventos/${amigo}/sorteio`, undefined, 'sorteio');
    assert.equal((await cru.q('SELECT count(DISTINCT tirou) AS n FROM convidados WHERE evento_id = $1', [amigo]))[0]!.n, ids.length);

    const bolao = { titulo: 'Mega', loteria: 'megasena', sorteioEm: daqui(48), pagarAte: daqui(24), valorCota: 2000 };
    const { id: todos } = await ok('POST', `/api/turmas/${turma}/boloes`, { ...bolao, incluirTodos: true }, 'bolão');
    const jogos = Array.from({ length: pessoas }, (_, i) => ({ dezenas: i % 2 ? [1, 2, 3, 4, 5, 60 - i] : [1, 2, 3, 4, 5, 6, 59 - i] }));
    const b = await ok('POST', `/api/boloes/${todos}/jogos`, { jogos }, 'jogos do bolão');
    assert.deepEqual(b.jogos.map((j: any) => j.dezenas), jogos.map((j) => j.dezenas));
    const { id: vazio } = await ok('POST', `/api/turmas/${turma}/boloes`, bolao);
    const v = await ok('POST', `/api/boloes/${vazio}/participacoes`, { pessoaIds: ids, cotas: 3 }, 'participantes');
    assert.deepEqual([v.participacoes.length, ...new Set(v.participacoes.map((p: any) => p.cotas))], [ids.length, 3]);

    const [mestre, ...outros] = ids;
    const metade = Math.floor(outros.length / 2);
    const jogo = { nome: 'Mina', jogo: 'rpg', mestreId: mestre, inicio: daqui(24), frequencia: 'semanal' };
    const { id: campanha } = await ok('POST', `/api/turmas/${turma}/campanhas`, { ...jogo, jogadorIds: outros.slice(0, metade) }, 'jogo');
    const k = await ok('POST', `/api/campanhas/${campanha}/jogadores`, { pessoaIds: outros.slice(metade) }, 'jogadores');
    assert.equal(k.jogadores.length, ids.length);
    assert.deepEqual(k.sessoes.map((s: any) => s.presencas.length), Array(8).fill(ids.length));
    await ok('POST', `/api/jogadores/${k.jogadores[0].id}/novo-link`, undefined, 'novo link');
    return contas;
  }
  assert.deepEqual(await gastos(30), await gastos(6));
  await app.close();
  await db.fechar();
});
