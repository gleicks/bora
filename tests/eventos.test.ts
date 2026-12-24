import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { criarApp } from '../server/app.ts';
import { criarPrimeiroUsuario } from '../server/auth.ts';
import { manterSessoes } from '../server/campanhas.ts';
import { migrar } from '../server/db.ts';
import { bancoEmbutido } from '../scripts/pglite.ts';

const db = bancoEmbutido();
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
let app: FastifyInstance;
let dono = '';
let n = 0;

async function chamar(cookie: string, metodo: string, url: string, corpo?: unknown, a = app) {
  const foto = Buffer.isBuffer(corpo);
  const r = await a.inject({
    method: metodo as any, url, remoteAddress: `10.1.${(n >> 8) & 255}.${n++ & 255}`,
    headers: { ...(cookie ? { cookie } : {}), ...(foto ? { 'content-type': 'image/png' } : {}) }, ...(corpo === undefined ? {} : { payload: corpo as any }),
  });
  return { status: r.statusCode, corpo: r.headers['content-type']?.toString().includes('json') ? r.json() : null, cookie: String(r.headers['set-cookie'] ?? '').split(';')[0]! };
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
  const { id } = await ok(dono, 'POST', '/api/turmas', { nome: 'Amigos', pixTipo: 'email', pixChave: 'turma@exemplo.com', pixTitular: 'Turma' });
  if (nomes.length) await ok(dono, 'POST', `/api/turmas/${id}/pessoas`, { pessoas: nomes.map((nome) => ({ nome })) });
  const { pessoas } = await ok(dono, 'GET', `/api/turmas/${id}`);
  return { id: id as string, p: Object.fromEntries(pessoas.map((x: any) => [x.nome.split(' ')[0], x.id])) as Record<string, string> };
}
async function comConta(turma: string, pessoaId: string, nome: string) {
  const { token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, { pessoaId });
  return (await chamar('', 'POST', `/api/publico/convite/${token}/conta`, { nome, email: `${nome.toLowerCase()}${n}@exemplo.com`, senha: 'senha-bem-grande' })).cookie;
}
async function evento(turma: string, corpo: object, cookie = dono) {
  const { id } = await ok(cookie, 'POST', `/api/turmas/${turma}/eventos`, { titulo: 'Evento', em: daqui(100), incluirTodos: true, ...corpo });
  const e = await ok(cookie, 'GET', `/api/eventos/${id}`);
  const c = Object.fromEntries(e.convidados.map((x: any) => [x.nome.split(' ')[0], x]));
  return { id: id as string, e, c: c as Record<string, any> };
}
const vou = (t: string, mais: object = {}) => ok('', 'POST', `${pub(t)}/presenca`, { resposta: 'vou', ...mais });

before(async () => {
  await migrar(db);
  await criarPrimeiroUsuario(db, { nome: 'Dono Silva', email: 'dono@exemplo.com', senha: 'senha-do-dono' });
  app = await criarApp({ db, buscar: async () => null });
  dono = (await chamar('', 'POST', '/api/login', { email: 'dono@exemplo.com', senha: 'senha-do-dono' })).cookie;
});
after(async () => { await app.close(); await db.fechar(); });

