import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { bancoEmbutido } from '../scripts/pglite.ts';
import { migrar } from '../server/db.ts';

const db = bancoEmbutido();
const TABELAS = ['turmas', 'pessoas', 'boloes', 'participacoes', 'jogos', 'arquivos', 'historico', 'convites'];
const antes: Record<string, number> = {};
const t: Record<string, { turma: string; pessoa: string; bolao: string }> = {};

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
  for (const { turma } of Object.values(t)) await db.q(`INSERT INTO convites (turma_id, token_hash, convidado_por, expira_em) VALUES ($1, $2, 'x', now())`, [turma, `hash-${turma}`]);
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
  for (const sql of ['SELECT * FROM usuarios', 'SELECT * FROM sessoes', 'SELECT * FROM links_senha', `UPDATE historico SET texto = 'x'`, 'DELETE FROM historico']) {
    await assert.rejects(db.turma(t.ana!.turma, (q) => q(sql)), /permission denied/, sql);
  }
});

test('nem o modo sistema liga um bolão a pessoa de outra turma', async () => {
  await assert.rejects(db.q(`INSERT INTO participacoes (turma_id, bolao_id, pessoa_id, token, cotas) VALUES ($1, $2, $3, 'z', 1)`, [t.ana!.turma, t.ana!.bolao, t.bia!.pessoa]), /foreign key/);
});
