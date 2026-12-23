import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { bancoEmbutido } from '../scripts/pglite.ts';
import { criarApp } from '../server/app.ts';
import { criarPrimeiroUsuario } from '../server/auth.ts';
import { migrar } from '../server/db.ts';
import { base32, conferirCodigo, desligar, gerarCodigo } from '../server/duas-etapas.ts';
import { RETORNO } from '../server/google.ts';

const db = bancoEmbutido();
let app: FastifyInstance;
let dono = '';
let n = 0;
let resposta: Record<string, unknown> = {};
const DONO = { email: 'dono@exemplo.com', senha: 'senha-do-dono' };

async function chamar(cookie: string, metodo: string, url: string, corpo?: unknown) {
  const r = await app.inject({ method: metodo as any, url, remoteAddress: `10.9.${n >> 8}.${n++ & 255}`, headers: cookie ? { cookie } : {}, ...(corpo === undefined ? {} : { payload: corpo as any }) });
  const cookies = [r.headers['set-cookie'] ?? []].flat().map((c) => c.split(';')[0]!);
  const pegar = (nome: string) => cookies.find((c) => c.startsWith(`${nome}=`) && c !== `${nome}=`) ?? '';
  return { status: r.statusCode, corpo: r.headers['content-type']?.toString().includes('json') ? r.json() : null, para: String(r.headers.location ?? ''), sessao: pegar('sessao'), codigo: pegar('codigo'), google: pegar('google') };
}
async function ok(...a: Parameters<typeof chamar>): Promise<any> {
  const r = await chamar(...a);
  assert.equal(r.status, 200, `${a[1]} ${a[2]}: ${JSON.stringify(r.corpo)}`);
  return r.corpo;
}
const deBase32 = (t: string) => {
  const bits = [...t].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
};
const passo = () => Math.floor(Date.now() / 30_000);
/** Esquece o último código usado, como se tivessem passado alguns intervalos. */
const depois = (email: string) => db.q('UPDATE usuarios SET totp_passo = 0 WHERE email = $1', [email]);
const errado = (certo: string) => String((Number(certo) + 1) % 1_000_000).padStart(6, '0');

async function ligar(cookie: string, senha: string) {
  const { segredo, endereco } = await ok(cookie, 'POST', '/api/duas-etapas/iniciar', { senha });
  assert.match(endereco, /^otpauth:\/\/totp\/BORA:/);
  const chave = deBase32(segredo);
  const { codigos } = await ok(cookie, 'POST', '/api/duas-etapas/ativar', { codigo: gerarCodigo(chave, passo()) });
  return { agora: () => gerarCodigo(chave, passo()), codigos: codigos as string[] };
}

before(async () => {
  await migrar(db);
  await criarPrimeiroUsuario(db, { nome: 'Dono Silva', ...DONO });
  app = await criarApp({ db, buscar: async () => null, google: { id: 'id-do-app', segredo: 's', site: 'http://localhost', trocar: async () => `x.${Buffer.from(JSON.stringify(resposta)).toString('base64url')}.x` } });
  dono = (await chamar('', 'POST', '/api/login', DONO)).sessao;
});
after(async () => { await app.close(); await db.fechar(); });