test('churrasco: presença pelo link, itens sem disputa e calculadora', async () => {
  const t = await turmaCom('Ana Prado', 'Beto Reis');
  const { id, c } = await evento(t.id, { modulo: 'churrasco' });
  let eu = await vou(c.Ana.token, { adultos: 1, criancas: 2, semCarne: 1, semAlcool: 1 });
  assert.deepEqual(eu.publico, { adultos: 2, criancas: 2 });
  assert.equal(eu.compras[0].quantidade, '0,8 kg');
  await vou(c.Beto.token);
  let e = await ok(dono, 'POST', `/api/eventos/${id}/itens`, { itens: [{ nome: 'Carvão', quantidade: '5 kg' }] });
  const item = e.itens[0].id;
  const disputa = await Promise.all([c.Ana, c.Beto].map((x) => chamar('', 'POST', `${pub(x.token)}/itens/${item}`, { assumir: true })));
  assert.deepEqual(disputa.map((r) => r.status).sort(), [200, 409], 'só um leva');
  const quem = disputa[0]!.status === 200 ? c.Ana : c.Beto;
  eu = await ok('', 'POST', `${pub(quem.token)}/presenca`, { resposta: 'nao' });
  assert.equal(eu.itens[0].responsavel, null, 'quem não vai solta o item');
  await recusa(409, /não vai/, '', 'POST', `${pub(quem.token)}/itens/${item}`, { assumir: true });
  const geral = JSON.stringify(await ok('', 'GET', `/api/publico/evento/${(e = await ok(dono, 'GET', `/api/eventos/${id}`)).token}`));
  for (const s of [c.Ana.token, c.Beto.token, 'Prado', 'semCarne']) assert.ok(!geral.includes(s), `o link geral mostrou ${s}`);
  await ok(dono, 'PUT', `/api/eventos/${id}`, { titulo: 'Evento', em: daqui(100), responderAte: daqui(1) });
  await db.q(`UPDATE eventos SET responder_ate = now() - interval '1 minute' WHERE id = $1`, [id]);
  await recusa(409, /prazo/, '', 'POST', `${pub(c.Ana.token)}/presenca`, { resposta: 'vou' });
  await ok(dono, 'PUT', `/api/convidados/${c.Ana.id}/presenca`, { resposta: 'vou' });
  await recusa(400, /campos/, dono, 'PUT', `/api/eventos/${id}`, { titulo: 'E', em: daqui(100), mapa: 'javascript:alert(1)' });
});

test('contas: fecha com transferências, trava, quem recebe confirma e só reabre sem pagamento', async () => {
  const t = await turmaCom('Ana Prado', 'Beto Reis');
  const { id, c } = await evento(t.id, { modulo: 'churrasco' });
  for (const x of [c.Ana, c.Beto, c.Dono]) await vou(x.token);
  await recusa(409, /despesa/, dono, 'POST', `/api/eventos/${id}/contas`, { fechar: true });
  await ok('', 'POST', `${pub(c.Ana.token)}/despesas`, { descricao: 'Carne', valor: 10000 });
  let e = await ok(dono, 'POST', `/api/eventos/${id}/contas`, { fechar: true });
  assert.deepEqual(e.pagamentos.map((p: any) => [p.de.split(' ')[0], p.para, p.valor]), [['Beto', 'Ana Prado', 3333], ['Dono', 'Ana Prado', 3333]]);
  assert.equal(e.contas.sobra, 1);
  await recusa(409, /contas já foram fechadas/, '', 'POST', `${pub(c.Beto.token)}/presenca`, { resposta: 'nao' });
  await recusa(409, /contas já foram fechadas/, '', 'POST', `${pub(c.Beto.token)}/despesas`, { descricao: 'Gelo', valor: 100 });
  await ok('', 'POST', `${pub(c.Ana.token)}/pix`, { pixTipo: 'email', pixChave: 'ana@exemplo.com', pixTitular: 'Ana' });
  let beto = await ok('', 'GET', pub(c.Beto.token));
  assert.equal(beto.devo[0].pix.chave, 'ana@exemplo.com');
  assert.ok(!JSON.stringify(await ok('', 'GET', `/api/publico/evento/${e.token}`)).includes('ana@'), 'o Pix não aparece no link geral');
  const pg = beto.devo[0].id;
  beto = await ok('', 'POST', `${pub(c.Beto.token)}/pagamentos/${pg}/comprovante`, PNG);
  const anexo = beto.devo[0].comprovantes[0].id;
  assert.equal((await chamar('', 'GET', `${pub(c.Ana.token)}/anexos/${anexo}`)).status, 200);
  assert.equal((await chamar('', 'GET', `${pub(c.Dono.token)}/anexos/${anexo}`)).status, 404, 'outro convidado não abre o comprovante');
  await recusa(404, /Pagamento/, '', 'POST', `${pub(c.Beto.token)}/pagamentos/${pg}`, { acao: 'confirmar' });
  const ana = await ok('', 'POST', `${pub(c.Ana.token)}/pagamentos/${pg}`, { acao: 'confirmar' });
  assert.equal(ana.recebo.find((p: any) => p.id === pg).situacao, 'pago');
  await recusa(409, /já pagou/, dono, 'POST', `/api/eventos/${id}/contas`, { fechar: false });
  await ok(dono, 'POST', `/api/pagamentos/${pg}`, { acao: 'desfazer' });
  e = await ok(dono, 'POST', `/api/eventos/${id}/contas`, { fechar: false });
  assert.equal(e.pagamentos.length, 0);
  await recusa(409, /registros/, dono, 'DELETE', `/api/pessoas/${t.p.Beto}`);
  await recusa(409, /registros/, dono, 'DELETE', `/api/turmas/${t.id}`);
});

