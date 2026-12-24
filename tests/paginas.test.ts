import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { brotliCompressSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { bancoEmbutido } from '../scripts/pglite.ts';
import { criarApp, lerProxies } from '../server/app.ts';
import { criarPrimeiroUsuario } from '../server/auth.ts';
import { migrar } from '../server/db.ts';
import { PAGINAS } from '../shared/paginas.ts';

const db = bancoEmbutido();
const dist = mkdtempSync(join(tmpdir(), 'bora-'));
const HTML = '<!doctype html><title>BORA</title>';
let app: FastifyInstance;
const navegador = { accept: 'text/html,application/xhtml+xml' };
const entrar = async (email: string, senha: string) => String((await app.inject({ method: 'POST', url: '/api/login', payload: { email, senha } })).headers['set-cookie']).split(';')[0]!;

before(async () => {
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'index.html'), HTML);
  writeFileSync(join(dist, 'assets/a-1.js'), 'let a = 1;');
  writeFileSync(join(dist, 'assets/a-1.js.br'), brotliCompressSync('let a = 1;'));
  await migrar(db);
  await criarPrimeiroUsuario(db, { nome: 'Dono', email: 'dono@exemplo.com', senha: 'senha-do-dono' });
  app = await criarApp({ db, dist, buscar: async () => { throw Object.assign(new TypeError('quebrou aqui'), { detail: 'segredo da linha' }); } });
});
after(async () => { await app.close(); await db.fechar(); rmSync(dist, { recursive: true }); });

test('a lista de páginas do servidor é a mesma das telas', () => {
  const telas = [...readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8').matchAll(/<Route path="([^"*]+)"/g)].map((m) => m[1]!);
  assert.deepEqual([...PAGINAS].sort(), telas.sort());
});

test('página que existe responde 200; a que não existe, 404 com a tela própria', async () => {
  for (const url of ['/', '/conta', '/b/abc', '/resultados/quina', '/resultados/quina/100', '/turmas/1/novo/festa?para=2']) {
    const r = await app.inject({ url, headers: navegador });
    assert.deepEqual([r.statusCode, r.body], [200, HTML], url);
  }
  for (const url of ['/nao-existe', '/turmas/1/nada/2', '/wp-login.php', '/.env']) {
    const r = await app.inject({ url, headers: navegador });
    assert.deepEqual([r.statusCode, r.body, r.headers['cache-control']], [404, HTML, 'no-cache'], url);
  }
  for (const url of ['/assets/velho.js', '/api/nada', '/nada']) {
    const r = await app.inject({ url, headers: { accept: '*/*' } });
    assert.deepEqual([r.statusCode, r.json().erro], [404, 'Endereço não encontrado.'], url);
  }
});

test('os arquivos saem comprimidos para quem aceita, e ficam guardados no navegador', async () => {
  const r = await app.inject({ url: '/assets/a-1.js', headers: { 'accept-encoding': 'br' } });
  assert.deepEqual([r.statusCode, r.headers['content-encoding']], [200, 'br']);
  assert.match(String(r.headers['cache-control']), /immutable/);
  assert.match(String(r.headers['content-type']), /javascript/);
  assert.equal((await app.inject('/assets/a-1.js')).body, 'let a = 1;');
});

test('escrever o endereço de outro jeito não escapa do limite de tentativas nem do no-store', async () => {
  const tentar = (url: string) => app.inject({ method: 'POST', url, remoteAddress: '10.7.7.7', payload: { email: 'x@exemplo.com', senha: 'errada-errada' } });
  const respostas = [];
  for (let i = 0; i < 12; i++) respostas.push(await tentar(i % 2 ? '/%61pi/login' : '/api/logi%6e'));
  assert.equal(respostas[0]!.statusCode, 401);
  assert.equal(respostas[0]!.headers['cache-control'], 'no-store');
  assert.equal(respostas.at(-1)!.statusCode, 429);
});

test('PROXIES errado impede o servidor de ligar, em vez de juntar todo mundo em um endereço só', () => {
  assert.deepEqual(['0', '1', ' 2 '].map((t) => lerProxies(t)), [0, 1, 2]);
  for (const errado of ['', 'um', '-1', '1.5', '1e3']) assert.throws(() => lerProxies(errado), /PROXIES/);
});

test('erro do servidor traz um código para todos, e os detalhes só para o dono', async (t) => {
  t.mock.method(console, 'error', () => {});
  const dono = await entrar('dono@exemplo.com', 'senha-do-dono');
  await app.inject({ method: 'POST', url: '/api/publico/conta', payload: { nome: 'Lia', email: 'lia@exemplo.com', senha: 'senha-bem-grande' } });
  await db.q('UPDATE usuarios SET aprovado = true');
  const lia = await entrar('lia@exemplo.com', 'senha-bem-grande');

  const dela = await app.inject({ url: '/api/loterias', headers: { cookie: lia } });
  assert.equal(dela.statusCode, 500);
  assert.match(dela.json().codigo, /^[0-9A-F]{8}$/);
  assert.deepEqual(Object.keys(dela.json()).sort(), ['codigo', 'erro']);
  assert.ok(!dela.body.includes('quebrou aqui'));

  const dele = (await app.inject({ url: '/api/loterias', headers: { cookie: dono } })).json();
  assert.equal(dele.tecnico.rota, 'GET /api/loterias');
  assert.match(dele.tecnico.mensagem, /quebrou aqui/);
  assert.match(dele.tecnico.pilha, /paginas\.test\.ts/);
  assert.ok(!JSON.stringify(dele).includes('segredo da linha'));

  assert.equal((await app.inject({ url: '/api/erros', headers: { cookie: lia } })).statusCode, 403);
  const lista = (await app.inject({ url: '/api/erros', headers: { cookie: dono } })).json();
  assert.ok(lista.some((e: any) => e.codigo === dela.json().codigo));
});
