import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { criarApp } from '../server/app.ts';
import { criarPrimeiroUsuario } from '../server/auth.ts';
import { migrar } from '../server/db.ts';
import { bancoEmbutido } from '../scripts/pglite.ts';
import { arquivoAgenda, linkAgendaDoCelular, linkGoogleAgenda } from '../shared/agenda.ts';

const db = bancoEmbutido();
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
let app: FastifyInstance;
let dono = '';
let n = 0;

async function chamar(cookie: string, metodo: string, url: string, corpo?: unknown, a = app, tipo = Buffer.isBuffer(corpo) ? 'image/png' : '') {
  const r = await a.inject({ method: metodo as any, url, remoteAddress: `10.9.${(n >> 8) & 255}.${n++ & 255}`, headers: { ...(cookie ? { cookie } : {}), ...(tipo ? { 'content-type': tipo } : {}) }, ...(corpo === undefined ? {} : { payload: corpo as any }) });
  return { status: r.statusCode, corpo: r.headers['content-type']?.toString().includes('json') ? r.json() : null, cookie: String(r.headers['set-cookie'] ?? '').split(';')[0]!, inteiro: String(r.headers['set-cookie'] ?? ''), cabecalhos: r.headers };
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
const daqui = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const pub = (t: string) => `/api/publico/convidado/${t}`;
async function turmaCom(...nomes: string[]) {
  const { id } = await ok(dono, 'POST', '/api/turmas', { nome: 'Amigos' });
  if (nomes.length) await ok(dono, 'POST', `/api/turmas/${id}/pessoas`, { pessoas: nomes.map((nome) => ({ nome })) });
  const { pessoas } = await ok(dono, 'GET', `/api/turmas/${id}`);
  return { id: id as string, p: Object.fromEntries(pessoas.map((x: any) => [x.nome.split(' ')[0], x.id])) as Record<string, string> };
}
async function comConta(turma: string, nome: string, pessoaId?: string) {
  const { token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, pessoaId ? { pessoaId } : {});
  return (await chamar('', 'POST', `/api/publico/convite/${token}/conta`, { nome, email: `s${n}@exemplo.com`, senha: 'senha-bem-grande' })).cookie;
}
async function evento(turma: string, corpo: object, cookie = dono) {
  const { id } = await ok(cookie, 'POST', `/api/turmas/${turma}/eventos`, { titulo: 'Evento', em: daqui(100), incluirTodos: true, ...corpo });
  const e = await ok(cookie, 'GET', `/api/eventos/${id}`);
  return { id: id as string, e, c: Object.fromEntries(e.convidados.map((x: any) => [x.nome.split(' ')[0], x])) as Record<string, any> };
}

before(async () => {
  await migrar(db);
  await criarPrimeiroUsuario(db, { nome: 'Dono Silva', email: 'dono@exemplo.com', senha: 'senha-do-dono' });
  app = await criarApp({ db, buscar: async () => null });
  dono = (await chamar('', 'POST', '/api/login', { email: 'dono@exemplo.com', senha: 'senha-do-dono' })).cookie;
});
after(async () => { await app.close(); await db.fechar(); });

test('restrição alimentar não volta pela página pessoal, que o administrador também consegue abrir', async () => {
  const t = await turmaCom('Ana Prado', 'Rui Melo');
  const rui = await comConta(t.id, 'Rui', t.p.Rui);
  const { id, c } = await evento(t.id, { modulo: 'almoco' }, rui);
  const eu = await ok('', 'POST', `${pub(c.Ana.token)}/restricao`, { restricao: 'camarao', consentimento: true });
  assert.equal(eu.eu.temRestricao, true);
  const doAdmin = await ok(dono, 'GET', `/api/eventos/${id}`);
  const link = doAdmin.convidados.find((x: any) => x.nome === 'Ana Prado').token;
  assert.ok(!JSON.stringify([eu, doAdmin, await ok(dono, 'GET', pub(link))]).includes('camarao'));
  assert.ok(JSON.stringify(await ok(rui, 'GET', `/api/eventos/${id}`)).includes('camarao'), 'quem organiza vê');
  assert.equal((await ok('', 'POST', `${pub(c.Ana.token)}/restricao`, { restricao: '', consentimento: false })).eu.temRestricao, false);
});

test('sem conta, o servidor recusa antes de ler o corpo', async () => {
  const id = '00000000-0000-4000-8000-000000000000';
  // Um corpo grande demais ou inválido só daria 413 ou 400 se tivesse sido lido.
  await recusa(401, /Entre/, '', 'POST', `/api/boloes/${id}/bilhetes`, Buffer.alloc(7 * 1024 * 1024));
  await recusa(401, /Entre/, '', 'POST', `/api/eventos/${id}/itens`, '{quebrado', app, 'application/json');
  await recusa(401, /Entre/, '', 'POST', `/api/turmas/${id}/convites`, '{quebrado', app, 'application/json');
});

test('trocar o link fecha o anterior na hora', async () => {
  const t = await turmaCom('Ana Prado');
  const { id, e, c } = await evento(t.id, { modulo: 'churrasco' });
  const depois = await ok(dono, 'POST', `/api/convidados/${c.Ana.id}/novo-link`);
  const novo = depois.convidados.find((x: any) => x.id === c.Ana.id).token;
  assert.equal((await chamar('', 'GET', pub(c.Ana.token))).status, 404);
  await ok('', 'GET', pub(novo));
  const geral = (await ok(dono, 'POST', `/api/eventos/${id}/novo-link`)).token;
  assert.equal((await chamar('', 'GET', `/api/publico/evento/${e.token}`)).status, 404);
  const texto = JSON.stringify(await ok('', 'GET', `/api/publico/evento/${geral}`));
  assert.ok(texto.includes('Trocou o link pessoal') && !texto.includes(novo) && !texto.includes('Prado'));

  const { id: k } = await ok(dono, 'POST', `/api/turmas/${t.id}/campanhas`, { nome: 'K', jogo: 'rpg', mestreId: t.p.Dono, inicio: daqui(24), frequencia: 'semanal', jogadorIds: [t.p.Ana] });
  const j = (await ok(dono, 'GET', `/api/campanhas/${k}`)).jogadores.find((x: any) => x.nome === 'Ana Prado');
  const [sessao] = await db.q('SELECT c.token FROM convidados c JOIN eventos e ON e.id = c.evento_id WHERE e.campanha_id = $1 AND c.pessoa_id = $2 LIMIT 1', [k, t.p.Ana]);
  await ok(dono, 'POST', `/api/jogadores/${j.id}/novo-link`);
  assert.equal((await chamar('', 'GET', `/api/publico/jogador/${j.token}`)).status, 404);
  assert.equal((await chamar('', 'GET', pub(sessao!.token))).status, 404, 'o link da sessão também muda');

  const { id: b } = await ok(dono, 'POST', `/api/turmas/${t.id}/boloes`, { titulo: 'B', loteria: 'quina', sorteioEm: daqui(48), pagarAte: daqui(24), valorCota: 1000, incluirTodos: true });
  const bolao = await ok(dono, 'GET', `/api/boloes/${b}`);
  const p = bolao.participacoes[0];
  await ok(dono, 'POST', `/api/participacoes/${p.id}/novo-link`);
  await ok(dono, 'POST', `/api/boloes/${b}/novo-link`);
  assert.equal((await chamar('', 'GET', `/api/publico/participacao/${p.token}`)).status, 404);
  assert.equal((await chamar('', 'GET', `/api/publico/bolao/${bolao.token}`)).status, 404);
  for (let i = 0; i < 10; i++) await ok(dono, 'POST', `/api/participacoes/${p.id}/comprovante`, PNG);
  await recusa(409, /limite/, dono, 'POST', `/api/participacoes/${p.id}/comprovante`, PNG);
});

test('quem é tirado da turma não volta pelo convite geral; quem sai sozinho não cancela nada', async () => {
  const t = await turmaCom();
  const { token } = await ok(dono, 'POST', `/api/turmas/${t.id}/convites`, {});
  const mal = await comConta(t.id, 'Mal');
  const bia = await comConta(t.id, 'Bia');
  const quem = async (nome: string) => (await ok(dono, 'GET', `/api/turmas/${t.id}`)).pessoas.find((x: any) => x.nome === nome).id;
  await ok(bia, 'POST', `/api/pessoas/${await quem('Bia')}/desvincular`);
  await ok('', 'GET', `/api/publico/convite/${token}`);
  await ok(dono, 'POST', `/api/pessoas/${await quem('Mal')}/desvincular`);
  await recusa(404, /cancelado/, mal, 'POST', `/api/convites/${token}/aceitar`);
});

test('tirar a conta de alguém não abre o par do amigo secreto', async () => {
  const t = await turmaCom('Ana Prado', 'Beto Reis');
  await comConta(t.id, 'Ana', t.p.Ana);
  const { id, c } = await evento(t.id, { modulo: 'amigo' });
  for (const x of Object.values(c)) await ok(dono, 'PUT', `/api/convidados/${x.id}/presenca`, { resposta: 'vou' });
  await ok(dono, 'POST', `/api/eventos/${id}/sorteio`);
  await recusa(403, /Entre com a sua conta/, '', 'POST', `${pub(c.Ana.token)}/revelar`, { pin: '1234', criar: true });
  await ok(dono, 'POST', `/api/pessoas/${t.p.Ana}/desvincular`);
  await recusa(409, /Já existe um PIN/, '', 'POST', `${pub(c.Ana.token)}/revelar`, { pin: '1234', criar: true });
  await recusa(429, /bloqueado/, '', 'POST', `${pub(c.Ana.token)}/revelar`, { pin: '1234' });
  await ok('', 'POST', `${pub(c.Beto.token)}/revelar`, { pin: '1234', criar: true });
  assert.ok((await ok('', 'GET', pub(c.Beto.token))).eu.vistoEm, 'a pessoa vê quando o par foi aberto');
});

test('sessão: prefixo __Host- com HTTPS, sair de todos os aparelhos e nome da conta', async () => {
  const seguro = await criarApp({ db, seguro: true });
  const r = await chamar('', 'POST', '/api/login', { email: 'dono@exemplo.com', senha: 'senha-do-dono' }, seguro);
  assert.match(r.inteiro, /^__Host-sessao=.*Path=\/.*HttpOnly.*Secure/);
  assert.ok(!/Domain/i.test(r.inteiro));
  assert.match(String(r.cabecalhos['permissions-policy']), /camera=\(\)/);
  await ok(r.cookie, 'GET', '/api/eu', undefined, seguro);
  assert.equal((await chamar(r.cookie.replace('__Host-', ''), 'GET', '/api/eu', undefined, seguro)).status, 401);
  for (let i = 0; i < 305; i++) await seguro.inject({ method: 'GET', url: '/icone.png' });
  assert.equal((await seguro.inject({ method: 'GET', url: '/api/saude' })).statusCode, 200, 'arquivos do site não gastam o limite da API');
  const codigos = new Set<number>();
  for (let i = 0; i < 305; i++) codigos.add((await seguro.inject({ method: 'GET', url: '/api/saude' })).statusCode);
  assert.ok(codigos.has(429), 'a API continua limitada');
  await seguro.close();

  const t = await turmaCom();
  const cookie = await comConta(t.id, 'Caio');
  const { email } = await ok(cookie, 'GET', '/api/eu');
  const outro = (await chamar('', 'POST', '/api/login', { email, senha: 'senha-bem-grande' })).cookie;
  assert.equal((await ok(cookie, 'PUT', '/api/eu', { nome: '  Caio   Lima ' })).nome, 'Caio Lima');
  assert.ok((await ok(dono, 'GET', `/api/turmas/${t.id}`)).pessoas.some((p: any) => p.nome === 'Caio Lima'));
  await ok(cookie, 'POST', '/api/sair-de-todos');
  for (const c of [cookie, outro]) assert.equal((await chamar(c, 'GET', '/api/eu')).status, 401);
});

test('textos: só espaços e caractere nulo são recusados com explicação', async () => {
  const t = await turmaCom();
  await recusa(400, /Confira/, dono, 'POST', `/api/turmas/${t.id}/eventos`, { modulo: 'churrasco', titulo: '   ', em: daqui(5) });
  await recusa(400, /Confira/, dono, 'POST', `/api/turmas/${t.id}/boloes`, { titulo: ' ', loteria: 'quina', sorteioEm: daqui(48), pagarAte: daqui(24), valorCota: 1000 });
  await recusa(400, /caractere inválido/, dono, 'POST', `/api/turmas/${t.id}/eventos`, { modulo: 'churrasco', titulo: 'a\0b', em: daqui(5) });
});

test('depois que o evento começa, só quem organiza muda a presença', async () => {
  const t = await turmaCom('Ana Prado');
  const { id, c } = await evento(t.id, { modulo: 'churrasco' });
  await ok('', 'POST', `${pub(c.Ana.token)}/presenca`, { resposta: 'vou' });
  await db.q(`UPDATE eventos SET em = now() - interval '1 hour' WHERE id = $1`, [id]);
  await recusa(409, /já começou/, '', 'POST', `${pub(c.Ana.token)}/presenca`, { resposta: 'nao' });
  await ok(dono, 'PUT', `/api/convidados/${c.Ana.id}/presenca`, { resposta: 'nao' });
});

test('convidado oferece um item, evento cancelado reabre e repetir copia pessoas, lista e restrições', async () => {
  const t = await turmaCom('Ana Prado', 'Beto Reis');
  const { id, c } = await evento(t.id, { modulo: 'churrasco', local: 'Chácara' });
  const eu = await ok('', 'POST', `${pub(c.Ana.token)}/itens`, { nome: 'Farofa', quantidade: '1 kg' });
  assert.deepEqual([eu.itens[0].nome, eu.itens[0].responsavel, eu.eu.itens.length], ['Farofa', 'Ana P.', 1]);
  await ok('', 'POST', `${pub(c.Beto.token)}/presenca`, { resposta: 'nao' });
  await recusa(409, /não vai/, '', 'POST', `${pub(c.Beto.token)}/itens`, { nome: 'Gelo' });
  await recusa(409, /não vai/, dono, 'PUT', `/api/itens/${eu.itens[0].id}`, { responsavelId: c.Beto.id });
  await ok(dono, 'POST', `/api/eventos/${id}/situacao`, { status: 'cancelado', motivo: 'chuva' });
  assert.equal((await ok(dono, 'POST', `/api/eventos/${id}/situacao`, { status: 'marcado' })).status, 'marcado');
  await recusa(400, /não passou/, dono, 'POST', `/api/eventos/${id}/repetir`, { titulo: 'X', em: daqui(-1) });
  const novo = await ok(dono, 'GET', `/api/eventos/${(await ok(dono, 'POST', `/api/eventos/${id}/repetir`, { titulo: 'De novo', em: daqui(200) })).id}`);
  assert.deepEqual([novo.titulo, novo.local, novo.convidados.length, novo.itens[0].nome, novo.itens[0].responsavel], ['De novo', 'Chácara', 3, 'Farofa', null]);
  assert.ok(novo.convidados.every((x: any) => x.resposta === null && x.token !== c.Ana.token));

  const amigo = await evento(t.id, { modulo: 'amigo' });
  await ok(dono, 'POST', `/api/eventos/${amigo.id}/restricoes`, { deId: amigo.c.Ana.id, paraId: amigo.c.Beto.id });
  const outro = await ok(dono, 'GET', `/api/eventos/${(await ok(dono, 'POST', `/api/eventos/${amigo.id}/repetir`, { titulo: 'Ano que vem', em: daqui(300) })).id}`);
  assert.deepEqual(outro.restricoesSorteio.map((r: any) => [r.de, r.para]), [['Ana Prado', 'Beto Reis']]);
});

test('sessão com recado ou local próprio não some quando a regra da campanha muda; sessão cancelada não volta', async () => {
  const t = await turmaCom();
  const regra = { nome: 'K', jogo: 'rpg', mestreId: t.p.Dono, inicio: daqui(24), frequencia: 'semanal' };
  const { id: k } = await ok(dono, 'POST', `/api/turmas/${t.id}/campanhas`, { ...regra, jogadorIds: [] });
  const s = (await ok(dono, 'GET', `/api/campanhas/${k}`)).sessoes;
  await ok(dono, 'PUT', `/api/eventos/${s[1].id}`, { titulo: 'K', em: s[1].em, recado: 'Levar dados' });
  const depois = await ok(dono, 'PUT', `/api/campanhas/${k}`, { ...regra, inicio: daqui(30) });
  assert.ok(depois.sessoes.some((x: any) => x.id === s[1].id));
  // Só o local foi escolhido à mão: a data é daquele encontro, e não da regra.
  const outra = depois.sessoes.at(-1);
  await ok(dono, 'PUT', `/api/eventos/${outra.id}`, { titulo: 'K', em: outra.em, local: 'Casa do Beto' });
  const mudou = await ok(dono, 'PUT', `/api/campanhas/${k}`, { ...regra, inicio: daqui(40) });
  assert.equal(mudou.sessoes.find((x: any) => x.id === outra.id)?.local, 'Casa do Beto');
  await ok(dono, 'POST', `/api/eventos/${s[1].id}/situacao`, { status: 'cancelado', motivo: 'feriado' });
  await recusa(409, /não volta/, dono, 'POST', `/api/eventos/${s[1].id}/situacao`, { status: 'marcado' });
});

test('agenda: horário em UTC, texto protegido e linhas curtas', () => {
  const c = { titulo: 'Churrasco; do Zé, com ação e coração na casa da praia dos amigos', em: '2026-12-31T20:00:00-03:00', local: 'Rua A, 10\nFundos', mapa: '' };
  const ics = arquivoAgenda(c, new Date('2026-12-23T12:00:00Z'));
  assert.match(ics, /DTSTART:20261231T230000Z\r\nDTEND:20270101T020000Z/);
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  const inteiro = ics.replaceAll('\r\n ', '');
  assert.ok(inteiro.includes('SUMMARY:Churrasco\\; do Zé\\, com ação') && inteiro.includes('LOCATION:Rua A\\, 10\\nFundos'));
  const festa = arquivoAgenda({ ...c, titulo: '🎉'.repeat(40) });
  assert.ok(festa.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), 'emoji ocupa quatro bytes');
  assert.ok(festa.replaceAll('\r\n ', '').includes(`SUMMARY:${'🎉'.repeat(40)}\r\n`));
  assert.match(linkGoogleAgenda(c), /dates=20261231T230000Z%2F20270101T020000Z/);
  const celular = linkAgendaDoCelular(c);
  assert.match(celular, new RegExp(`^bora://agenda\\?titulo=[^&+]+&inicio=${Date.UTC(2026, 11, 31, 23)}&fim=${Date.UTC(2027, 0, 1, 2)}&`));
  assert.equal(decodeURIComponent(celular.split('titulo=')[1].split('&')[0]), c.titulo);
});
