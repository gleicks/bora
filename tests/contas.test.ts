import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { criarApp } from '../server/app.ts';
import { criarPrimeiroUsuario, resumo } from '../server/auth.ts';
import { migrar } from '../server/db.ts';
import { bancoEmbutido } from '../scripts/pglite.ts';

const db = bancoEmbutido();
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
let privado: FastifyInstance;
let publico: FastifyInstance;
let dono = '';
let n = 0;

async function chamar(cookie: string, metodo: string, url: string, corpo?: unknown, { app = privado, tipo = '' } = {}) {
  const r = await app.inject({
    // Cada chamada vem de um IP, para o limite de tentativas não interferir.
    method: metodo as any, url, remoteAddress: `10.0.${(n >> 8) & 255}.${n++ & 255}`,
    headers: { ...(cookie ? { cookie } : {}), ...(tipo ? { 'content-type': tipo } : {}) },
    ...(corpo === undefined ? {} : { payload: corpo as any }),
  });
  const json = r.headers['content-type']?.toString().includes('json');
  return { status: r.statusCode, corpo: json ? r.json() : null, cookie: String(r.headers['set-cookie'] ?? '').split(';')[0]! };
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
const bolao = { titulo: 'Virada', loteria: 'megasena', concurso: 3100, sorteioEm: daqui(48), pagarAte: daqui(24), valorCota: 2000, incluirTodos: true };
const novaTurma = async (nome = 'Família') => (await ok(dono, 'POST', '/api/turmas', { nome })).id as string;
const pessoa = async (turma: string, nome: string, cookie = dono) => (await ok(cookie, 'GET', `/api/turmas/${turma}`)).pessoas.find((p: any) => p.nome === nome);

/** Convida e cria a conta, como a pessoa faria pelo link. */
async function convidado(turma: string, nome: string, pessoaId?: string) {
  const { token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, pessoaId ? { pessoaId } : {});
  const email = `${nome.toLowerCase().replace(/\W/g, '')}${n}@exemplo.com`;
  const r = await chamar('', 'POST', `/api/publico/convite/${token}/conta`, { nome, email, senha: 'senha-bem-grande' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.turmaId, turma);
  return { cookie: r.cookie, email, token };
}

before(async () => {
  await migrar(db);
  await criarPrimeiroUsuario(db, { nome: 'Dono Silva', email: 'dono@exemplo.com', senha: 'senha-do-dono' });
  privado = await criarApp({ db, buscar: async () => null });
  publico = await criarApp({ db, modo: 'publico', buscar: async () => null });
  dono = (await chamar('', 'POST', '/api/login', { email: 'dono@exemplo.com', senha: 'senha-do-dono' })).cookie;
});
after(async () => { await privado.close(); await publico.close(); await db.fechar(); });

test('toda rota de turma recusa conta de fora, e membro só mexe no que organiza', async () => {
  const turma = await novaTurma();
  await ok(dono, 'POST', `/api/turmas/${turma}/pessoas`, { pessoas: [{ nome: 'Contato', telefone: '43 98888-1111' }] });
  const { cookie: membro } = await convidado(turma, 'Membro');
  const { cookie: deFora } = await convidado(await novaTurma('Outra'), 'Fora');
  const { id: b } = await ok(dono, 'POST', `/api/turmas/${turma}/boloes`, bolao);
  let x = await ok(dono, 'POST', `/api/boloes/${b}/jogos`, { jogos: [{ dezenas: [1, 2, 3, 4, 5, 6] }] });
  x = await ok(dono, 'POST', `/api/boloes/${b}/bilhetes`, PNG, { tipo: 'image/png' });
  const p = x.participacoes[0].id;
  const contato = (await pessoa(turma, 'Contato')).id;
  const convite = (await ok(dono, 'POST', `/api/turmas/${turma}/convites`, {})).id;

  const novoEvento = { titulo: 'E', em: daqui(48), incluirTodos: true };
  const criar = async (corpo: object) => (await ok(dono, 'POST', `/api/turmas/${turma}/eventos`, { ...novoEvento, ...corpo })).id as string;
  const e = await criar({ modulo: 'churrasco' });
  await ok(dono, 'POST', `/api/eventos/${e}/itens`, { itens: [{ nome: 'Gelo' }] });
  const c = (await ok(dono, 'GET', `/api/eventos/${e}`)).convidados.find((x: any) => x.pessoaId === contato);
  const ev = await ok(dono, 'POST', `/api/eventos/${e}/despesas`, { convidadoId: c.id, descricao: 'Gelo', valor: 100 });
  const amigo = await criar({ modulo: 'amigo' });
  const [a1, a2] = (await ok(dono, 'GET', `/api/eventos/${amigo}`)).convidados;
  const restricao = (await ok(dono, 'POST', `/api/eventos/${amigo}/restricoes`, { deId: a1.id, paraId: a2.id })).restricoesSorteio[0].id;
  const festa = await criar({ modulo: 'festa', homenageadoId: contato });
  const presente = (await ok(dono, 'POST', `/api/eventos/${festa}/presentes`, { nome: 'Livro' })).presentes[0].id;
  const vaquinha = await criar({ modulo: 'vaquinha', homenageadoId: contato, pixTipo: 'email', pixChave: 'a@b.co', pixTitular: 'A' });
  const contribuinte = (await ok(dono, 'GET', `/api/eventos/${vaquinha}`)).convidados[0].token;
  let pg = (await ok('', 'POST', `/api/publico/convidado/${contribuinte}/contribuicao`, { valor: 100 })).devo[0];
  pg = (await ok('', 'POST', `/api/publico/convidado/${contribuinte}/pagamentos/${pg.id}/comprovante`, PNG, { tipo: 'image/png' })).devo[0];
  const campanha = { nome: 'K', jogo: 'rpg', mestreId: contato, inicio: daqui(48), frequencia: 'semanal' };
  const k = (await ok(dono, 'POST', `/api/turmas/${turma}/campanhas`, { ...campanha, jogadorIds: [] })).id;
  const { jogadores: [{ id: jogador }], sessoes: [{ id: partida }] } = await ok(dono, 'GET', `/api/campanhas/${k}`);
  await ok(dono, 'POST', `/api/turmas/${turma}/enquetes`, { titulo: 'Quando?', datas: [daqui(48), daqui(72)] });
  const enquete = (await db.q('SELECT id FROM enquetes WHERE turma_id = $1', [turma]))[0]!.id;

  const pedido = async (campos: string, ids: string[]) => (await db.q(`INSERT INTO pedidos_cota (turma_id, ${campos}, cotas, valor) VALUES ($1, $2, $3, 1, 100) RETURNING id`, [turma, ...ids]))[0]!.id as string;
  const [noBolao, noEvento] = [await pedido('bolao_id, participacao_id', [b, p]), await pedido('evento_id, pagamento_id', [vaquinha, pg.id])];

  const volta = async (campos: string, ids: string[]) => (await db.q(`INSERT INTO devolucoes (turma_id, ${campos}, cotas, valor) VALUES ($1, $2, $3, 1, 100) RETURNING id`, [turma, ...ids]))[0]!.id as string;
  const [volta1, volta2] = [await volta('bolao_id, participacao_id', [b, p]), await volta('evento_id, pagamento_id', [vaquinha, pg.id])];

  // [endereço, corpo, o que o membro recebe]
  const DE_TURMA: Record<string, [string, unknown, number]> = {
    'GET /api/turmas/:id': [turma, undefined, 200],
    'PUT /api/turmas/:id': [turma, { nome: 'X' }, 403],
    'DELETE /api/turmas/:id': [turma, undefined, 403],
    'POST /api/turmas/:id/pessoas': [turma, { pessoas: [{ nome: 'X' }] }, 403],
    'POST /api/turmas/:id/convites': [turma, {}, 403],
    'POST /api/turmas/:id/boloes': [turma, bolao, 200],
    'PUT /api/pessoas/:id': [contato, { nome: 'X' }, 403],
    'DELETE /api/pessoas/:id': [contato, undefined, 403],
    'PUT /api/pessoas/:id/papel': [contato, { papel: 'admin' }, 403],
    'POST /api/pessoas/:id/desvincular': [contato, undefined, 403],
    'DELETE /api/convites/:id': [convite, undefined, 403],
    'GET /api/boloes/:id': [b, undefined, 403],
    'PUT /api/boloes/:id': [b, bolao, 403],
    'DELETE /api/boloes/:id': [b, undefined, 403],
    'POST /api/boloes/:id/fechar': [b, undefined, 403],
    'POST /api/boloes/:id/repetir': [b, { titulo: 'X', sorteioEm: daqui(48), pagarAte: daqui(24), jogos: true }, 403],
    'POST /api/boloes/:id/reabrir': [b, { motivo: 'teste' }, 403],
    'POST /api/boloes/:id/cancelar': [b, { motivo: 'teste' }, 403],
    'POST /api/boloes/:id/participacoes': [b, { pessoaIds: [contato], cotas: 1 }, 403],
    'POST /api/boloes/:id/jogos': [b, { jogos: [{ dezenas: [1, 2, 3, 4, 5, 6] }] }, 403],
    'POST /api/boloes/:id/bilhetes': [b, PNG, 403],
    'POST /api/boloes/:id/resultado': [b, { origem: 'caixa' }, 403],
    'POST /api/boloes/:id/premio': [b, { premio: 1 }, 403],
    'PUT /api/participacoes/:id': [p, { cotas: 2 }, 403],
    'DELETE /api/participacoes/:id': [p, undefined, 403],
    'POST /api/participacoes/:id/pagamento': [p, { acao: 'confirmar' }, 403],
    'POST /api/participacoes/:id/comprovante': [p, PNG, 403],
    'POST /api/participacoes/:id/premio': [p, { pago: true }, 403],
    'POST /api/boloes/pedidos/:id': [noBolao, { acao: 'aprovar' }, 403],
    'POST /api/eventos/pedidos/:id': [noEvento, { acao: 'aprovar' }, 403],
    'POST /api/boloes/devolucoes/:id': [volta1, { feita: true }, 403],
    'POST /api/eventos/devolucoes/:id': [volta2, { feita: true }, 403],
    'PUT /api/convidados/:id/cotas': [c.id, { cotas: 2 }, 403],
    'PUT /api/despesas/:id': [ev.despesas[0].id, { descricao: 'X', valor: 1 }, 403],
    'PUT /api/pagamentos/:id': [pg.id, { valor: 1 }, 403],
    'DELETE /api/jogos/:id': [x.jogos[0].id, undefined, 403],
    'GET /api/arquivos/:id': [x.bilhetes[0].id, undefined, 403],
    'DELETE /api/arquivos/:id': [x.bilhetes[0].id, undefined, 403],
    'PUT /api/pessoas/:id/aniversario': [contato, { dia: 1, mes: 1, ano: null }, 403],
    'POST /api/turmas/:id/eventos': [turma, { ...novoEvento, modulo: 'almoco' }, 200],
    'GET /api/eventos/:id': [e, undefined, 403],
    'PUT /api/eventos/:id': [e, { titulo: 'X', em: daqui(5) }, 403],
    'DELETE /api/eventos/:id': [e, undefined, 403],
    'POST /api/eventos/:id/situacao': [e, { status: 'encerrado' }, 403],
    'POST /api/eventos/:id/convidados': [e, { pessoaIds: [contato] }, 403],
    'POST /api/eventos/:id/novo-link': [e, undefined, 403],
    'POST /api/eventos/:id/repetir': [e, { titulo: 'X', em: daqui(5) }, 403],
    'POST /api/convidados/:id/novo-link': [c.id, undefined, 403],
    'POST /api/jogadores/:id/novo-link': [jogador, undefined, 403],
    'POST /api/boloes/:id/novo-link': [b, undefined, 403],
    'PUT /api/boloes/:id/entrada': [b, { aceita: true }, 403],
    'PUT /api/eventos/:id/entrada': [e, { aceita: true }, 403],
    'PUT /api/campanhas/:id/entrada': [k, { aceita: true }, 403],
    'POST /api/campanhas/:id/novo-link': [k, undefined, 403],
    'POST /api/pessoas/:id/pedido': [contato, { aceitar: true }, 403],
    'POST /api/participacoes/:id/novo-link': [p, undefined, 403],
    'PUT /api/convidados/:id/presenca': [c.id, { resposta: 'vou' }, 403],
    'PUT /api/convidados/:id/divide': [c.id, { divide: false }, 403],
    'PUT /api/convidados/:id/pix': [c.id, { pixTipo: '' }, 403],
    'DELETE /api/convidados/:id': [c.id, undefined, 403],
    'POST /api/eventos/:id/itens': [e, { itens: [{ nome: 'X' }] }, 403],
    'POST /api/eventos/:id/compras': [e, undefined, 403],
    'POST /api/despesas/:id/nota': [ev.despesas[0].id, PNG, 403],
    'DELETE /api/anexos/:id': [pg.comprovantes[0].id, undefined, 403],
    'POST /api/eventos/:id/contribuicoes': [vaquinha, { convidadoId: c.id, valor: 1 }, 403],
    'POST /api/eventos/:id/cartao': [vaquinha, undefined, 403],
    'PUT /api/eventos/:id/anfitriao': [e, { pessoaId: null }, 403],
    'POST /api/eventos/:id/times': [partida, { quantos: 2 }, 403],
    'PUT /api/eventos/:id/placar': [partida, { pontos: [1, 2] }, 403],
    'POST /api/turmas/:id/enquetes': [turma, { titulo: 'X', datas: [daqui(5), daqui(6)] }, 200],
    'POST /api/enquetes/:id/situacao': [enquete, { aberta: false }, 403],
    'DELETE /api/enquetes/:id': [enquete, undefined, 403],
    'PUT /api/itens/:id': [ev.itens[0].id, { responsavelId: null }, 403],
    'DELETE /api/itens/:id': [ev.itens[0].id, undefined, 403],
    'POST /api/eventos/:id/despesas': [e, { convidadoId: c.id, descricao: 'X', valor: 1 }, 403],
    'DELETE /api/despesas/:id': [ev.despesas[0].id, undefined, 403],
    'POST /api/eventos/:id/contas': [e, { fechar: true }, 403],
    'POST /api/pagamentos/:id': [pg.id, { acao: 'confirmar' }, 403],
    'GET /api/anexos/:id': [pg.comprovantes[0].id, undefined, 403],
    'POST /api/eventos/:id/restricoes': [amigo, { deId: a1.id, paraId: a2.id }, 403],
    'DELETE /api/restricoes/:id': [restricao, undefined, 403],
    'POST /api/eventos/:id/sorteio': [amigo, undefined, 403],
    'DELETE /api/eventos/:id/sorteio': [amigo, undefined, 403],
    'POST /api/eventos/:id/presentes': [festa, { nome: 'X' }, 403],
    'DELETE /api/presentes/:id': [presente, undefined, 403],
    'PUT /api/eventos/:id/resumo': [e, { resumo: 'X' }, 403],
    'POST /api/turmas/:id/campanhas': [turma, { ...campanha, jogadorIds: [] }, 200],
    'GET /api/campanhas/:id': [k, undefined, 403],
    'PUT /api/campanhas/:id': [k, campanha, 403],
    'POST /api/campanhas/:id/situacao': [k, { status: 'encerrada' }, 403],
    'POST /api/campanhas/:id/sessoes': [k, { em: daqui(99) }, 403],
    'POST /api/campanhas/:id/jogadores': [k, { pessoaIds: [contato] }, 403],
    'PUT /api/jogadores/:id': [jogador, { personagem: 'X' }, 403],
    'DELETE /api/jogadores/:id': [jogador, undefined, 403],
  };
  // Não devolvem dados de uma turma escolhida pelo endereço: dependem da própria conta ou de um link secreto.
  const SEM_TURMA = [
    'GET /api/saude', 'POST /api/login', 'POST /api/logout', 'GET /api/eu', 'PUT /api/eu', 'POST /api/sair-de-todos', 'POST /api/senha', 'POST /api/organizador', 'GET /api/erros',
    'POST /api/login/codigo', 'POST /api/duas-etapas/iniciar', 'POST /api/duas-etapas/ativar', 'POST /api/duas-etapas/codigos', 'POST /api/duas-etapas/desligar', 'DELETE /api/contas/:id/duas-etapas',
    'GET /api/contas', 'POST /api/contas/:id/aprovar', 'DELETE /api/contas/:id', 'POST /api/google/ligar', 'DELETE /api/google', 'POST /api/contas/:id/bloqueio', 'GET /api/eu/dados', 'POST /api/eu/apagar',
    'GET /api/avisos', 'POST /api/avisos/lidos', 'GET /api/avisos/novos', 'POST /api/aparelhos', 'GET /api/boloes/conta',
    'POST /api/contas/:id/link-senha', 'GET /api/inicio', 'POST /api/turmas', 'POST /api/convites/:token/aceitar',
    'GET /api/loterias', 'GET /api/loterias/:loteria/proximo', 'GET /api/loterias/:loteria/resultado', 'GET /api/loterias/:loteria/resultado/:concurso',
  ];
  const novas = privado.rotas.filter((r) => !DE_TURMA[r] && !SEM_TURMA.includes(r) && !r.includes(' /api/publico/'));
  assert.deepEqual(novas, [], 'classifique as rotas novas neste teste');
  for (const r of Object.keys(DE_TURMA)) assert.ok(privado.rotas.includes(r), `${r} não existe mais`);

  for (const [rota, [id, corpo, doMembro]] of Object.entries(DE_TURMA)) {
    const [metodo, url] = rota.replace(':id', id).split(' ') as [string, string];
    const tipo = corpo === PNG ? 'image/png' : '';
    assert.equal((await chamar('', metodo, url, corpo, { tipo })).status, 401, `${rota} sem conta`);
    const fora = await chamar(deFora, metodo, url, corpo, { tipo });
    assert.equal(fora.status, 404, `${rota} com conta de fora: ${JSON.stringify(fora.corpo)}`);
    assert.equal((await chamar(membro, metodo, url, corpo, { tipo })).status, doMembro, `${rota} com membro`);
  }
  const deForaVe = await ok(deFora, 'GET', '/api/inicio');
  assert.deepEqual([deForaVe.boloes, deForaVe.eventos], [[], []]);
});

test('membro não vê contatos nem Pix, e organiza o evento que criou', async () => {
  const turma = await novaTurma();
  await ok(dono, 'PUT', `/api/turmas/${turma}`, { nome: 'Família', pixTipo: 'celular', pixChave: '43 99999-0000', pixTitular: 'Dono' });
  await ok(dono, 'POST', `/api/turmas/${turma}/pessoas`, { pessoas: [{ nome: 'Contato', telefone: '43 98888-1111', email: 'contato@exemplo.com', observacao: 'segredo' }] });
  const { cookie } = await convidado(turma, 'Membro');
  const visto = JSON.stringify(await ok(cookie, 'GET', `/api/turmas/${turma}`));
  for (const s of ['98888', '99999', 'contato@', 'segredo']) assert.ok(!visto.includes(s), `vazou ${s}`);

  const { id: doDono } = await ok(dono, 'POST', `/api/turmas/${turma}/boloes`, bolao);
  const { id: meu } = await ok(cookie, 'POST', `/api/turmas/${turma}/boloes`, { ...bolao, titulo: 'Meu', incluirTodos: false });
  const { boloes } = await ok(cookie, 'GET', '/api/inicio');
  const alheio = boloes.find((b: any) => b.id === doDono);
  assert.deepEqual([alheio.gere, alheio.emAnalise, alheio.meuPagamento], [false, null, 'pendente']);
  assert.equal((await ok('', 'GET', `/api/publico/participacao/${alheio.meuToken}`)).eu.nome, 'Membro');
  assert.equal(boloes.find((b: any) => b.id === meu).gere, true);
  assert.equal((await ok(cookie, 'GET', `/api/boloes/${meu}`)).organizador, 'Membro');
  assert.equal((await ok(dono, 'GET', `/api/boloes/${meu}`)).id, meu, 'quem administra também gere');
});

test('no privado só o dono cria turmas; no público, só organizador, até 5', async () => {
  const { cookie } = await convidado(await novaTurma(), 'Leo');
  await recusa(403, /só o dono/, cookie, 'POST', '/api/turmas', { nome: 'X' });
  await recusa(403, /só o dono/, cookie, 'POST', '/api/organizador');
  await recusa(403, /organizador/, cookie, 'POST', '/api/turmas', { nome: 'X' }, { app: publico });
  assert.equal((await ok(cookie, 'POST', '/api/organizador', undefined, { app: publico })).podeCriarTurma, true);
  for (let i = 0; i < 5; i++) await ok(cookie, 'POST', '/api/turmas', { nome: `T${i}` }, { app: publico });
  await recusa(409, /até 5 turmas/, cookie, 'POST', '/api/turmas', { nome: 'T6' }, { app: publico });
  assert.equal((await ok(cookie, 'GET', '/api/inicio')).turmas.length, 6, 'continua na turma em que entrou como convidado');
});

test('no público, a turma vai até 50 pessoas', async () => {
  const turma = await novaTurma();
  const lote = (q: number) => ({ pessoas: Array.from({ length: q }, (_, i) => ({ nome: `P${i}` })) });
  await recusa(409, /até 50 pessoas/, dono, 'POST', `/api/turmas/${turma}/pessoas`, lote(50), { app: publico });
  await ok(dono, 'POST', `/api/turmas/${turma}/pessoas`, lote(49), { app: publico });
  const { token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, {});
  const conta = { nome: 'Tarde', email: 'tarde@exemplo.com', senha: 'senha-bem-grande' };
  await recusa(409, /até 50 pessoas/, '', 'POST', `/api/publico/convite/${token}/conta`, conta, { app: publico });
  assert.equal((await db.q(`SELECT 1 FROM usuarios WHERE email = 'tarde@exemplo.com'`)).length, 0, 'não sobra conta sem turma');
});

test('convite nominal mantém o cadastro e vale uma vez; geral não duplica quem já está', async () => {
  const turma = await novaTurma();
  await ok(dono, 'POST', `/api/turmas/${turma}/pessoas`, { pessoas: [{ nome: 'Avó Rita' }] });
  const { id } = await pessoa(turma, 'Avó Rita');
  const { cookie, email, token } = await convidado(turma, 'Rita', id);
  assert.equal((await pessoa(turma, 'Avó Rita')).temConta, true);
  await recusa(404, /venceu ou foi cancelado/, '', 'GET', `/api/publico/convite/${token}`);
  await recusa(409, /já tem conta/, dono, 'POST', `/api/turmas/${turma}/convites`, { pessoaId: id });

  const geral = (await ok(dono, 'POST', `/api/turmas/${turma}/convites`, {})).token;
  assert.deepEqual(await ok('', 'GET', `/api/publico/convite/${geral}`), { turma: 'Família', convidadoPor: 'Dono S.', para: null });
  const antes = (await ok(dono, 'GET', `/api/turmas/${turma}`)).pessoas.length;
  assert.equal((await ok(cookie, 'POST', `/api/convites/${geral}/aceitar`)).turmaId, turma);
  assert.equal((await ok(dono, 'GET', `/api/turmas/${turma}`)).pessoas.length, antes);

  // Quem já tem conta entra em outra turma sem criar uma segunda.
  const outra = await novaTurma('Amigos');
  const convite = (await ok(dono, 'POST', `/api/turmas/${outra}/convites`, {})).token;
  await recusa(409, /Já existe uma conta/, '', 'POST', `/api/publico/convite/${convite}/conta`, { nome: 'Rita', email: ` ${email.toUpperCase()} `, senha: 'senha-bem-grande' });
  await ok(cookie, 'POST', `/api/convites/${convite}/aceitar`);
  assert.equal((await ok(cookie, 'GET', '/api/inicio')).turmas.length, 2);
});

test('convite vencido ou cancelado não abre, e o token não fica no banco', async () => {
  const turma = await novaTurma();
  const { id, token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, {});
  assert.equal((await db.q('SELECT 1 FROM convites WHERE token_hash = $1', [token])).length, 0);
  await db.q(`UPDATE convites SET expira_em = now() - interval '1 second' WHERE id = $1`, [id]);
  await recusa(404, /venceu/, '', 'GET', `/api/publico/convite/${token}`);
  await recusa(404, /venceu/, dono, 'POST', `/api/convites/${token}/aceitar`);
  const outro = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, {});
  await ok(dono, 'DELETE', `/api/convites/${outro.id}`);
  await recusa(404, /cancelado/, '', 'GET', `/api/publico/convite/${outro.token}`);
});

test('a turma sempre tem um administrador, e quem sai perde o acesso', async () => {
  const turma = await novaTurma();
  const { cookie } = await convidado(turma, 'Leo');
  const eu = await pessoa(turma, 'Dono Silva');
  const leo = await pessoa(turma, 'Leo');
  await recusa(409, /pelo menos um administrador/, dono, 'PUT', `/api/pessoas/${eu.id}/papel`, { papel: 'membro' });
  await recusa(409, /pelo menos um administrador/, dono, 'POST', `/api/pessoas/${eu.id}/desvincular`);
  await recusa(409, /pelo menos um administrador/, dono, 'DELETE', `/api/pessoas/${eu.id}`);
  await ok(dono, 'POST', `/api/turmas/${turma}/pessoas`, { pessoas: [{ nome: 'Sem Conta' }] });
  await recusa(409, /tem conta/, dono, 'PUT', `/api/pessoas/${(await pessoa(turma, 'Sem Conta')).id}/papel`, { papel: 'admin' });
  await ok(dono, 'PUT', `/api/pessoas/${leo.id}/papel`, { papel: 'admin' });
  await recusa(403, /quem criou/, cookie, 'DELETE', `/api/turmas/${turma}`);
  await ok(dono, 'PUT', `/api/pessoas/${leo.id}/papel`, { papel: 'membro' });
  await ok(cookie, 'POST', `/api/pessoas/${leo.id}/desvincular`);
  await recusa(404, /não encontrada/, cookie, 'GET', `/api/turmas/${turma}`);
  assert.equal((await pessoa(turma, 'Leo')).temConta, false, 'o contato e o histórico continuam');
});

test('link de senha: só o dono gera, vale uma vez e derruba as sessões', async () => {
  const { cookie, email } = await convidado(await novaTurma(), 'Esquecida');
  await recusa(403, /dono/, cookie, 'GET', '/api/contas');
  await recusa(403, /dono/, dono, 'GET', '/api/contas', undefined, { app: publico });
  const conta = (await ok(dono, 'GET', '/api/contas')).find((c: any) => c.email === email);
  await recusa(403, /dono/, cookie, 'POST', `/api/contas/${conta.id}/link-senha`);
  const velho = (await ok(dono, 'POST', `/api/contas/${conta.id}/link-senha`)).token;
  const { token } = await ok(dono, 'POST', `/api/contas/${conta.id}/link-senha`);
  await recusa(404, /venceu/, '', 'POST', '/api/publico/senha', { token: velho, nova: 'outra-senha-boa' });
  await ok('', 'POST', '/api/publico/senha', { token, nova: 'outra-senha-boa' });
  await recusa(404, /já foi usado/, '', 'POST', '/api/publico/senha', { token, nova: 'outra-senha-boa' });
  await recusa(401, /Entre/, cookie, 'GET', '/api/eu');
  await ok('', 'POST', '/api/login', { email, senha: 'outra-senha-boa' });
  const vencido = (await ok(dono, 'POST', `/api/contas/${conta.id}/link-senha`)).token;
  await db.q(`UPDATE links_senha SET expira_em = now() - interval '1 second' WHERE token_hash = $1`, [resumo(vencido)]);
  await recusa(404, /venceu/, '', 'POST', '/api/publico/senha', { token: vencido, nova: 'outra-senha-boa' });

  // Quem lembrou da senha e a trocou não deixa um link aberto por 24 horas.
  const { token: sobrou } = await ok(dono, 'POST', `/api/contas/${conta.id}/link-senha`);
  const { cookie: dentro } = await chamar('', 'POST', '/api/login', { email, senha: 'outra-senha-boa' });
  await ok(dentro, 'POST', '/api/senha', { atual: 'outra-senha-boa', nova: 'senha-lembrada-1' });
  await recusa(404, /venceu/, '', 'POST', '/api/publico/senha', { token: sobrou, nova: 'senha-de-estranho' });
});

test('Pix do bolão substitui o da turma, e toda troca de destino aparece no histórico', async () => {
  const turma = await novaTurma();
  const daTurma = { nome: 'Família', pixTipo: 'celular', pixChave: '43 99999-0000', pixTitular: 'Dono' };
  await ok(dono, 'PUT', `/api/turmas/${turma}`, daTurma);
  const { cookie } = await convidado(turma, 'Leo');
  const { id } = await ok(cookie, 'POST', `/api/turmas/${turma}/boloes`, bolao);
  let b = await ok(cookie, 'GET', `/api/boloes/${id}`);
  const pagina = async () => (await ok('', 'GET', `/api/publico/participacao/${b.participacoes[0].token}`)).pix;
  assert.equal((await pagina()).titular, 'Dono');
  await ok(dono, 'PUT', `/api/turmas/${turma}`, { ...daTurma, pixChave: '43 98888-0000' });
  assert.match((await ok(cookie, 'GET', `/api/boloes/${id}`)).historico[0].texto, /chave Pix da turma/);

  const { incluirTodos: _, ...campos } = bolao;
  await recusa(400, /titular/, cookie, 'PUT', `/api/boloes/${id}`, { ...campos, pixTipo: 'email', pixChave: 'leo@exemplo.com', pixTitular: '' });
  b = await ok(cookie, 'PUT', `/api/boloes/${id}`, { ...campos, pixTipo: 'email', pixChave: 'leo@exemplo.com', pixTitular: 'Leo' });
  assert.match(b.historico[0].texto, /chave Pix/);
  assert.ok(!b.historico[0].texto.includes('leo@'));
  assert.equal((await pagina()).chave, 'leo@exemplo.com');
  assert.ok(!JSON.stringify(await ok('', 'GET', `/api/publico/bolao/${b.token}`)).includes('leo@'));
  assert.equal((await ok(cookie, 'PUT', `/api/boloes/${id}`, campos)).pix.titular, 'Leo', 'sem os campos, a chave continua');
  await ok(cookie, 'PUT', `/api/boloes/${id}`, { ...campos, pixTipo: '' });
  assert.equal((await pagina()).titular, 'Dono');
});
