import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { criarApp } from '../server/app.ts';
import { criarPrimeiroUsuario } from '../server/auth.ts';
import { migrar } from '../server/db.ts';
import { bancoEmbutido } from '../scripts/pglite.ts';

const db = bancoEmbutido();
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
let app: FastifyInstance;
let dono = '';
let n = 0;

async function chamar(cookie: string, metodo: string, url: string, corpo?: unknown) {
  const r = await app.inject({
    method: metodo as any, url, remoteAddress: `10.7.${(n >> 8) & 255}.${n++ & 255}`,
    headers: { ...(cookie ? { cookie } : {}), ...(Buffer.isBuffer(corpo) ? { 'content-type': 'image/png' } : {}) }, ...(corpo === undefined ? {} : { payload: corpo as any }),
  });
  return { status: r.statusCode, corpo: r.json(), cookie: String(r.headers['set-cookie'] ?? '').split(';')[0]! };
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
const novaTurma = async () => (await ok(dono, 'POST', '/api/turmas', { nome: 'Amigos', pixTipo: 'email', pixChave: 'turma@exemplo.com', pixTitular: 'Turma' })).id as string;
async function membro(turma: string, nome: string) {
  const { token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, {});
  return (await chamar('', 'POST', `/api/publico/convite/${token}/conta`, { nome, email: `${nome.toLowerCase()}${n}@exemplo.com`, senha: 'senha-bem-grande' })).cookie;
}
async function bolao(turma: string, aceita?: boolean) {
  const { id } = await ok(dono, 'POST', `/api/turmas/${turma}/boloes`, { titulo: 'Virada', loteria: 'megasena', sorteioEm: daqui(48), pagarAte: daqui(24), valorCota: 2000 });
  return aceita === undefined ? ok(dono, 'GET', `/api/boloes/${id}`) : ok(dono, 'PUT', `/api/boloes/${id}/entrada`, { aceita });
}
async function evento(turma: string, corpo: object) {
  const { id } = await ok(dono, 'POST', `/api/turmas/${turma}/eventos`, { titulo: 'Evento', em: daqui(100), ...corpo });
  return ok(dono, 'PUT', `/api/eventos/${id}/entrada`, { aceita: true });
}
const JOANA = { nome: 'Joana Prado Lima', telefone: '43 98888-7777' };
const entrar = async (tipo: string, token: string, corpo: object = JOANA, cookie = '') => (await ok(cookie, 'POST', `/api/publico/entrar/${tipo}/${token}`, corpo)).link as string;
const chave = (link: string) => link.split('/')[2]!;

before(async () => {
  await migrar(db);
  await criarPrimeiroUsuario(db, { nome: 'Dono Silva', email: 'dono@exemplo.com', senha: 'senha-do-dono' });
  app = await criarApp({ db, buscar: async () => null });
  dono = (await chamar('', 'POST', '/api/login', { email: 'dono@exemplo.com', senha: 'senha-do-dono' })).cookie;
});
after(async () => { await app.close(); await db.fechar(); });

test('o link geral só aceita quem é de fora depois que alguém compartilha', async () => {
  const turma = await novaTurma();
  const b = await bolao(turma);
  assert.equal(b.aceitaDeFora, null);
  assert.deepEqual((await ok('', 'GET', `/api/publico/bolao/${b.token}`)).entrada, { fechada: null, deFora: false, membro: null, meuLink: null });
  await recusa(403, /Só quem é da turma/, '', 'POST', `/api/publico/entrar/bolao/${b.token}`, JOANA);
  await ok(dono, 'PUT', `/api/boloes/${b.id}/entrada`, { aceita: true });
  await recusa(400, /WhatsApp com DDD/, '', 'POST', `/api/publico/entrar/bolao/${b.token}`, { nome: 'Joana' });
  await recusa(400, /Informe o nome/, '', 'POST', `/api/publico/entrar/bolao/${b.token}`, { nome: ' ', telefone: JOANA.telefone });
  await recusa(400, /Confira os campos/, '', 'POST', `/api/publico/entrar/bolao/${b.token}`, { ...JOANA, cotas: 21 });

  const link = await entrar('bolao', b.token, { ...JOANA, cotas: 3 });
  assert.match(link, /^\/p\/[\w-]{24}$/);
  const pagina = await ok('', 'GET', `/api/publico/participacao/${chave(link)}`);
  assert.deepEqual([pagina.eu.nome, pagina.eu.cotas, pagina.eu.valor, pagina.eu.podeMudar, pagina.pix.titular], ['Joana Prado Lima', 3, 6000, true, 'Turma']);

  // Parar de aceitar não fecha o link nem tira quem já entrou.
  await ok(dono, 'PUT', `/api/boloes/${b.id}/entrada`, { aceita: false });
  await recusa(403, /Só quem é da turma/, '', 'POST', `/api/publico/entrar/bolao/${b.token}`, JOANA);
  await ok('', 'GET', `/api/publico/participacao/${chave(link)}`);
});

test('quem entra pelo link fica só naquele evento, e quem organiza sabe de onde veio', async () => {
  const turma = await novaTurma();
  await ok(dono, 'POST', `/api/turmas/${turma}/pessoas`, { pessoas: [{ nome: 'Carlos Lima', telefone: JOANA.telefone }] });
  const maria = await membro(turma, 'Maria');
  const b = await bolao(turma, true);
  await entrar('bolao', b.token);
  const [p] = (await ok(dono, 'GET', `/api/boloes/${b.id}`)).participacoes;
  assert.deepEqual([p.nome, p.peloLink, p.mesmoTelefone, p.pagamento], [JOANA.nome, true, 'Carlos Lima', 'pendente']);

  const publico = JSON.stringify(await ok('', 'GET', `/api/publico/bolao/${b.token}`));
  assert.doesNotMatch(publico, /98888|Prado|Carlos|peloLink|aceitaDeFora/);
  assert.match(publico, /Entrou no bolão pelo link, com 1 cota\./);

  assert.ok(!(await ok(maria, 'GET', `/api/turmas/${turma}`)).pessoas.some((x: any) => x.nome === JOANA.nome));
  assert.equal((await ok(dono, 'GET', `/api/turmas/${turma}`)).pessoas.find((x: any) => x.nome === JOANA.nome).peloLink, true);
  // Não vem junto no próximo evento.
  const { id } = await ok(dono, 'POST', `/api/turmas/${turma}/eventos`, { modulo: 'churrasco', titulo: 'E', em: daqui(9), incluirTodos: true });
  assert.ok(!(await ok(dono, 'GET', `/api/eventos/${id}`)).convidados.some((x: any) => x.nome === JOANA.nome));
});

test('membro com conta entra com um toque, sem duplicar o cadastro, mesmo com a entrada de fora fechada', async () => {
  const turma = await novaTurma();
  const maria = await membro(turma, 'Maria');
  const b = await bolao(turma);
  assert.deepEqual((await ok(maria, 'GET', `/api/publico/bolao/${b.token}`)).entrada, { fechada: null, deFora: false, membro: 'Maria', meuLink: null });
  const link = await entrar('bolao', b.token, { cotas: 2 }, maria);
  assert.equal(await entrar('bolao', b.token, { cotas: 5 }, maria), link, 'dois toques levam à mesma página');
  assert.equal((await ok(maria, 'GET', `/api/publico/bolao/${b.token}`)).entrada.meuLink, link);
  const depois = await ok(dono, 'GET', `/api/boloes/${b.id}`);
  assert.deepEqual(depois.participacoes.map((p: any) => [p.nome, p.cotas, p.peloLink]), [['Maria', 2, false]]);
  assert.equal((await ok(maria, 'GET', '/api/inicio')).boloes[0].meuToken, chave(link));

  // Conta de outra turma é gente de fora.
  const outra = await membro(await novaTurma(), 'Outra');
  assert.equal((await ok(outra, 'GET', `/api/publico/bolao/${b.token}`)).entrada.membro, null);
  await recusa(403, /Só quem é da turma/, outra, 'POST', `/api/publico/entrar/bolao/${b.token}`, {});
});

test('antes de pagar dá para mudar as cotas ou sair; depois do comprovante, não', async () => {
  const turma = await novaTurma();
  const b = await bolao(turma, true);
  const url = `/api/publico/participacao/${chave(await entrar('bolao', b.token))}`;
  await ok('', 'PUT', `${url}/cotas`, { cotas: 4 });
  assert.equal((await ok('', 'GET', url)).eu.valor, 8000);
  await recusa(400, /até 20 cotas/, '', 'PUT', `${url}/cotas`, { cotas: 21 });
  await ok('', 'DELETE', url);
  await recusa(404, /./, '', 'GET', url);
  assert.ok(!(await ok(dono, 'GET', `/api/turmas/${turma}`)).pessoas.some((p: any) => p.nome === JOANA.nome), 'o cadastro sem evento some');

  const outra = `/api/publico/participacao/${chave(await entrar('bolao', b.token))}`;
  assert.equal((await ok('', 'POST', `${outra}/comprovante`, PNG)).eu.podeMudar, false);
  await recusa(409, /não pode mais/, '', 'PUT', `${outra}/cotas`, { cotas: 2 });
  await recusa(409, /não pode mais/, '', 'DELETE', outra);
  // Recusado o comprovante, o arquivo continua como prova.
  const [p] = (await ok(dono, 'GET', `/api/boloes/${b.id}`)).participacoes;
  await ok(dono, 'POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'recusar', motivo: 'Valor errado' });
  await recusa(409, /não pode mais/, '', 'DELETE', outra);
});

test('prazo, fechamento, sorteio e contas fecham a entrada', async () => {
  const turma = await novaTurma();
  const b = await bolao(turma, true);
  const link = await entrar('bolao', b.token);
  await db.q(`UPDATE boloes SET pagar_ate = now() - interval '1 hour' WHERE id = $1`, [b.id]);
  await recusa(409, /prazo para entrar neste bolão/, '', 'POST', `/api/publico/entrar/bolao/${b.token}`, JOANA);
  await recusa(409, /não pode mais/, '', 'DELETE', `/api/publico/participacao/${chave(link)}`);
  await ok(dono, 'POST', `/api/boloes/${b.id}/cancelar`, { motivo: 'teste' });
  assert.match((await ok('', 'GET', `/api/publico/bolao/${b.token}`)).entrada.fechada, /cancelado/);

  const e = await evento(turma, { modulo: 'churrasco', responderAte: daqui(50) });
  const fechar = async (coluna: string, erro: RegExp) => {
    await db.q(`UPDATE eventos SET ${coluna} = now() - interval '1 hour' WHERE id = $1`, [e.id]);
    await recusa(409, erro, '', 'POST', `/api/publico/entrar/evento/${e.token}`, JOANA);
    await db.q(`UPDATE eventos SET ${coluna} = ${coluna === 'em' ? `now() + interval '9 hours'` : 'NULL'} WHERE id = $1`, [e.id]);
  };
  await fechar('responder_ate', /prazo/);
  await fechar('contas_em', /contas/);
  await fechar('sorteio_em', /sorteio/);
  await fechar('em', /já aconteceu/);
  await entrar('evento', e.token);
});

test('evento: entra confirmado, responde pela página e some do cadastro ao ser removido', async () => {
  const turma = await novaTurma();
  const e = await evento(turma, { modulo: 'churrasco' });
  const link = await entrar('evento', e.token);
  assert.match(link, /^\/v\//);
  assert.equal((await ok('', 'GET', `/api/publico/convidado/${chave(link)}`)).eu.resposta, 'vou');
  await ok('', 'POST', `/api/publico/convidado/${chave(link)}/presenca`, { resposta: 'vou', adultos: 1 });
  const [c] = (await ok(dono, 'GET', `/api/eventos/${e.id}`)).convidados;
  assert.deepEqual([c.nome, c.peloLink, c.adultos], [JOANA.nome, true, 1]);
  assert.doesNotMatch(JSON.stringify(await ok('', 'GET', `/api/publico/evento/${e.token}`)), /98888|Prado|peloLink|aceitaDeFora/);
  await ok(dono, 'DELETE', `/api/convidados/${c.id}`);
  assert.equal((await db.q('SELECT 1 FROM pessoas WHERE turma_id = $1 AND pelo_link', [turma])).length, 0);
});

test('vaquinha nunca abre pelo link', async () => {
  const turma = await novaTurma();
  await ok(dono, 'POST', `/api/turmas/${turma}/pessoas`, { pessoas: [{ nome: 'Elisa' }] });
  const elisa = (await ok(dono, 'GET', `/api/turmas/${turma}`)).pessoas.find((p: any) => p.nome === 'Elisa').id;
  const { id } = await ok(dono, 'POST', `/api/turmas/${turma}/eventos`, { modulo: 'vaquinha', titulo: 'V', em: daqui(9), homenageadoId: elisa, pixTipo: 'email', pixChave: 'a@b.co', pixTitular: 'A' });
  await recusa(409, /surpresa/, dono, 'PUT', `/api/eventos/${id}/entrada`, { aceita: true });
});

test('jogo: entra em todas as datas, e o link do jogo sobrevive à troca da regra', async () => {
  const turma = await novaTurma();
  const eu = (await ok(dono, 'GET', `/api/turmas/${turma}`)).minhaPessoaId;
  const jogo = { nome: 'Futsal', jogo: 'futsal', mestreId: eu, inicio: daqui(30), frequencia: 'semanal' };
  const { id } = await ok(dono, 'POST', `/api/turmas/${turma}/campanhas`, { ...jogo, jogadorIds: [] });
  assert.equal((await ok(dono, 'GET', `/api/campanhas/${id}`)).token, null);
  const k = await ok(dono, 'PUT', `/api/campanhas/${id}/entrada`, { aceita: true });
  assert.equal((await ok(dono, 'PUT', `/api/campanhas/${id}/entrada`, { aceita: true })).token, k.token, 'compartilhar de novo não troca o link');
  await ok(dono, 'PUT', `/api/campanhas/${id}`, { ...jogo, inicio: daqui(54) });
  assert.equal((await ok('', 'GET', `/api/publico/evento/${k.token}`)).campanha.nome, 'Futsal');

  const link = await entrar('evento', k.token);
  assert.match(link, /^\/m\//);
  const mesa = await ok('', 'GET', `/api/publico/jogador/${chave(link)}`);
  assert.equal(mesa.sessoes.filter((s: any) => s.convidado).length, 8);
  const depois = await ok(dono, 'GET', `/api/campanhas/${id}`);
  assert.equal(depois.jogadores.find((j: any) => j.nome === JOANA.nome).peloLink, true);

  // O link de uma data leva ao mesmo grupo, e o novo link derruba o anterior.
  const maria = await membro(turma, 'Maria');
  const data = (await ok(maria, 'GET', '/api/inicio')).eventos[0].token;
  const dela = await entrar('evento', data, {}, maria);
  assert.match(dela, /^\/m\//);
  // Data com resposta não some quando o grupo é encerrado.
  await ok('', 'POST', `/api/publico/jogador/${chave(dela)}/sessoes/${mesa.sessoes[0].id}/presenca`, { resposta: 'vou' });
  await ok(dono, 'POST', `/api/campanhas/${id}/novo-link`);
  await recusa(404, /./, '', 'GET', `/api/publico/evento/${k.token}`);
  await ok(dono, 'POST', `/api/campanhas/${id}/situacao`, { status: 'encerrada' });
  await recusa(409, /cancelado|encerrado/, '', 'POST', `/api/publico/entrar/evento/${data}`, JOANA);
});

test('pedido para entrar na turma: conta nova só vale depois da aprovação e mantém o histórico', async () => {
  const turma = await novaTurma();
  const b = await bolao(turma, true);
  const link = await entrar('bolao', b.token);
  const url = `/api/publico/pessoal/participacao/${chave(link)}/turma`;
  assert.deepEqual(await ok('', 'GET', url), { turma: 'Amigos', situacao: 'livre', conta: null });
  const conta = { nome: 'Joana Prado', email: 'joana@exemplo.com', senha: 'senha-da-joana' };
  await recusa(400, /Informe nome, e-mail e senha/, '', 'POST', url, {});
  await recusa(409, /Já existe uma conta/, '', 'POST', url, { ...conta, email: 'dono@exemplo.com' });
  await ok('', 'POST', url, conta);
  assert.equal((await ok('', 'GET', url)).situacao, 'pedido');
  await recusa(409, /já foi enviado/, '', 'POST', url, conta);
  // Outra pessoa com o link não troca a senha de um pedido que ainda espera resposta.
  const intruso = `/api/publico/pessoal/participacao/${chave(await entrar('bolao', b.token, { nome: 'Zé', telefone: '43 97777-0000' }))}/turma`;
  await recusa(409, /Já existe uma conta/, '', 'POST', intruso, { ...conta, senha: 'outra-senha-longa' });
  assert.notEqual((await chamar('', 'POST', '/api/login', { email: conta.email, senha: conta.senha })).status, 200);

  const antes = await ok(dono, 'GET', `/api/turmas/${turma}`);
  assert.deepEqual(antes.pedidos.map((p: any) => [p.nome, p.email]), [[JOANA.nome, conta.email]]);
  assert.equal((await ok(dono, 'GET', '/api/inicio')).turmas.find((t: any) => t.id === turma).pedidos, 1);
  const { pessoaId } = antes.pedidos[0];
  await ok(dono, 'POST', `/api/pessoas/${pessoaId}/pedido`, { aceitar: true });
  await recusa(409, /já foi respondido/, dono, 'POST', `/api/pessoas/${pessoaId}/pedido`, { aceitar: true });

  const joana = (await chamar('', 'POST', '/api/login', { email: conta.email, senha: conta.senha })).cookie;
  const inicio = await ok(joana, 'GET', '/api/inicio');
  assert.deepEqual([inicio.turmas[0].id, inicio.boloes[0].meuToken], [turma, chave(link)]);
  const nela = (await ok(joana, 'GET', `/api/turmas/${turma}`));
  assert.deepEqual([nela.pedidos, nela.pessoas.find((p: any) => p.id === pessoaId).ativo], [[], true]);
  assert.equal((await ok('', 'GET', url)).situacao, 'membro');
});

test('pedido com conta existente, recusa e convite no meio do caminho', async () => {
  const turma = await novaTurma();
  const e = await evento(turma, { modulo: 'almoco' });
  const bia = await membro(await novaTurma(), 'Bia');
  const link = await entrar('evento', e.token, JOANA, bia);
  const url = `/api/publico/pessoal/convidado/${chave(link)}/turma`;
  assert.equal((await ok(bia, 'GET', url)).conta, 'Bia');
  await ok(bia, 'POST', url, {});
  const { pessoaId } = (await ok(dono, 'GET', `/api/turmas/${turma}`)).pedidos[0];
  await ok(dono, 'POST', `/api/pessoas/${pessoaId}/pedido`, { aceitar: false });
  assert.equal((await ok(bia, 'GET', url)).situacao, 'livre');
  await recusa(404, /./, bia, 'GET', `/api/turmas/${turma}`);

  await ok(bia, 'POST', url, {});
  const { token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, {});
  await ok(bia, 'POST', `/api/convites/${token}/aceitar`);
  const nela = await ok(bia, 'GET', `/api/turmas/${turma}`);
  assert.equal(nela.minhaPessoaId, pessoaId, 'o convite aproveita o cadastro que pediu');
  assert.equal((await ok(dono, 'GET', `/api/turmas/${turma}`)).pedidos.length, 0);
});

test('conta criada por convite não herda o pedido que outra pessoa fez com o mesmo e-mail', async () => {
  const pedir = async (turma: string, conta: object) => {
    const link = chave(await entrar('bolao', (await bolao(turma, true)).token));
    await ok('', 'POST', `/api/publico/pessoal/participacao/${link}/turma`, conta);
    return link;
  };
  const pelaConvite = async (turma: string, conta: object) => {
    const { token } = await ok(dono, 'POST', `/api/turmas/${turma}/convites`, {});
    const r = await chamar('', 'POST', `/api/publico/convite/${token}/conta`, conta);
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    return ok(r.cookie, 'GET', '/api/inicio');
  };
  const turma = await novaTurma();
  const conta = (nome: string) => ({ nome, email: `${nome.toLowerCase()}@exemplo.com`, senha: `senha-de-${nome}-1` });
  const pedidos = async () => (await ok(dono, 'GET', `/api/turmas/${turma}`)).pedidos.map((p: any) => p.email);

  // Com um convite para outra turma e o e-mail dela, um estranho entraria na turma que ela pediu assim que o administrador aprovasse.
  await pedir(turma, conta('Lia'));
  await pelaConvite(await novaTurma(), { ...conta('Lia'), senha: 'senha-do-estranho' });
  assert.deepEqual(await pedidos(), [], 'o pedido não passa para a conta do estranho');

  // Com um convite para a mesma turma, ele receberia a participação e o histórico dela.
  const dela = await pedir(turma, conta('Eva'));
  const estranho = await pelaConvite(turma, { ...conta('Eva'), senha: 'senha-do-estranho' });
  assert.ok(estranho.boloes.every((b: any) => b.meuToken !== dela), 'nem a participação dela');

  // Com a mesma senha é a mesma pessoa: o convite vale como aprovação, e o histórico continua.
  const dele = await pedir(turma, conta('Rui'));
  const rui = await pelaConvite(turma, conta('Rui'));
  assert.ok(rui.boloes.some((b: any) => b.meuToken === dele));
  assert.deepEqual(await pedidos(), []);
});