test('almoço: restrição alimentar exige consentimento e só o organizador vê de quem é', async () => {
  const t = await turmaCom('Ana Prado', 'Leo Dias');
  const leo = await comConta(t.id, t.p.Leo!, 'Leo');
  const { id, c } = await evento(t.id, { modulo: 'almoco' }, leo);
  await recusa(400, /concorda/, '', 'POST', `${pub(c.Ana.token)}/restricao`, { restricao: 'Sem glúten', consentimento: false });
  await ok('', 'POST', `${pub(c.Ana.token)}/restricao`, { restricao: 'Sem glúten', consentimento: true });
  assert.equal((await ok(leo, 'GET', `/api/eventos/${id}`)).convidados.find((x: any) => x.nome === 'Ana Prado').restricao, 'Sem glúten');
  const admin = await ok(dono, 'GET', `/api/eventos/${id}`);
  assert.equal(admin.restricoes, 1);
  for (const x of [admin, await ok('', 'GET', pub(c.Leo.token)), await ok('', 'GET', `/api/publico/evento/${admin.token}`)]) assert.ok(!JSON.stringify(x).includes('glúten'));
  assert.equal((await ok('', 'POST', `${pub(c.Ana.token)}/restricao`, { restricao: '', consentimento: false })).restricoes, 0);
});

test('amigo secreto: nada do que o organizador recebe mostra os pares', async () => {
  const t = await turmaCom('Ana Prado', 'Beto Reis', 'Caio Lima');
  const { id, c } = await evento(t.id, { modulo: 'amigo', precoMin: 3000, precoMax: 8000 });
  await recusa(409, /pelo menos 3/, dono, 'POST', `/api/eventos/${id}/sorteio`);
  for (const x of Object.values(c)) await vou(x.token);
  // Ana só poderia tirar a si mesma: impossível, e nada fica gravado.
  for (const x of ['Beto', 'Caio', 'Dono']) await ok(dono, 'POST', `/api/eventos/${id}/restricoes`, { deId: c.Ana.id, paraId: c[x]!.id });
  await recusa(409, /impossível.*Ana Prado/, dono, 'POST', `/api/eventos/${id}/sorteio`);
  let e = await ok(dono, 'GET', `/api/eventos/${id}`);
  assert.equal(e.sorteio.em, null);
  for (const r of e.restricoesSorteio.filter((r: any) => r.para !== 'Beto Reis')) await ok(dono, 'DELETE', `/api/restricoes/${r.id}`);
  e = await ok(dono, 'POST', `/api/eventos/${id}/sorteio`);
  assert.ok(!JSON.stringify(e).includes('tirou'));
  const cru = await db.q('SELECT id, tirou FROM convidados WHERE evento_id = $1', [id]);
  assert.ok(cru.every((l) => l.tirou && !cru.some((o) => l.tirou.includes(o.id))), 'o par fica cifrado');
  await recusa(409, /Desfaça/, dono, 'POST', `/api/eventos/${id}/restricoes`, { deId: c.Beto.id, paraId: c.Caio.id });

  const ver = `${pub(c.Ana.token)}/revelar`;
  assert.equal((await ok('', 'GET', pub(c.Ana.token))).abrirPar, 'criar_pin');
  await recusa(403, /Crie um PIN/, '', 'POST', ver, {});
  assert.notEqual((await ok('', 'POST', ver, { pin: '1234', criar: true })).nome, 'Beto Reis', 'a restrição vale');
  await recusa(409, /Já existe um PIN/, '', 'POST', ver, { pin: '9999', criar: true });
  assert.ok((await ok('', 'POST', ver, { pin: '1234' })).nome);
  // Conta: nem o dono do servidor abre o par de outra conta, e o próprio precisa estar logado.
  assert.equal((await ok('', 'GET', pub(c.Dono.token))).abrirPar, 'entrar');
  await recusa(403, /Entre com a sua conta/, '', 'POST', `${pub(c.Dono.token)}/revelar`, { pin: '1234', criar: true });
  assert.ok((await ok(dono, 'POST', `${pub(c.Dono.token)}/revelar`, {})).nome);
  for (let i = 0; i < 5; i++) await recusa(403, /incorreto/, '', 'POST', ver, { pin: '0000' });
  await recusa(429, /Aguarde/, '', 'POST', ver, { pin: '1234' });
});

