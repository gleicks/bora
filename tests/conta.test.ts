import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import test, { after, before } from 'node:test';
import { criarTentativas } from '../server/tentativas.ts';
import { cenario, convidado, daqui, SENHA, type Cenario } from './apoio.ts';

let s: Cenario;
/** O que o Google de mentira responde na próxima troca. */
let google: Record<string, unknown> = {};
before(async () => {
  s = await cenario({ google: { id: 'id-do-app', segredo: 's', site: 'http://localhost', trocar: async () => `x.${Buffer.from(JSON.stringify(google)).toString('base64url')}.x` } });
});
after(() => s.fechar());

const entrar = (email: string, senha = SENHA, cookie = '') => s.chamar(cookie, 'POST', '/api/login', { email, senha });
const contaDe = async (email: string) => (await s.ok(s.dono, 'GET', '/api/contas')).find((c: any) => c.email === email);

test('conta bloqueada cai na hora, não entra de jeito nenhum e volta com tudo ao ser desbloqueada', async () => {
  const t = await s.turmaCom('Ana Prado');
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const { id } = await contaDe(ana.email);
  const { token: link } = await s.ok(s.dono, 'POST', `/api/contas/${id}/link-senha`);
  await s.recusa(403, /./, ana.cookie, 'POST', `/api/contas/${id}/bloqueio`, { bloquear: false });
  await s.ok(s.dono, 'POST', `/api/contas/${id}/bloqueio`, { bloquear: true });
  assert.ok((await contaDe(ana.email)).bloqueadaEm);
  await s.recusa(401, /Entre/, ana.cookie, 'GET', '/api/eu');
  const certa = await entrar(ana.email);
  assert.deepEqual([certa.status, /bloqueada/.test(certa.corpo.erro), certa.cookie], [403, true, '']);
  assert.doesNotMatch((await entrar(ana.email, 'senha-errada')).corpo.erro, /bloqueada/, 'sem a senha certa, não revela o bloqueio');
  await s.recusa(404, /venceu/, '', 'POST', '/api/publico/senha', { token: link, nova: 'outra-senha-grande' });
  await s.recusa(404, /bloqueada/, s.dono, 'POST', `/api/contas/${id}/link-senha`);

  const ida = await s.chamar('', 'GET', '/api/publico/google');
  const q = new URL(String(ida.headers.location)).searchParams;
  await s.db.q(`UPDATE usuarios SET google_sub = 'g-ana' WHERE id = $1`, [id]);
  google = { iss: 'https://accounts.google.com', aud: 'id-do-app', exp: Date.now() / 1000 + 600, nonce: q.get('nonce'), email_verified: true, sub: 'g-ana', email: ana.email };
  const volta = await s.chamar(ida.cookies.find((c) => c.startsWith('google='))!, 'GET', `/api/publico/google/retorno?code=abc&state=${q.get('state')}`);
  assert.deepEqual([volta.headers.location, volta.cookie], ['/?google=bloqueada', '']);

  await s.ok(s.dono, 'POST', `/api/contas/${id}/bloqueio`, { bloquear: false });
  const { cookie } = await entrar(ana.email);
  assert.equal((await s.ok(cookie, 'GET', '/api/inicio')).turmas.length, 1);
  const dono = await contaDe('dono@exemplo.com');
  await s.recusa(409, /própria conta/, s.dono, 'POST', `/api/contas/${dono.id}/bloqueio`, { bloquear: true });
  await assert.rejects(s.db.q('UPDATE usuarios SET bloqueado_em = now() WHERE id = $1', [dono.id]), 'nem o banco aceita um servidor sem dono');
});

