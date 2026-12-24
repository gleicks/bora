import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { bancoEmbutido } from '../scripts/pglite.ts';
import { criarApp } from '../server/app.ts';
import { criarPrimeiroUsuario } from '../server/auth.ts';
import { migrar } from '../server/db.ts';
import { lerGoogle, RETORNO } from '../server/google.ts';

const db = bancoEmbutido();
let app: FastifyInstance;
let dono = '';
let n = 0;
/** O que o Google de mentira responde na próxima troca. */
let resposta: Record<string, unknown> = {};

async function chamar(cookie: string, metodo: string, url: string, corpo?: unknown) {
  const r = await app.inject({ method: metodo as any, url, remoteAddress: `10.1.${n >> 8}.${n++ & 255}`, headers: cookie ? { cookie } : {}, ...(corpo === undefined ? {} : { payload: corpo as any }) });
  const json = r.headers['content-type']?.toString().includes('json');
  const cookies = [r.headers['set-cookie'] ?? []].flat().map((c) => c.split(';')[0]!);
  return { status: r.statusCode, corpo: json ? r.json() : null, para: String(r.headers.location ?? ''), sessao: cookies.find((c) => /^sessao=./.test(c)) ?? '', google: cookies.find((c) => /^google=./.test(c)) ?? '' };
}
async function ok(...a: Parameters<typeof chamar>): Promise<any> {
  const r = await chamar(...a);
  assert.equal(r.status, 200, `${a[1]} ${a[2]}: ${JSON.stringify(r.corpo)}`);
  return r.corpo;
}
const conta = (nome: string) => ({ nome, email: `${nome.toLowerCase()}@exemplo.com`, senha: 'senha-bem-grande' });
const achar = async (nome: string) => (await ok(dono, 'GET', '/api/contas')).find((c: any) => c.email === `${nome.toLowerCase()}@exemplo.com`);

/** Vai ao Google e volta, como o navegador faria. Para ligar a uma conta aberta, a ida leva a senha dela. */
async function peloGoogle(dados: Record<string, unknown>, { inicio = '/api/publico/google', cookie = '', senha = '' } = {}) {
  const ida = await chamar(cookie, senha ? 'POST' : 'GET', inicio, senha ? { senha } : undefined);
  assert.equal(ida.status, senha ? 200 : 302, JSON.stringify(ida.corpo));
  if (senha) ida.para = ida.corpo.endereco;
  const q = new URL(ida.para).searchParams;
  resposta = { iss: 'https://accounts.google.com', aud: 'id-do-app', exp: Date.now() / 1000 + 600, nonce: q.get('nonce'), email_verified: true, ...dados };
  return chamar([cookie, ida.google].filter(Boolean).join('; '), 'GET', `${RETORNO}?code=abc&state=${q.get('state')}`);
}

before(async () => {
  await migrar(db);
  await criarPrimeiroUsuario(db, { nome: 'Dono Silva', email: 'dono@exemplo.com', senha: 'senha-do-dono' });
  app = await criarApp({ db, buscar: async () => null, google: { id: 'id-do-app', segredo: 's', site: 'http://localhost', trocar: async () => `x.${Buffer.from(JSON.stringify(resposta)).toString('base64url')}.x` } });
  dono = (await chamar('', 'POST', '/api/login', { email: 'dono@exemplo.com', senha: 'senha-do-dono' })).sessao;
});
after(async () => { await app.close(); await db.fechar(); });

test('cadastro espera a aprovação do dono, e só ele responde', async () => {
  await ok('', 'POST', '/api/publico/conta', conta('Lia'));
  const antes = await chamar('', 'POST', '/api/login', { email: conta('Lia').email, senha: conta('Lia').senha });
  assert.deepEqual([antes.status, antes.sessao], [403, '']);
  assert.match(antes.corpo.erro, /aprovação/);
  assert.equal((await chamar('', 'POST', '/api/login', { email: conta('Lia').email, senha: 'errada-errada' })).status, 401, 'sem a senha certa, não revela o pedido');
  assert.equal((await ok(dono, 'GET', '/api/eu')).pendentes, 1);

  const { id, aprovado } = await achar('Lia');
  assert.equal(aprovado, false);
  await ok(dono, 'POST', `/api/contas/${id}/aprovar`);
  const lia = await chamar('', 'POST', '/api/login', { email: conta('Lia').email, senha: conta('Lia').senha });
  assert.equal(lia.status, 200);
  assert.equal(lia.corpo.pendentes, 0);
  assert.deepEqual((await ok(lia.sessao, 'GET', '/api/inicio')).turmas, [], 'conta nova não vê turma nenhuma');

  await ok('', 'POST', '/api/publico/conta', conta('Teo'));
  const teo = await achar('Teo');
  assert.equal((await chamar(lia.sessao, 'POST', `/api/contas/${teo.id}/aprovar`)).status, 403);
  assert.equal((await chamar(lia.sessao, 'DELETE', `/api/contas/${teo.id}`)).status, 403);
  await ok(dono, 'DELETE', `/api/contas/${teo.id}`);
  assert.equal((await chamar(dono, 'DELETE', `/api/contas/${id}`)).status, 404, 'conta aprovada não é apagada');
});