test('amigo secreto: quando alguém sai, todos recebem um par novo ou o sorteio cai', async () => {
  const t = await turmaCom('Ana Prado', 'Beto Reis', 'Caio Lima');
  const { id, c } = await evento(t.id, { modulo: 'amigo' });
  for (const x of Object.values(c)) await vou(x.token);
  await ok(dono, 'POST', `/api/eventos/${id}/sorteio`);
  await ok('', 'POST', `${pub(c.Ana.token)}/revelar`, { pin: '1234', criar: true });
  await ok('', 'POST', `${pub(c.Beto.token)}/presenca`, { resposta: 'nao' });
  let ana = await ok('', 'GET', pub(c.Ana.token));
  assert.deepEqual([ana.sorteio.numero, ana.abrirPar], [2, 'criar_pin'], 'o PIN antigo cai junto');
  assert.notEqual((await ok('', 'POST', `${pub(c.Ana.token)}/revelar`, { pin: '4321', criar: true })).nome, 'Beto Reis');
  await recusa(409, /já foi feito sem/, '', 'POST', `${pub(c.Beto.token)}/presenca`, { resposta: 'vou' });
  await ok(dono, 'DELETE', `/api/convidados/${c.Caio.id}`);
  ana = await ok('', 'GET', pub(c.Ana.token));
  assert.equal(ana.sorteio.em, null);
  assert.match(ana.historico[0].texto, /desfeito/);
});

test('festa: o aniversariante não descobre as reservas, nem abrindo o link de outra pessoa', async () => {
  const t = await turmaCom('Ana Prado', 'Bia Reis');
  const bia = await comConta(t.id, t.p.Bia!, 'Bia');
  const { id, c } = await evento(t.id, { modulo: 'festa', homenageadoId: t.p.Bia }, bia);
  assert.equal(c.Bia.divide, false);
  const lista = await ok('', 'POST', `${pub(c.Bia.token)}/presentes`, { nome: 'Livro', link: 'https://exemplo.com/livro' });
  await recusa(403, /aniversariante/, '', 'POST', `${pub(c.Ana.token)}/presentes`, { nome: 'Nada' });
  const g = lista.presentes[0].id;
  let ana = await ok('', 'POST', `${pub(c.Ana.token)}/presentes/${g}`, { reservar: true });
  assert.deepEqual(ana.reservas.tomadas, [g]);
  await recusa(409, /já reservou/, '', 'POST', `${pub(c.Dono.token)}/presentes/${g}`, { reservar: true });
  assert.equal((await ok('', 'GET', pub(c.Bia.token))).reservas, null);
  assert.equal((await ok(bia, 'GET', pub(c.Ana.token))).reservas, null, 'com a sessão dela, o link da Ana também esconde');
  assert.equal((await ok(bia, 'GET', `/api/eventos/${id}`)).presentes[0].reservado, null);
  assert.equal((await ok(dono, 'GET', `/api/eventos/${id}`)).presentes[0].reservado, 'Ana P.');
  await ok('', 'DELETE', `${pub(c.Bia.token)}/presentes/${g}`);
  ana = await ok('', 'GET', pub(c.Ana.token));
  assert.deepEqual([ana.presentes.length, ana.reservas.minhas[0].retirado], [0, true], 'quem reservou fica sabendo que saiu da lista');
});