test('senha errada trava por conta, mesmo mudando de rede, sem trancar o aparelho de quem é dono dela', async () => {
  const t = await s.turmaCom('Beto Reis');
  const beto = await s.comConta(t.id, t.p.Beto!, 'Beto');
  const casa = await entrar(beto.email);
  const aparelho = casa.cookies.find((c) => c.startsWith('aparelho='))!;
  for (let i = 0; i < 10; i++) assert.equal((await entrar(beto.email, `errada-${i}`)).status, 401);
  assert.equal((await entrar(beto.email)).status, 429, 'nem a senha certa entra de um aparelho novo');
  assert.equal((await entrar(beto.email, SENHA, aparelho)).status, 200, 'o aparelho conhecido continua entrando');
  const [id, , assinatura] = aparelho.slice('aparelho='.length).split('.');
  assert.equal((await entrar(beto.email, SENHA, `aparelho=${id}.inventado.${assinatura}`)).status, 429, 'um cookie forjado não conta');
  for (let i = 0; i < 10; i++) await entrar(beto.email, `errada-${i}`, aparelho);
  assert.equal((await entrar(beto.email, SENHA, aparelho)).status, 429, 'e o aparelho conhecido também tem limite');
  // Um e-mail que não existe trava igual, para o limite não dizer quais existem.
  for (let i = 0; i < 10; i++) assert.equal((await entrar('ninguem@exemplo.com', 'x')).status, 401);
  assert.equal((await entrar('ninguem@exemplo.com', 'x')).status, 429);
});

test('o limite vence com o tempo, e acertar zera a conta', () => {
  let agora = 0;
  const l = criarTentativas(() => agora);
  for (let i = 0; i < 10; i++) l.tentar('a');
  assert.throws(() => l.tentar('a'), /muitas senhas/i);
  l.tentar('b');
  agora = 15 * 60_000;
  l.tentar('a');
  for (let i = 0; i < 8; i++) l.tentar('a');
  l.acertou('a');
  for (let i = 0; i < 10; i++) l.tentar('a');
});

test('hash de senha antigo continua valendo e é trocado pelo mais forte ao entrar', async () => {
  const sal = randomBytes(16);
  const antigo = `${sal.toString('base64')}:${scryptSync('senha-de-antes', sal, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 2 ** 27 }).toString('base64')}`;
  await s.db.q(`INSERT INTO usuarios (nome, email, senha_hash) VALUES ('Vera', 'vera@exemplo.com', $1)`, [antigo]);
  const hash = async () => (await s.db.q(`SELECT senha_hash FROM usuarios WHERE email = 'vera@exemplo.com'`))[0]!.senha_hash as string;
  assert.equal((await entrar('vera@exemplo.com', 'senha-errada')).status, 401);
  assert.equal(await hash(), antigo);
  assert.equal((await entrar('vera@exemplo.com', 'senha-de-antes')).status, 200);
  assert.match(await hash(), /^15\.8\.3:/);
  assert.equal((await entrar('vera@exemplo.com', 'senha-de-antes')).status, 200);
});

test('baixar os dados: só o que é da pessoa, sem a vaquinha feita para ela', async () => {
  const t = await s.turmaCom('Caio Luz', 'Duda Paz');
  const caio = await s.comConta(t.id, t.p.Caio!, 'Caio');
  await s.evento(t.id, { modulo: 'churrasco', titulo: 'Churras do bairro' });
  await s.ok(s.dono, 'POST', `/api/turmas/${t.id}/eventos`, { modulo: 'vaquinha', titulo: 'Surpresa do Caio', em: daqui(90), homenageadoId: t.p.Caio, incluirTodos: true, pixTipo: 'email', pixChave: 'a@b.co', pixTitular: 'A' });
  const r = await s.chamar(caio.cookie, 'GET', '/api/eu/dados');
  assert.match(String(r.headers['content-disposition']), /attachment/);
  assert.deepEqual([r.corpo.conta.email, r.corpo.turmas.length, r.corpo.eventos.map((e: any) => e.titulo)], [caio.email, 1, ['Churras do bairro']]);
  const texto = JSON.stringify(r.corpo);
  for (const x of ['Surpresa', 'Duda', 'senha_hash', '15.8.3']) assert.ok(!texto.includes(x), `os dados trouxeram ${x}`);
});

