import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { bancoEmbutido } from '../scripts/pglite.ts';
import { migrar } from '../server/db.ts';

const db = bancoEmbutido();
const TABELAS = ['turmas', 'pessoas', 'boloes', 'participacoes', 'jogos', 'arquivos', 'historico', 'convites',
  'campanhas', 'campanha_jogadores', 'eventos', 'convidados', 'itens', 'despesas', 'pagamentos', 'anexos', 'restricoes_sorteio', 'presentes', 'historico_eventos', 'pedidos_cota', 'devolucoes'];
const antes: Record<string, number> = {};
const t: Record<string, { turma: string; pessoa: string; bolao: string; evento?: string }> = {};

/** Monta uma turma no formato antigo, para a migração trabalhar com dados de verdade. */
async function antiga(nome: string, email: string, contato: string) {
  const um = async (sql: string, p: unknown[]) => (await db.q(sql, p))[0]!.id as string;
  const dono = await um(`INSERT INTO usuarios (nome, email, senha_hash) VALUES ($1, $2, 'x') RETURNING id`, [nome, email]);
  const turma = await um('INSERT INTO grupos (dono_id, nome) VALUES ($1, $2) RETURNING id', [dono, `Turma ${nome}`]);
  const pessoa = await um('INSERT INTO pessoas (grupo_id, nome, email) VALUES ($1, $2, $3) RETURNING id', [turma, `Contato ${nome}`, contato]);
  const bolao = await um(`INSERT INTO boloes (grupo_id, token, titulo, loteria, sorteio_em, pagar_ate, valor_cota) VALUES ($1, $2, 'B', 'quina', now(), now(), 100) RETURNING id`, [turma, `token-${nome}`]);
  const part = await um('INSERT INTO participacoes (bolao_id, pessoa_id, token, cotas) VALUES ($1, $2, $3, 1) RETURNING id', [bolao, pessoa, `pessoal-${nome}`]);
  await db.q(`INSERT INTO jogos (bolao_id, dezenas, preco) VALUES ($1, '{1,2,3,4,5}', 300)`, [bolao]);
  await db.q(`INSERT INTO arquivos (bolao_id, participacao_id, mime, tamanho, conteudo) VALUES ($1, $2, 'image/png', 1, 'x')`, [bolao, part]);
  await db.q(`INSERT INTO historico (bolao_id, autor, texto) VALUES ($1, 'a', 'b')`, [bolao]);
  t[nome] = { turma, pessoa, bolao };
}

before(async () => {
  await migrar(db, '001_inicial.sql');
  await antiga('ana', 'ana@exemplo.com', 'ANA@exemplo.com');
  await antiga('bia', 'bia@exemplo.com', 'outra@exemplo.com');
  for (const x of ['pessoas', 'boloes', 'participacoes', 'jogos', 'arquivos', 'historico']) antes[x] = (await db.q(`SELECT count(*) AS n FROM ${x}`))[0]!.n;
  await migrar(db);
  for (const { turma, pessoa } of Object.values(t)) {
    await db.q(`INSERT INTO convites (turma_id, token_hash, convidado_por, expira_em) VALUES ($1, $2, 'x', now())`, [turma, `hash-${turma}`]);
    await db.turma(turma, async (q) => {
      const um = async (sql: string, p: unknown[]) => (await q(`${sql} RETURNING id`, p))[0]!.id as string;
      const outra = await um(`INSERT INTO pessoas (turma_id, nome) VALUES ($1, 'Outra')`, [turma]);
      const k = await um(`INSERT INTO campanhas (nome, mestre_id, inicio, frequencia) VALUES ('K', $1, now(), 'avulsa')`, [pessoa]);
      await q('INSERT INTO campanha_jogadores (campanha_id, pessoa_id, token) VALUES ($1, $2, $3)', [k, pessoa, `j-${turma}`]);
      const e = await um(`INSERT INTO eventos (modulo, token, titulo, em) VALUES ('festa', $1, 'E', now())`, [`e-${turma}`]);
      const [a, b] = [await um('INSERT INTO convidados (evento_id, pessoa_id, token) VALUES ($1, $2, $3)', [e, pessoa, `a-${turma}`]), await um('INSERT INTO convidados (evento_id, pessoa_id, token) VALUES ($1, $2, $3)', [e, outra, `b-${turma}`])];
      await q(`INSERT INTO itens (evento_id, nome, responsavel_id) VALUES ($1, 'I', $2)`, [e, a]);
      await q(`INSERT INTO despesas (evento_id, convidado_id, descricao, valor) VALUES ($1, $2, 'D', 1)`, [e, a]);
      const p = await um('INSERT INTO pagamentos (evento_id, de_id, para_id, valor) VALUES ($1, $2, $3, 1)', [e, b, a]);
      await q(`INSERT INTO anexos (evento_id, pagamento_id, mime, tamanho, conteudo) VALUES ($1, $2, 'image/png', 1, 'x')`, [e, p]);
      await q('INSERT INTO pedidos_cota (evento_id, pagamento_id, cotas, valor) VALUES ($1, $2, 1, 1)', [e, p]);
      await q('INSERT INTO devolucoes (evento_id, pagamento_id, cotas, valor) VALUES ($1, $2, 1, 1)', [e, p]);
      await q('INSERT INTO restricoes_sorteio (evento_id, de_id, para_id) VALUES ($1, $2, $3)', [e, a, b]);
      await q(`INSERT INTO presentes (evento_id, nome) VALUES ($1, 'P')`, [e]);
      await q(`INSERT INTO historico_eventos (evento_id, autor, texto) VALUES ($1, 'a', 'b')`, [e]);
      t[turma === t.ana!.turma ? 'ana' : 'bia']!.evento = e;
    });
  }
});
after(() => db.fechar());