test('os códigos seguem a RFC 6238', () => {
  const segredo = Buffer.from('12345678901234567890');
  assert.equal(base32(segredo), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  for (const [s, codigo] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']] as const) {
    assert.equal(gerarCodigo(segredo, Math.floor(s / 30)), codigo);
    assert.equal(conferirCodigo(segredo, codigo, 0, s * 1000), Math.floor(s / 30));
    assert.equal(conferirCodigo(segredo, codigo, 0, (s + 30) * 1000), Math.floor(s / 30), 'relógio um pouco adiantado');
    assert.equal(conferirCodigo(segredo, codigo, 0, (s + 90) * 1000), null, 'código velho');
    assert.equal(conferirCodigo(segredo, codigo, Math.floor(s / 30), s * 1000), null, 'já usado');
  }
});

test('é opcional, exige a senha para ligar e só vale depois do primeiro código', async () => {
  assert.equal((await ok(dono, 'GET', '/api/eu')).duasEtapas, false);
  assert.equal((await chamar('', 'POST', '/api/duas-etapas/iniciar', {})).status, 401);
  assert.equal((await chamar(dono, 'POST', '/api/duas-etapas/iniciar', { senha: 'outra-senha-qualquer' })).status, 400);
  const { segredo } = await ok(dono, 'POST', '/api/duas-etapas/iniciar', { senha: DONO.senha });
  assert.ok((await chamar('', 'POST', '/api/login', DONO)).sessao, 'começar e desistir não muda a entrada');
  assert.equal((await chamar(dono, 'POST', '/api/duas-etapas/ativar', { codigo: errado(gerarCodigo(deBase32(segredo), passo())) })).status, 400);
  assert.ok(!JSON.stringify(await db.q('SELECT * FROM usuarios')).includes(segredo), 'o segredo não fica legível no banco');
});

test('com as duas etapas, a senha sozinha não abre sessão', async () => {
  const outro = (await chamar('', 'POST', '/api/login', DONO)).sessao;
  const { agora, codigos } = await ligar(dono, DONO.senha);
  assert.equal(codigos.length, 10);
  assert.equal((await chamar(outro, 'GET', '/api/eu')).status, 401, 'os outros aparelhos saem');
  assert.equal((await ok(dono, 'GET', '/api/eu')).duasEtapas, true);

  const entrada = await chamar('', 'POST', '/api/login', DONO);
  assert.deepEqual([entrada.status, entrada.corpo, entrada.sessao], [200, { etapa: 'codigo' }, '']);
  assert.equal((await chamar(entrada.codigo, 'GET', '/api/eu')).status, 401);
  assert.equal((await chamar('', 'POST', '/api/login/codigo', { codigo: agora() })).status, 410, 'sem passar pela senha');
  assert.equal((await chamar(entrada.codigo, 'POST', '/api/login/codigo', { codigo: agora() })).status, 400, 'o código usado para ligar não se repete');
  await depois(DONO.email);
  const dentro = await chamar(entrada.codigo, 'POST', '/api/login/codigo', { codigo: agora() });
  assert.equal(dentro.status, 200);
  assert.equal((await ok(dentro.sessao, 'GET', '/api/eu')).email, DONO.email);
  assert.equal((await chamar(entrada.codigo, 'POST', '/api/login/codigo', { codigo: codigos[0]! })).status, 410, 'a mesma entrada não serve de novo');

  const reserva = async (codigo: string) => (await chamar((await chamar('', 'POST', '/api/login', DONO)).codigo, 'POST', '/api/login/codigo', { codigo })).status;
  assert.equal(await reserva(codigos[0]!.toLowerCase()), 200);
  assert.equal(await reserva(codigos[0]!), 400, 'código de reserva vale uma vez');
  await depois(DONO.email);
  const novos = (await ok(dono, 'POST', '/api/duas-etapas/codigos', { codigo: agora() })).codigos;
  assert.equal(await reserva(codigos[1]!), 400, 'os anteriores param de valer');
  assert.equal(await reserva(novos[1]), 200);
});

test('cinco erros travam a conta por um tempo, mesmo mudando de rede e de entrada', async () => {
  await db.q('UPDATE usuarios SET totp_erros = 0, totp_ate = NULL');

  for (let i = 0; i < 5; i++) {
    const { codigo } = await chamar('', 'POST', '/api/login', DONO);
    assert.equal((await chamar(codigo, 'POST', '/api/login/codigo', { codigo: 'AAAAA-AAAAA' })).status, 400);
  }
  const { codigo } = await chamar('', 'POST', '/api/login', DONO);
  assert.equal((await chamar(codigo, 'POST', '/api/login/codigo', { codigo: 'AAAAA-AAAAA' })).status, 429);
  await db.q(`UPDATE usuarios SET totp_ate = now() - interval '1 second'`);
  assert.equal((await chamar(codigo, 'POST', '/api/login/codigo', { codigo: 'AAAAA-AAAAA' })).status, 400);
});

test('o Google também pede o código, e o link de senha não desliga a verificação', async () => {
  await db.q(`UPDATE usuarios SET google_sub = 'g-dono', totp_erros = 0, totp_ate = NULL WHERE email = $1`, [DONO.email]);
  const ida = await chamar('', 'GET', '/api/publico/google');
  const q = new URL(ida.para).searchParams;
  resposta = { iss: 'https://accounts.google.com', aud: 'id-do-app', exp: Date.now() / 1000 + 600, nonce: q.get('nonce'), email_verified: true, sub: 'g-dono', email: DONO.email, name: 'Dono' };
  const volta = await chamar(ida.google, 'GET', `${RETORNO}?code=abc&state=${q.get('state')}`);
  assert.deepEqual([volta.status, volta.sessao], [302, '']);
  assert.match(volta.para, /google=codigo/);
  assert.ok(volta.codigo);
});

test('o dono do servidor desliga a de outra conta, e a própria só com código ou pelo terminal', async () => {
  const lia = { nome: 'Lia', email: 'lia@exemplo.com', senha: 'senha-bem-grande' };
  await ok('', 'POST', '/api/publico/conta', lia);
  const achar = async (email: string) => (await ok(dono, 'GET', '/api/contas')).find((c: any) => c.email === email);
  const { id } = await achar(lia.email);
  await ok(dono, 'POST', `/api/contas/${id}/aprovar`);
  const sessao = (await chamar('', 'POST', '/api/login', lia)).sessao;
  await ligar(sessao, lia.senha);
  assert.equal((await achar(lia.email)).duasEtapas, true);
  const doDono = await achar(DONO.email);
  assert.equal((await chamar(sessao, 'DELETE', `/api/contas/${doDono.id}/duas-etapas`)).status, 403);
  assert.equal((await chamar(dono, 'DELETE', `/api/contas/${doDono.id}/duas-etapas`)).status, 409);

  const { token } = await ok(dono, 'POST', `/api/contas/${id}/link-senha`);
  await ok('', 'POST', '/api/publico/senha', { token, nova: 'outra-senha-grande' });
  assert.deepEqual((await chamar('', 'POST', '/api/login', { email: lia.email, senha: 'outra-senha-grande' })).corpo, { etapa: 'codigo' });
  await ok(dono, 'DELETE', `/api/contas/${id}/duas-etapas`);
  assert.ok((await chamar('', 'POST', '/api/login', { email: lia.email, senha: 'outra-senha-grande' })).sessao);

  await db.tx((q) => desligar(q, doDono.id));
  assert.ok((await chamar('', 'POST', '/api/login', DONO)).sessao);
});
