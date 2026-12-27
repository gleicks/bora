import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { cenario, convidado, daqui, PNG, type Cenario } from './apoio.ts';

let s: Cenario;
before(async () => { s = await cenario(); });
after(() => s.fechar());

const de = (b: any, nome: string) => b.participacoes.find((p: any) => p.nome.startsWith(nome));
const pagar = (id: string) => s.ok(s.dono, 'POST', `/api/participacoes/${id}/pagamento`, { acao: 'confirmar' });

/** Bolão de R$ 10,00 a cota, em que Ana pagou duas e Beto ainda não pagou. */
async function bolao() {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const { id } = await s.ok(s.dono, 'POST', `/api/turmas/${t.id}/boloes`, { titulo: 'Quina', loteria: 'quina', sorteioEm: daqui(48), pagarAte: daqui(24), valorCota: 1000, incluirTodos: true });
  let b = await s.ok(s.dono, 'GET', `/api/boloes/${id}`);
  const ana = de(b, 'Ana').id as string;
  await s.ok(s.dono, 'PUT', `/api/participacoes/${ana}`, { cotas: 2 });
  b = await pagar(ana);
  return { t, id: id as string, ana, link: `/api/publico/participacao/${de(b, 'Ana').token}`, beto: de(b, 'Beto') };
}

test('bolão: quem organiza tira uma cota paga, e o valor sai do total na hora', async () => {
  const { t, ana } = await bolao();
  const conta = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const b = await s.ok(s.dono, 'PUT', `/api/participacoes/${ana}`, { cotas: 1 });
  assert.deepEqual([de(b, 'Ana').cotas, de(b, 'Ana').pagamento, de(b, 'Ana').devolucoes], [1, 'pago', []]);
  assert.deepEqual([b.totais.cotasPagas, b.totais.arrecadado, b.totais.aDevolver], [1, 1000, 0]);
  assert.equal(b.historico[0].texto, 'Mudou Ana P. de 2 para 1 cota, com o pagamento já aprovado.');
  assert.equal((await s.avisos(conta.cookie))[0]!.texto, 'Quem organiza mudou a sua parte de 2 para 1 cota. Agora ela é de R$ 10,00.');
  await s.recusa(404, /./, conta.cookie, 'PUT', '/api/participacoes/00000000-0000-4000-8000-000000000000', { cotas: 1 });
  assert.equal((await s.chamar(conta.cookie, 'PUT', `/api/participacoes/${ana}`, { cotas: 9 })).status, 403, 'membro comum não muda');
});

test('bolão: a pessoa tira uma cota paga, e o valor fica no total até ser devolvido', async () => {
  const { t, id, ana, link, beto } = await bolao();
  assert.equal((await s.ok('', 'GET', link)).eu.podeRemover, true);
  await s.recusa(409, /pelo menos uma cota/, '', 'POST', `${link}/remover`, { cotas: 2 });
  await s.recusa(409, /pagamento/, '', 'POST', `/api/publico/participacao/${beto.token}/remover`, { cotas: 1 });
  const p = await s.ok('', 'POST', `${link}/remover`, { cotas: 1 });
  assert.deepEqual([p.eu.cotas, p.eu.pagamento, p.eu.podeRemover, p.eu.devolucoes.map((d: any) => [d.cotas, d.valor, d.feitaEm])], [1, 'pago', false, [[1, 1000, null]]]);
  let b = await s.ok(s.dono, 'GET', `/api/boloes/${id}`);
  assert.deepEqual([b.totais.cotasPagas, b.totais.arrecadado, b.totais.aDevolver, b.totais.saldo], [1, 2000, 1000, 1000]);
  assert.equal(b.historico[0].texto, 'Tirou 1 cota já paga e ficou com 1. Falta devolver R$ 10,00.');
  assert.equal((await s.avisos(s.dono))[0]!.texto, 'Ana P. tirou 1 cota já paga. Falta você devolver R$ 10,00.');
  await s.recusa(409, /devolução/, s.dono, 'POST', `/api/participacoes/${ana}/pagamento`, { acao: 'desfazer' });

  const url = `/api/boloes/devolucoes/${de(b, 'Ana').devolucoes[0].id}`;
  const conta = await s.comConta(t.id, t.p.Beto!, 'Beto');
  assert.equal((await s.chamar(conta.cookie, 'POST', url, { feita: true })).status, 403);
  b = await s.ok(s.dono, 'POST', url, { feita: true });
  assert.deepEqual([b.totais.arrecadado, b.totais.aDevolver], [1000, 0]);
  assert.equal(b.historico[0].texto, 'Devolveu R$ 10,00 a Ana P.');
  b = await s.ok(s.dono, 'POST', url, { feita: false });
  assert.deepEqual([b.totais.arrecadado, b.totais.aDevolver], [2000, 1000]);
});