test('vaquinha: não existe para o aniversariante, mesmo administrando a turma', async () => {
  const t = await turmaCom('Ana Prado', 'Bia Reis', 'Caio Lima');
  const bia = await comConta(t.id, t.p.Bia!, 'Bia');
  const caio = await comConta(t.id, t.p.Caio!, 'Caio');
  await ok(dono, 'PUT', `/api/pessoas/${t.p.Bia}/papel`, { papel: 'admin' });
  const base = { modulo: 'vaquinha', titulo: 'Bicicleta', homenageadoId: t.p.Bia, meta: 30000 };
  await recusa(400, /chave Pix/, dono, 'POST', `/api/turmas/${t.id}/eventos`, { ...base, em: daqui(9) });
  await recusa(400, /surpresa/, bia, 'POST', `/api/turmas/${t.id}/eventos`, { ...base, em: daqui(9) });
  const pix = { pixTipo: 'email', pixChave: 'dono@exemplo.com', pixTitular: 'Dono' };
  const { id, e, c } = await evento(t.id, { ...base, ...pix });
  assert.equal(e.token, null);
  assert.ok(!c.Bia, 'nunca entra na lista');
  await recusa(409, /já estão/, dono, 'POST', `/api/eventos/${id}/convidados`, { pessoaIds: [t.p.Bia] });
  let ana = await ok('', 'POST', `${pub(c.Ana.token)}/contribuicao`, { valor: 5000 });
  ana = await ok('', 'POST', `${pub(c.Ana.token)}/pagamentos/${ana.devo[0].id}/comprovante`, PNG);
  await ok(dono, 'POST', `/api/pagamentos/${ana.devo[0].id}`, { acao: 'confirmar' });
  assert.equal((await ok('', 'GET', pub(c.Caio.token))).arrecadado, 5000);
  assert.ok(!JSON.stringify(await ok('', 'GET', pub(c.Caio.token))).includes('"valor":5000'), 'quanto cada um deu não aparece para os outros');

  for (const url of [`/api/eventos/${id}`, pub(c.Ana.token)]) assert.equal((await chamar(bia, 'GET', url)).status, 404, url);
  assert.equal((await chamar(bia, 'GET', `/api/anexos/${ana.devo[0].comprovantes[0].id}`)).status, 404);
  assert.equal((await chamar(bia, 'POST', `/api/pagamentos/${ana.devo[0].id}`, { acao: 'desfazer' })).status, 404);
  for (const url of ['/api/inicio', `/api/turmas/${t.id}`]) {
    const visto = await ok(bia, 'GET', url);
    assert.equal(visto.eventos.length, 0, url);
    assert.ok(!JSON.stringify(visto).includes('Bicicleta'));
  }
  const pessoas = (await ok(bia, 'GET', `/api/turmas/${t.id}`)).pessoas;
  assert.ok(pessoas.every((p: any) => p.eventos === 0), 'nem a contagem de eventos entrega');
  assert.equal((await ok(caio, 'GET', '/api/inicio')).eventos[0].arrecadado, 5000);
});