test('a migração preserva os dados e cria um administrador por turma', async () => {
  for (const x of ['boloes', 'participacoes', 'jogos', 'arquivos', 'historico']) assert.equal((await db.q(`SELECT count(*) AS n FROM ${x}`))[0]!.n, antes[x], x);
  assert.deepEqual((await db.q('SELECT token FROM participacoes ORDER BY token')).map((l) => l.token), ['pessoal-ana', 'pessoal-bia']);
  const admins = await db.q(`SELECT p.id, p.ativo, u.email FROM pessoas p JOIN usuarios u ON u.id = p.usuario_id WHERE papel = 'admin' ORDER BY u.email`);
  assert.equal(admins.length, 2);
  assert.equal(admins[0]!.id, t.ana!.pessoa, 'o contato com o mesmo e-mail é reaproveitado');
  assert.notEqual(admins[1]!.id, t.bia!.pessoa);
  assert.equal(admins[1]!.ativo, false);
  assert.equal((await db.q('SELECT 1 FROM usuarios WHERE dono_servidor')).length, 1);
  assert.equal((await db.q('SELECT 1 FROM boloes WHERE organizador_id IS NULL')).length, 0);
});

test('dentro de uma turma, o banco esconde todas as outras', async () => {
  for (const { turma } of Object.values(t)) {
    await db.turma(turma, async (q) => {
      for (const x of TABELAS) {
        const linhas = await q(`SELECT ${x === 'turmas' ? 'id' : 'turma_id'} AS t FROM ${x}`);
        assert.ok(linhas.length > 0, `${x} vazia`);
        assert.ok(linhas.every((l) => l.t === turma), `${x} vazou`);
      }
    });
  }
  // A conexão volta ao normal depois da transação.
  assert.equal((await db.q('SELECT 1 FROM turmas')).length, 2);
});

test('escrever em outra turma é recusado ou não encontra nada', async () => {
  const { ana, bia } = t;
  await assert.rejects(db.turma(ana!.turma, (q) => q(`INSERT INTO pessoas (turma_id, nome) VALUES ($1, 'Intruso')`, [bia!.turma])), /row-level security/);
  await assert.rejects(db.turma(ana!.turma, (q) => q('UPDATE pessoas SET turma_id = $1', [bia!.turma])));
  assert.equal((await db.turma(ana!.turma, (q) => q(`UPDATE boloes SET titulo = 'X' WHERE id = $1 RETURNING id`, [bia!.bolao]))).length, 0);
});

test('contas e senhas ficam fora do alcance da turma, e o histórico só cresce', async () => {
  for (const sql of ['SELECT * FROM usuarios', 'SELECT * FROM sessoes', 'SELECT * FROM links_senha', 'SELECT * FROM segredos', `UPDATE historico_eventos SET texto = 'x'`, 'DELETE FROM historico_eventos', `UPDATE historico SET texto = 'x'`, 'DELETE FROM historico']) {
    await assert.rejects(db.turma(t.ana!.turma, (q) => q(sql)), /permission denied/, sql);
  }
});