test('bolão: um pedido aprovado antes da alteração não desconta duas vezes nem prende o pagamento', async () => {
  const { id, ana, link } = await bolao();
  await s.ok('', 'POST', `${link}/pedidos?cotas=1`);
  let b = await s.ok(s.dono, 'GET', `/api/boloes/${id}`);
  const pedido = `/api/boloes/pedidos/${de(b, 'Ana').pedidos[0].id}`;
  await s.recusa(409, /esperando resposta/, '', 'POST', `${link}/remover`, { cotas: 1 });
  await s.ok(s.dono, 'POST', pedido, { acao: 'aprovar' });
  b = await s.ok(s.dono, 'PUT', `/api/participacoes/${ana}`, { cotas: 1 });
  assert.equal(de(b, 'Ana').pedidos[0].situacao, 'ajustado');
  await s.recusa(409, /não está aprovado/, s.dono, 'POST', pedido, { acao: 'desfazer' });
  b = await s.ok(s.dono, 'POST', `/api/participacoes/${ana}/pagamento`, { acao: 'desfazer' });
  assert.deepEqual([de(b, 'Ana').cotas, de(b, 'Ana').pagamento, b.totais.arrecadado], [1, 'pendente', 0]);
});

test('bolão: excluir quem pagou tira tudo do total, e só quem organiza pode', async () => {
  const { t, id, ana, link } = await bolao();
  const conta = await s.comConta(t.id, t.p.Ana!, 'Ana');
  await s.ok('', 'POST', `${link}/pedidos?cotas=1`, PNG);
  await s.ok(s.dono, 'POST', `/api/boloes/pedidos/${de(await s.ok(s.dono, 'GET', `/api/boloes/${id}`), 'Ana').pedidos[0].id}`, { acao: 'aprovar' });
  await s.ok('', 'POST', `${link}/remover`, { cotas: 1 });
  assert.equal((await s.chamar(conta.cookie, 'DELETE', `/api/participacoes/${ana}`)).status, 403);
  const b = await s.ok(s.dono, 'DELETE', `/api/participacoes/${ana}`);
  assert.equal(de(b, 'Ana'), undefined);
  assert.deepEqual([b.totais.cotasPagas, b.totais.arrecadado, b.totais.aDevolver], [0, 0, 0]);
  assert.equal(b.historico[0].texto, 'Removeu Ana P. do bolão, com 2 cotas já pagas. Saiu do total: R$ 30,00.');
  assert.equal((await s.avisos(conta.cookie))[0]!.texto, 'Quem organiza tirou você do bolão. Se você já pagou, combine a devolução.');
  assert.equal((await s.chamar('', 'GET', link)).status, 404);
});