test('RPG: oito sessões sempre criadas, e mudar uma não afeta as outras', async () => {
  const t = await turmaCom('Ana Prado', 'Beto Reis');
  const inicio = daqui(24);
  const { id } = await ok(dono, 'POST', `/api/turmas/${t.id}/campanhas`, { nome: 'Mina', jogo: 'rpg', sistema: 'D&D', mestreId: t.p.Ana, inicio, frequencia: 'semanal', minimo: 2, jogadorIds: [t.p.Beto] });
  let k = await ok(dono, 'GET', `/api/campanhas/${id}`);
  const marcadas = (x: any) => x.sessoes.filter((s: any) => s.status === 'marcado');
  assert.equal(marcadas(k).length, 8);
  assert.equal((await ok(dono, 'GET', '/api/inicio')).eventos.filter((e: any) => e.campanhaId === id).length, 1, 'a agenda mostra só a próxima');
  const [s1, s2, s3] = k.sessoes;
  await ok(dono, 'PUT', `/api/eventos/${s1.id}`, { titulo: 'Mina', em: daqui(30) });
  await ok(dono, 'POST', `/api/eventos/${s2.id}/situacao`, { status: 'cancelado', motivo: 'Viagem' });
  await manterSessoes(db);
  await manterSessoes(db);
  k = await ok(dono, 'GET', `/api/campanhas/${id}`);
  assert.equal(marcadas(k).length, 8, 'a cancelada é reposta no fim');
  assert.equal(k.sessoes.length, 9, 'a mudada não é recriada no horário antigo');
  assert.equal(k.sessoes.find((s: any) => s.id === s3.id).em, s3.em);

  const beto = k.jogadores.find((j: any) => !j.mestre).token;
  const ana = k.jogadores.find((j: any) => j.mestre).token;
  const mesa = (x: string) => `/api/publico/jogador/${x}`;
  const p = await ok('', 'POST', `${mesa(beto)}/sessoes/${s3.id}/presenca`, { resposta: 'vou' });
  assert.deepEqual([p.sessoes.find((s: any) => s.id === s3.id).minha, p.sessoes.find((s: any) => s.id === s1.id).minha], ['vou', null]);
  await recusa(403, /mestre/, '', 'POST', `${mesa(beto)}/sessoes/${s1.id}/resumo`, { resumo: 'x' });
  await ok('', 'POST', `${mesa(ana)}/sessoes/${s1.id}/resumo`, { resumo: 'Entraram na mina.' });
  assert.ok(!JSON.stringify(p).includes(ana), 'o link do mestre não aparece para o jogador');

  // Nova regra: as sessões intocadas mudam; as que têm resposta, resumo ou outra data ficam.
  k = await ok(dono, 'PUT', `/api/campanhas/${id}`, { nome: 'Mina', jogo: 'rpg', mestreId: t.p.Ana, inicio: daqui(50), frequencia: 'mensal', minimo: 2 });
  const ids = marcadas(k).map((s: any) => s.id);
  assert.ok(ids.includes(s1.id) && ids.includes(s3.id));
  assert.equal(ids.length, 10);
  await recusa(409, /mestre/, dono, 'DELETE', `/api/jogadores/${k.jogadores.find((j: any) => j.mestre).id}`);
  k = await ok(dono, 'DELETE', `/api/jogadores/${k.jogadores.find((j: any) => !j.mestre).id}`);
  assert.ok(marcadas(k).every((s: any) => s.presencas.length === 1));
  k = await ok(dono, 'POST', `/api/campanhas/${id}/situacao`, { status: 'encerrada' });
  assert.equal(marcadas(k).length, 0);
});