test('nem o modo sistema liga um bolão a pessoa de outra turma', async () => {
  await assert.rejects(db.q(`INSERT INTO participacoes (turma_id, bolao_id, pessoa_id, token, cotas) VALUES ($1, $2, $3, 'z', 1)`, [t.ana!.turma, t.ana!.bolao, t.bia!.pessoa]), /foreign key/);
});

test('o comprovante de um pedido nunca vira foto do bilhete, que a turma toda vê', async () => {
  const { turma, bolao } = t.ana!;
  const [p] = await db.q('SELECT id FROM participacoes WHERE bolao_id = $1', [bolao]);
  const [d] = await db.q('INSERT INTO pedidos_cota (turma_id, bolao_id, participacao_id, cotas, valor) VALUES ($1, $2, $3, 1, 100) RETURNING id', [turma, bolao, p!.id]);
  await assert.rejects(db.q(`INSERT INTO arquivos (turma_id, bolao_id, pedido_id, mime, tamanho, conteudo) VALUES ($1, $2, $3, 'image/png', 1, 'x')`, [turma, bolao, d!.id]), /check constraint/);
  await assert.rejects(db.q('INSERT INTO pedidos_cota (turma_id, bolao_id, participacao_id, cotas, valor) VALUES ($1, $2, $3, 1, 100)', [turma, bolao, p!.id]), /um_pedido_por_participacao/);
  await assert.rejects(db.q('INSERT INTO pedidos_cota (turma_id, bolao_id, cotas, valor) VALUES ($1, $2, 1, 100)', [turma, bolao]), /check constraint/);
});

test('nenhuma tabela de turma fica sem regra de linha', async () => {
  const soltas = await db.q(`SELECT c.table_name AS t FROM information_schema.columns c JOIN pg_class p ON p.relname = c.table_name
    WHERE c.column_name = 'turma_id' AND c.table_schema = 'public' AND NOT p.relrowsecurity`);
  assert.deepEqual(soltas.map((l) => l.t), []);
  await assert.rejects(db.q(`INSERT INTO convidados (turma_id, evento_id, pessoa_id, token) VALUES ($1, $2, $3, 'z')`, [t.ana!.turma, t.ana!.evento, t.bia!.pessoa]), /foreign key/);
});

test('a migração leva as campanhas de RPG para Games', async () => {
  const b = bancoEmbutido();
  await migrar(b, '004_contas.sql');
  const um = async (sql: string, p: unknown[] = []) => (await b.q(`${sql} RETURNING id`, p))[0]!.id as string;
  const dono = await um(`INSERT INTO usuarios (nome, email, senha_hash) VALUES ('Ana', 'ana@exemplo.com', 'x')`);
  const turma = await um(`INSERT INTO turmas (nome, criador_id) VALUES ('T', $1)`, [dono]);
  await b.turma(turma, async (q) => {
    const [p] = await q(`INSERT INTO pessoas (turma_id, nome) VALUES ($1, 'Ana') RETURNING id`, [turma]);
    const [k] = await q(`INSERT INTO campanhas (nome, mestre_id, inicio, frequencia) VALUES ('Mina', $1, now(), 'avulsa') RETURNING id`, [p!.id]);
    await q(`INSERT INTO eventos (modulo, token, titulo, em, campanha_id) VALUES ('rpg', 'r', 'Mina', now(), $1), ('festa', 'f', 'Festa', now(), NULL)`, [k!.id]);
  });
  await migrar(b);
  assert.deepEqual((await b.q('SELECT modulo FROM eventos ORDER BY token')).map((e) => e.modulo), ['festa', 'jogo']);
  assert.equal((await b.q('SELECT jogo FROM campanhas'))[0]!.jogo, 'rpg');
  await assert.rejects(b.q(`UPDATE eventos SET modulo = 'jogo' WHERE token = 'f'`), /check constraint/);
  await assert.rejects(b.q(`UPDATE eventos SET modulo = 'rpg' WHERE token = 'r'`), /check constraint/);
  await b.fechar();
});