test('vaquinha: tirar quem contribuiu diminui o total', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const { id, c } = await s.evento(t.id, { modulo: 'vaquinha', homenageadoId: t.p.Ana, pixTipo: 'email', pixChave: 'v@exemplo.com', pixTitular: 'Dono' });
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/contribuicoes`, { convidadoId: c.Beto.id, valor: 5000 });
  const e = await s.ok(s.dono, 'DELETE', `/api/convidados/${c.Beto.id}`);
  assert.deepEqual([e.arrecadado, e.pagamentos.length, e.historico[0].texto], [0, 0, 'Removeu Beto R. do evento, com a contribuição.']);
});

test('bolão: depois do sorteio ou fechado, as cotas não mudam', async () => {
  const { id, ana, link } = await bolao();
  await s.db.q(`UPDATE boloes SET sorteio_em = now() - interval '1 hour', pagar_ate = now() - interval '2 hours' WHERE id = $1`, [id]);
  await s.recusa(409, /sorteio já aconteceu/, s.dono, 'PUT', `/api/participacoes/${ana}`, { cotas: 1 });
  await s.recusa(409, /sorteio já aconteceu/, s.dono, 'DELETE', `/api/participacoes/${ana}`);
  await s.recusa(409, /prazo/, '', 'POST', `${link}/remover`, { cotas: 1 });
  await s.db.q(`UPDATE boloes SET status = 'fechado', sorteio_em = now() + interval '1 day' WHERE id = $1`, [id]);
  await s.recusa(409, /fechado/, s.dono, 'PUT', `/api/participacoes/${ana}`, { cotas: 1 });
  await s.recusa(409, /fechado/, '', 'POST', `${link}/remover`, { cotas: 1 });
});

test('churrasco: gasto editado com as contas abertas e pagamento alterado depois de fechadas', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const { id, c } = await s.evento(t.id, { modulo: 'churrasco' });
  await s.vou(c.Ana.token);
  await s.vou(c.Beto.token);
  let e = await s.ok(s.dono, 'POST', `/api/eventos/${id}/despesas`, { convidadoId: c.Ana.id, descricao: 'Carne', valor: 20000 });
  const gasto = `/api/despesas/${e.despesas[0].id}`;
  e = await s.ok(s.dono, 'PUT', gasto, { descricao: 'Picanha', valor: 10000 });
  assert.deepEqual([e.despesas[0].descricao, e.contas.total, e.historico[0].texto], ['Picanha', 10000, 'Alterou o gasto "Carne", de R$ 200,00, para "Picanha", de R$ 100,00.']);
  await s.recusa(409, /Só os jogos/, s.dono, 'PUT', `/api/convidados/${c.Ana.id}/cotas`, { cotas: 2 });

  e = await s.ok(s.dono, 'POST', `/api/eventos/${id}/contas`, { fechar: true });
  await s.recusa(409, /contas já foram fechadas/, s.dono, 'PUT', gasto, { descricao: 'Picanha', valor: 1 });
  const pg = e.pagamentos[0];
  await s.ok(s.dono, 'POST', `/api/pagamentos/${pg.id}`, { acao: 'confirmar' });

  // Beto pede uma cota a mais, ela é aprovada e ele desiste: fica a devolver.
  const beto = convidado(c.Beto.token);
  let p = await s.ok('', 'POST', `${beto}/pedidos?cotas=1`);
  const pedido = p.devo[0].pedidos[0].id;
  await s.recusa(409, /não está aprovado/, '', 'POST', `${beto}/pedidos/${pedido}/retirar`);
  await s.ok(s.dono, 'POST', `/api/eventos/pedidos/${pedido}`, { acao: 'aprovar' });
  await s.recusa(404, /./, '', 'POST', `${convidado(c.Ana.token)}/pedidos/${pedido}/retirar`);
  p = await s.ok('', 'POST', `${beto}/pedidos/${pedido}/retirar`);
  assert.deepEqual([p.devo[0].valor, p.devo[0].situacao, p.devo[0].devolucoes[0].valor], [5000, 'pago', 5000]);
  await s.recusa(409, /não está aprovado/, '', 'POST', `${beto}/pedidos/${pedido}/retirar`);
  await s.recusa(409, /devolução/, s.dono, 'POST', `/api/pagamentos/${pg.id}`, { acao: 'desfazer' });
  e = await s.ok(s.dono, 'POST', `/api/eventos/devolucoes/${p.devo[0].devolucoes[0].id}`, { feita: true });
  assert.ok(e.pagamentos[0].devolucoes[0].feitaEm);

  e = await s.ok(s.dono, 'PUT', `/api/pagamentos/${pg.id}`, { valor: 3000 });
  assert.deepEqual([e.pagamentos[0].valor, e.pagamentos[0].situacao, e.historico[0].texto], [3000, 'pago', 'Mudou o pagamento de Beto R. de R$ 50,00 para R$ 30,00.']);
  assert.equal((await s.chamar(s.dono, 'PUT', `/api/pagamentos/${pg.id}`, { valor: 0 })).status, 400);
});

test('jogos: as cotas no racha mudam a parte de cada um', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const { id: jogo } = await s.ok(s.dono, 'POST', `/api/turmas/${t.id}/campanhas`, { nome: 'Fut', jogo: 'futsal', mestreId: t.p.Ana, inicio: daqui(5), frequencia: 'avulsa', jogadorIds: [t.p.Beto] });
  const id = (await s.db.q('SELECT id FROM eventos WHERE campanha_id = $1', [jogo]))[0]!.id as string;
  let e = await s.ok(s.dono, 'GET', `/api/eventos/${id}`);
  const c = s.primeiros(e.convidados);
  await s.vou(c.Ana.token);
  await s.vou(c.Beto.token);
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/despesas`, { convidadoId: c.Ana.id, descricao: 'Quadra', valor: 9000 });
  e = await s.ok(s.dono, 'PUT', `/api/convidados/${c.Beto.id}/cotas`, { cotas: 2 });
  const partes = () => s.primeiros(e.convidados);
  assert.deepEqual([partes().Ana.parte, partes().Beto.parte, partes().Beto.cotas, e.publico.adultos], [3000, 6000, 2, 2]);
  assert.equal(e.historico[0].texto, 'Mudou Beto R. de 1 para 2 cotas no racha.');
  for (const cotas of [0, 21]) assert.equal((await s.chamar(s.dono, 'PUT', `/api/convidados/${c.Beto.id}/cotas`, { cotas })).status, 400);
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/contas`, { fechar: true });
  await s.recusa(409, /contas já estão fechadas/, s.dono, 'PUT', `/api/convidados/${c.Beto.id}/cotas`, { cotas: 1 });
});

test('vaquinha: valor corrigido por quem organiza ou retirado pela pessoa, sem valores no histórico', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const { id, c } = await s.evento(t.id, { modulo: 'vaquinha', homenageadoId: t.p.Ana, pixTipo: 'email', pixChave: 'v@exemplo.com', pixTitular: 'Dono' });
  let e = await s.ok(s.dono, 'POST', `/api/eventos/${id}/contribuicoes`, { convidadoId: c.Beto.id, valor: 5000 });
  e = await s.ok(s.dono, 'PUT', `/api/pagamentos/${e.pagamentos[0].id}`, { valor: 4000 });
  assert.deepEqual([e.arrecadado, e.historico[0].texto], [4000, 'Mudou o valor da contribuição de Beto R.']);
  const beto = convidado(c.Beto.token);
  let p = await s.ok('', 'POST', `${beto}/pedidos?valor=1000`);
  const pedido = p.devo[0].pedidos[0].id;
  await s.ok(s.dono, 'POST', `/api/eventos/pedidos/${pedido}`, { acao: 'aprovar' });
  p = await s.ok('', 'POST', `${beto}/pedidos/${pedido}/retirar`);
  e = await s.ok(s.dono, 'GET', `/api/eventos/${id}`);
  assert.deepEqual([e.pagamentos[0].valor, e.arrecadado], [4000, 5000], 'continua no total até devolver');
  e = await s.ok(s.dono, 'POST', `/api/eventos/devolucoes/${p.devo[0].devolucoes[0].id}`, { feita: true });
  assert.equal(e.arrecadado, 4000);
  assert.ok(e.historico.every((h: any) => !h.texto.includes('R$')));
});