test('jogo encerrado e reaberto volta com as mesmas datas e respostas', async () => {
  const t = await turmaCom('Ana Prado', 'Beto Reis');
  const criar = async (corpo: object) => ok(dono, 'GET', `/api/campanhas/${(await ok(dono, 'POST', `/api/turmas/${t.id}/campanhas`, { nome: 'Mina', jogo: 'rpg', mestreId: t.p.Ana, inicio: daqui(24), jogadorIds: [t.p.Beto], ...corpo })).id}`);
  const situacao = (k: any, status: string) => ok(dono, 'POST', `/api/campanhas/${k.id}/situacao`, { status });
  const marcadas = (k: any) => k.sessoes.filter((s: any) => s.status === 'marcado').map((s: any) => s.em);
  const k = await criar({ frequencia: 'semanal' });
  const [, s2, s3] = k.sessoes;
  const beto = k.jogadores.find((j: any) => !j.mestre).token;
  await ok('', 'POST', `/api/publico/jogador/${beto}/sessoes/${s3.id}/presenca`, { resposta: 'vou' });
  await ok(dono, 'POST', `/api/eventos/${s2.id}/situacao`, { status: 'cancelado', motivo: 'Viagem' });
  const antes = marcadas(await ok(dono, 'GET', `/api/campanhas/${k.id}`));
  assert.equal(antes.length, 8);
  // Duas vezes: a que voltou precisa conseguir voltar de novo.
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(marcadas(await situacao(k, 'encerrada')), []);
    const depois = await situacao(k, 'ativa');
    assert.deepEqual(marcadas(depois), antes);
    const sessao = (s: any) => depois.sessoes.find((x: any) => x.id === s.id);
    assert.equal(sessao(s3).presencas.find((p: any) => p.nome === 'Beto Reis').resposta, 'vou');
    assert.equal(sessao(s2).status, 'cancelado', 'a que alguém cancelou continua cancelada');
  }

  const avulso = await criar({ frequencia: 'avulsa' });
  await situacao(avulso, 'encerrada');
  assert.deepEqual(marcadas(await situacao(avulso, 'ativa')), marcadas(avulso), 'sem repetição, a data combinada também volta');
});

test('Games: em outros jogos, quem organiza também joga, e as mensagens usam as palavras do jogo', async () => {
  const t = await turmaCom('Ana Prado', 'Beto Reis');
  const base = { nome: 'Futsal de quinta', mestreId: t.p.Ana, inicio: daqui(24), frequencia: 'semanal', minimo: 2 };
  await recusa(400, /campos/, dono, 'POST', `/api/turmas/${t.id}/campanhas`, { ...base, jogo: 'curling', jogadorIds: [] });
  const { id } = await ok(dono, 'POST', `/api/turmas/${t.id}/campanhas`, { ...base, jogo: 'futsal', jogadorIds: [t.p.Beto] });
  let k = await ok(dono, 'GET', `/api/campanhas/${id}`);
  assert.deepEqual([k.jogo, k.sessoes.length], ['futsal', 8]);
  const ana = k.jogadores.find((j: any) => j.mestre);
  const dela = await ok('', 'POST', `/api/publico/jogador/${ana.token}/sessoes/${k.sessoes[0].id}/presenca`, { resposta: 'vou' });
  assert.deepEqual([dela.jogo, dela.sessoes[0].jogadoresVao], ['futsal', 1]);
  assert.equal((await ok('', 'POST', `/api/publico/jogador/${ana.token}/personagem`, { personagem: 'Goleira' })).eu.personagem, 'Goleira');
  const e = (await ok(dono, 'GET', '/api/inicio')).eventos.find((x: any) => x.campanhaId === id);
  assert.deepEqual([e.modulo, e.jogo, e.jogadores], ['jogo', 'futsal', 1]);
  assert.equal((await ok(dono, 'GET', `/api/eventos/${k.sessoes[0].id}`)).campanha.jogo, 'futsal');
  await recusa(409, /organizador do grupo/, dono, 'DELETE', `/api/jogadores/${ana.id}`);
  k = await ok(dono, 'PUT', `/api/campanhas/${id}`, { ...base, jogo: 'rpg' });
  assert.equal(k.sessoes[0].jogadoresVao, 0, 'no RPG, o mestre fica fora da conta');
});