test('cadastro com e-mail de quem já tem conta responde igual e não muda a senha', async () => {
  assert.deepEqual(await ok('', 'POST', '/api/publico/conta', { ...conta('Dono'), senha: 'senha-do-invasor' }), { ok: true });
  assert.equal((await chamar('', 'POST', '/api/login', { email: 'dono@exemplo.com', senha: 'senha-do-invasor' })).status, 401);
  await ok('', 'POST', '/api/login', { email: 'dono@exemplo.com', senha: 'senha-do-dono' });
});

test('convite vale como aprovação de um pedido em aberto', async () => {
  await ok('', 'POST', '/api/publico/conta', { ...conta('Rui'), senha: 'senha-de-outra-pessoa' });
  const { id: turma } = await ok(dono, 'POST', '/api/turmas', { nome: 'Família' });
  const { token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, {});
  assert.equal((await ok('', 'POST', `/api/publico/convite/${token}/conta`, conta('Rui'))).turmaId, turma);
  assert.equal((await chamar('', 'POST', '/api/login', { email: conta('Rui').email, senha: 'senha-de-outra-pessoa' })).status, 401);
});

test('Google: conta nova espera aprovação; com convite, entra direto na turma', async () => {
  const eva = { sub: 'g-eva', email: 'eva@exemplo.com', name: 'Eva Lima' };
  const r = await peloGoogle(eva);
  assert.deepEqual([r.para, r.sessao], ['/?google=pendente', '']);
  assert.equal((await achar('Eva')).google, true);
  await ok(dono, 'POST', `/api/contas/${(await achar('Eva')).id}/aprovar`);
  const dentro = await peloGoogle({ ...eva, email: 'novo-email@exemplo.com' });
  assert.equal(dentro.para, '/');
  const eu = await ok(dentro.sessao, 'GET', '/api/eu');
  assert.deepEqual([eu.nome, eu.temSenha, eu.temGoogle], ['Eva Lima', false, true]);
  assert.equal((await chamar(dentro.sessao, 'DELETE', '/api/google')).status, 409, 'sem senha, ficaria trancada para fora');
  assert.equal((await chamar(dentro.sessao, 'POST', '/api/senha', { atual: 'x', nova: 'senha-bem-grande' })).status, 409);
  assert.equal((await chamar('', 'POST', '/api/login', { email: eva.email, senha: 'qualquer-senha' })).status, 401);

  const { id: turma } = await ok(dono, 'POST', '/api/turmas', { nome: 'Amigos' });
  const { token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, {});
  const ivo = await peloGoogle({ sub: 'g-ivo', email: 'ivo@exemplo.com', name: 'Ivo' }, { inicio: `/api/publico/google?convite=${token}` });
  assert.equal(ivo.para, `/turmas/${turma}`);
  assert.equal((await ok(ivo.sessao, 'GET', '/api/inicio')).turmas.length, 1);
  const falso = await peloGoogle({ sub: 'g-zoe', email: 'zoe@exemplo.com', name: 'Zoe' }, { inicio: `/api/publico/google?convite=${'a'.repeat(24)}` });
  assert.deepEqual([falso.para, falso.sessao], [`/convite/${'a'.repeat(24)}`, '']);
  assert.equal(await achar('Zoe'), undefined, 'convite inválido não deixa conta para trás');
});