test('apagar a conta: pede a senha, exige outro administrador e tira os dados pessoais, mas não o histórico', async () => {
  const t = await s.turmaCom('Enzo Sá', 'Fabi Rocha');
  const enzo = await s.comConta(t.id, t.p.Enzo!, 'Enzo');
  await s.ok(s.dono, 'PUT', `/api/pessoas/${t.p.Enzo}`, { nome: 'Enzo Sá', telefone: '43 98888-2222' });
  const { c, id } = await s.evento(t.id, { modulo: 'almoco' });
  await s.ok('', 'POST', `${convidado(c.Enzo.token)}/restricao`, { restricao: 'Sem lactose', consentimento: true });
  await s.recusa(400, /senha não confere/, enzo.cookie, 'POST', '/api/eu/apagar', { senha: 'errada' });
  await s.recusa(409, /dono do servidor/, s.dono, 'POST', '/api/eu/apagar', { senha: 'senha-do-dono' });

  // Sozinho na administração, sair deixaria a turma sem ninguém.
  await s.ok(s.dono, 'PUT', `/api/pessoas/${t.p.Enzo}/papel`, { papel: 'admin' });
  await s.ok(enzo.cookie, 'PUT', `/api/pessoas/${t.p.Dono}/papel`, { papel: 'membro' });
  await s.recusa(409, /Só você administra: Amigos/, enzo.cookie, 'POST', '/api/eu/apagar', { senha: SENHA });
  await s.ok(enzo.cookie, 'PUT', `/api/pessoas/${t.p.Dono}/papel`, { papel: 'admin' });
  const r = await s.chamar(enzo.cookie, 'POST', '/api/eu/apagar', { senha: SENHA });
  assert.equal(r.status, 200);
  await s.recusa(401, /Entre/, enzo.cookie, 'GET', '/api/eu');
  assert.equal((await entrar(enzo.email)).status, 401);
  const [p] = await s.db.q('SELECT nome, telefone, usuario_id, papel, ativo FROM pessoas WHERE id = $1', [t.p.Enzo]);
  assert.deepEqual({ ...p }, { nome: 'Enzo Sá', telefone: '', usuario_id: null, papel: 'membro', ativo: false });
  assert.equal((await s.db.q('SELECT restricao FROM convidados WHERE id = $1', [c.Enzo.id]))[0]!.restricao, '');
  assert.ok((await s.ok(s.dono, 'GET', `/api/eventos/${id}`)).convidados.some((x: any) => x.nome === 'Enzo Sá'), 'o evento continua contando a história');
});

test('o aniversariante que administra não descobre a vaquinha pelas recusas', async () => {
  const t = await s.turmaCom('Gabi Nunes');
  const gabi = await s.comConta(t.id, t.p.Gabi!, 'Gabi');
  await s.ok(s.dono, 'PUT', `/api/pessoas/${t.p.Gabi}/papel`, { papel: 'admin' });
  await s.ok(s.dono, 'POST', `/api/turmas/${t.id}/eventos`, { modulo: 'vaquinha', titulo: 'Surpresa da Gabi', em: daqui(90), homenageadoId: t.p.Gabi, incluirTodos: true, pixTipo: 'email', pixChave: 'a@b.co', pixTitular: 'A' });
  const visto = JSON.stringify([
    await s.ok(gabi.cookie, 'GET', `/api/turmas/${t.id}`), await s.ok(gabi.cookie, 'GET', '/api/inicio'), await s.avisos(gabi.cookie),
    (await s.chamar(gabi.cookie, 'DELETE', `/api/pessoas/${t.p.Dono}`)).corpo, (await s.chamar(gabi.cookie, 'DELETE', `/api/turmas/${t.id}`)).corpo,
  ]);
  assert.doesNotMatch(visto, /surpresa|vaquinha/i);
});