test('mestre com conta gere a campanha sem ser administrador', async () => {
  const t = await turmaCom('Ana Prado', 'Beto Reis');
  const ana = await comConta(t.id, t.p.Ana!, 'Ana');
  const beto = await comConta(t.id, t.p.Beto!, 'Beto');
  const { id } = await ok(dono, 'POST', `/api/turmas/${t.id}/campanhas`, { nome: 'Mina', jogo: 'rpg', mestreId: t.p.Ana, inicio: daqui(5), frequencia: 'avulsa', jogadorIds: [t.p.Beto] });
  const k = await ok(ana, 'POST', `/api/campanhas/${id}/sessoes`, { em: daqui(80) });
  assert.equal(k.sessoes.length, 2);
  await recusa(403, /organiza/, beto, 'GET', `/api/campanhas/${id}`);
  const naLista = async (c: string) => (await ok(c, 'GET', '/api/inicio')).campanhas.find((x: any) => x.id === id);
  assert.equal((await naLista(ana)).gere, true);
  const doBeto = await naLista(beto);
  assert.equal(doBeto.gere, false);
  assert.ok(doBeto.meuToken, 'o jogador abre a campanha pelo próprio link');
});

test('aniversário: a turma vê dia e mês; o ano, só quem administra e a própria pessoa', async () => {
  const t = await turmaCom('Ana Prado', 'Leo Dias');
  const leo = await comConta(t.id, t.p.Leo!, 'Leo');
  const em = new Date(Date.now() + 10 * 86400_000 - 3 * 3600_000);
  await ok(dono, 'PUT', `/api/pessoas/${t.p.Ana}/aniversario`, { dia: em.getUTCDate(), mes: em.getUTCMonth() + 1, ano: 1988 });
  await recusa(400, /não existe/, dono, 'PUT', `/api/pessoas/${t.p.Ana}/aniversario`, { dia: 31, mes: 2, ano: null });
  await recusa(403, /administra/, leo, 'PUT', `/api/pessoas/${t.p.Ana}/aniversario`, { dia: 1, mes: 1, ano: null });
  await ok(leo, 'PUT', `/api/pessoas/${t.p.Leo}/aniversario`, { dia: 29, mes: 2, ano: null });
  const visto = await ok(leo, 'GET', `/api/turmas/${t.id}`);
  assert.equal(visto.pessoas.find((p: any) => p.nome === 'Ana Prado').nascDia, em.getUTCDate());
  assert.ok(!JSON.stringify(visto).includes('1988'));
  assert.equal((await ok(leo, 'GET', '/api/inicio')).aniversarios[0].faltam, 10);
});

test('módulo desligado some das rotas, dos links e da agenda', async () => {
  const t = await turmaCom('Ana Prado');
  const { id, e, c } = await evento(t.id, { modulo: 'churrasco' });
  const so = await criarApp({ db, modulos: ['almoco'], buscar: async () => null });
  for (const url of [`/api/eventos/${id}`, `/api/publico/evento/${e.token}`, pub(c.Ana.token), '/api/loterias']) assert.equal((await chamar(dono, 'GET', url, undefined, so)).status, 404, url);
  await recusa(403, /desligado/, dono, 'POST', `/api/turmas/${t.id}/eventos`, { modulo: 'churrasco', titulo: 'X', em: daqui(5) }, so);
  await recusa(403, /desligado/, dono, 'POST', `/api/turmas/${t.id}/campanhas`, { nome: 'X', jogo: 'rpg', mestreId: t.p.Ana, inicio: daqui(5), frequencia: 'avulsa', jogadorIds: [] }, so);
  const inicio = await ok(dono, 'GET', '/api/inicio', undefined, so);
  assert.ok(inicio.eventos.every((x: any) => x.modulo === 'almoco'), 'a agenda só traz o módulo ligado');
  assert.ok(!inicio.eventos.some((x: any) => x.id === id));
  assert.deepEqual([inicio.boloes, inicio.aniversarios], [[], []]);
  const publico = await criarApp({ db, modo: 'publico', buscar: async () => null });
  assert.ok(!publico.rotas.some((r) => r.includes('boloes')), 'no público, Bolões vem desligado');
  await so.close();
  await publico.close();
});