test('Google: o mesmo e-mail não abre uma conta que já existe; ligar exige estar nela', async () => {
  const g = { sub: 'g-dono', email: 'dono@exemplo.com', name: 'Dono' };
  const r = await peloGoogle(g);
  assert.deepEqual([r.para, r.sessao], ['/?google=ligar', '']);
  assert.equal((await chamar('', 'POST', '/api/google/ligar', { senha: 'senha-do-dono' })).status, 401);
  assert.equal((await chamar(dono, 'POST', '/api/google/ligar', { senha: 'senha-errada' })).status, 400, 'uma sessão esquecida aberta não basta para ligar outra conta Google');
  assert.equal((await peloGoogle(g, { inicio: '/api/google/ligar', cookie: dono, senha: 'senha-do-dono' })).para, '/conta?google=ligado');
  assert.equal((await ok(dono, 'GET', '/api/eu')).googleEmail, 'dono@exemplo.com');
  assert.ok((await peloGoogle(g)).sessao);
  const eva = (await peloGoogle({ sub: 'g-eva', email: 'eva@exemplo.com' })).sessao;
  assert.equal((await peloGoogle(g, { inicio: '/api/google/ligar', cookie: eva, senha: 'sem-senha' })).para, '/conta?google=outra');
  await ok(dono, 'DELETE', '/api/google');
  assert.equal((await peloGoogle(g)).para, '/?google=ligar');
});

test('Google: e-mail confirmado toma o lugar de um pedido feito por outra pessoa', async () => {
  await ok('', 'POST', '/api/publico/conta', { ...conta('Noa'), senha: 'senha-do-invasor' });
  await peloGoogle({ sub: 'g-noa', email: 'noa@exemplo.com', name: 'Noa' });
  await ok(dono, 'POST', `/api/contas/${(await achar('Noa')).id}/aprovar`);
  assert.equal((await chamar('', 'POST', '/api/login', { email: 'noa@exemplo.com', senha: 'senha-do-invasor' })).status, 401);
});

test('Google: pedido com e-mail confirmado não cede a uma senha, nem com convite', async () => {
  await peloGoogle({ sub: 'g-gil', email: 'gil@exemplo.com', name: 'Gil' });
  const { id: turma } = await ok(dono, 'POST', '/api/turmas', { nome: 'Vizinhos' });
  const { token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, {});
  const r = await chamar('', 'POST', `/api/publico/convite/${token}/conta`, { ...conta('Gil'), senha: 'senha-do-invasor' });
  assert.deepEqual([r.status, /Google/.test(r.corpo.erro)], [409, true]);
  const gil = await peloGoogle({ sub: 'g-gil', email: 'gil@exemplo.com', name: 'Gil' }, { inicio: `/api/publico/google?convite=${token}` });
  assert.equal(gil.para, `/turmas/${turma}`);
});

test('Google: recusa retorno forjado ou fora das regras', async (t) => {
  t.mock.method(console, 'error', () => {});
  const base = { sub: 'g-x', email: 'x@exemplo.com', name: 'X' };
  for (const errado of [{ aud: 'outro-app' }, { iss: 'https://mal.exemplo.com' }, { exp: 1 }, { nonce: 'outro' }, { email_verified: false }, { sub: '' }]) {
    const r = await peloGoogle({ ...base, ...errado });
    assert.deepEqual([r.para, r.sessao], ['/?google=falhou', ''], JSON.stringify(errado));
  }
  assert.equal((await chamar('', 'GET', `${RETORNO}?code=abc&state=xyz`)).para, '/?google=falhou', 'sem a tentativa neste navegador');
  const ida = await chamar('', 'GET', '/api/publico/google');
  assert.equal((await chamar(ida.google, 'GET', `${RETORNO}?code=abc&state=xyz`)).para, '/?google=falhou', 'estado trocado');
});

test('configuração do Google: vazia desliga, pela metade avisa', async () => {
  assert.equal(lerGoogle({ SITE: 'https://a.com' }), null);
  assert.throws(() => lerGoogle({ GOOGLE_ID: 'x' }), /preencha/);
  assert.throws(() => lerGoogle({ GOOGLE_ID: 'x', GOOGLE_SEGREDO: 'y', SITE: 'http://a.com' }), /SITE/);
  assert.equal(lerGoogle({ GOOGLE_ID: 'x', GOOGLE_SEGREDO: 'y', SITE: 'https://a.com/' })?.site, 'https://a.com');
  const sem = await criarApp({ db, buscar: async () => null });
  assert.equal((await sem.inject('/api/publico/entrada')).json().google, false);
  assert.equal((await sem.inject('/api/publico/google')).statusCode, 404);
  await sem.close();
});

test('listas trazem quem organiza', async () => {
  const { id: turma } = await ok(dono, 'POST', '/api/turmas', { nome: 'Lista' });
  await ok(dono, 'POST', `/api/turmas/${turma}/eventos`, { modulo: 'churrasco', titulo: 'C', em: new Date(Date.now() + 1e8).toISOString(), incluirTodos: true });
  assert.equal((await ok(dono, 'GET', `/api/turmas/${turma}`)).eventos[0].organizador, 'Dono Silva');
  assert.equal((await ok(dono, 'GET', '/api/inicio')).eventos[0].organizador, 'Dono Silva');
});
