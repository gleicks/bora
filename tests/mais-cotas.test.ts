import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { cenario, convidado, daqui, PNG, type Cenario } from './apoio.ts';

let s: Cenario;
before(async () => { s = await cenario(); });
after(() => s.fechar());

const participante = (t: string) => `/api/publico/participacao/${t}`;
const de = (b: any, nome: string) => b.participacoes.find((p: any) => p.nome.startsWith(nome));
const responder = (id: string, corpo: object, onde = 'boloes', cookie = s.dono) => [cookie, 'POST', `/api/${onde}/pedidos/${id}`, corpo] as const;

/** Bolão de R$ 10,00 a cota, com uma cota para cada um, e a parte de Ana já confirmada. */
async function bolao(corpo: object = {}) {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const { id } = await s.ok(s.dono, 'POST', `/api/turmas/${t.id}/boloes`, { titulo: 'Quina', loteria: 'quina', sorteioEm: daqui(48), pagarAte: daqui(24), valorCota: 1000, incluirTodos: true, ...corpo });
  let b = await s.ok(s.dono, 'POST', `/api/boloes/${id}/jogos`, { jogos: [{ dezenas: [1, 2, 3, 4, 5] }] });
  b = await s.ok(s.dono, 'POST', `/api/participacoes/${de(b, 'Ana').id}/pagamento`, { acao: 'confirmar' });
  return { t, id: id as string, b, ana: participante(de(b, 'Ana').token), beto: participante(de(b, 'Beto').token), doBolao: () => s.ok(s.dono, 'GET', `/api/boloes/${id}`) };
}

test('bolão: o pedido já vai com o comprovante, só vale depois de aprovado, e aí soma nas cotas', async () => {
  const { id, b, ana, beto, doBolao } = await bolao();
  assert.equal((await s.ok('', 'GET', beto)).eu.podePedir, false);
  await s.recusa(409, /depois que o seu pagamento for confirmado/, '', 'POST', `${beto}/pedidos?cotas=1`);
  assert.equal((await s.ok('', 'GET', ana)).eu.podePedir, true);

  let p = await s.ok('', 'POST', `${ana}/pedidos?cotas=2`, PNG);
  assert.deepEqual([p.eu.cotas, p.eu.valor, p.eu.pagamento, p.eu.podePedir], [1, 1000, 'pago', false], 'o que já foi pago não muda');
  assert.deepEqual(p.eu.pedidos.map((d: any) => [d.cotas, d.valor, d.situacao, d.comprovantes.length]), [[2, 2000, 'aberto', 1]]);
  assert.equal(p.eu.comprovantes.length, 0, 'o comprovante é do pedido, e não do primeiro pagamento');
  await s.recusa(409, /já tem um pedido/, '', 'POST', `${ana}/pedidos?cotas=1`);

  let x = await doBolao();
  assert.deepEqual([x.totais.cotasPagas, x.totais.arrecadado], [1, 1000]);
  assert.match(x.historico[0].texto, /^Pediu mais 2 cotas, R\$ 20,00, e enviou o comprovante\.$/);
  const [aviso] = await s.avisos(s.dono);
  assert.deepEqual([aviso!.titulo, aviso!.texto, aviso!.para], ['Quina', 'Ana P. pediu mais 2 cotas, R$ 20,00, e enviou o comprovante. Falta você aprovar.', `/boloes/${id}`]);

  const pedido = de(x, 'Ana').pedidos[0].id;
  await s.recusa(409, /pedido de mais cotas de Ana Prado/, s.dono, 'POST', `/api/boloes/${id}/fechar`);
  await s.recusa(409, /cotas a mais/, s.dono, 'POST', `/api/participacoes/${de(b, 'Ana').id}/pagamento`, { acao: 'desfazer' });
  x = await s.ok(...responder(pedido, { acao: 'aprovar' }));
  assert.deepEqual([de(x, 'Ana').cotas, de(x, 'Ana').valor, x.totais.cotasPagas, x.totais.arrecadado], [3, 3000, 3, 3000]);
  assert.equal(x.historico[0].texto, 'Aprovou o pedido de mais 2 cotas de Ana P., R$ 20,00. Agora são 3.');
  await s.recusa(409, /já foi respondido/, ...responder(pedido, { acao: 'aprovar' }));

  p = await s.ok('', 'GET', ana);
  assert.deepEqual([p.eu.cotas, p.eu.pedidos[0].situacao, p.eu.podePedir], [3, 'aprovado', true], 'e já dá para pedir de novo');
  await s.recusa(409, /cotas a mais/, s.dono, 'POST', `/api/participacoes/${de(b, 'Ana').id}/pagamento`, { acao: 'desfazer' });
  await s.ok(s.dono, 'POST', `/api/boloes/${id}/fechar`);
  await s.recusa(409, /fechado/, ...responder(pedido, { acao: 'desfazer' }));
  assert.equal((await s.ok('', 'GET', ana)).eu.podePedir, false);
});

test('bolão: sem comprovante também vale, dá para desistir, e a recusa explica o motivo', async () => {
  const { ana, doBolao, t } = await bolao();
  const conta = await s.comConta(t.id, t.p.Ana!, 'Ana');
  for (const q of ['', '?cotas=0', '?cotas=21', '?cotas=1.5', '?cotas=-1', '?valor=500', '?cotas=1&valor=500']) assert.equal((await s.chamar('', 'POST', `${ana}/pedidos${q}`)).status, 400, q);
  assert.equal((await s.chamar('', 'POST', `${ana}/pedidos?cotas=1`, Buffer.from('nada disso'))).status, 400, 'o arquivo precisa ser foto ou PDF');
  assert.equal((await s.ok('', 'GET', ana)).eu.pedidos.length, 0, 'um arquivo recusado não deixa pedido pela metade');

  let p = await s.ok('', 'POST', `${ana}/pedidos?cotas=1`);
  assert.equal(p.eu.pedidos[0].comprovantes.length, 0);
  p = await s.ok('', 'DELETE', `${ana}/pedidos/${p.eu.pedidos[0].id}`);
  assert.deepEqual([p.eu.pedidos, p.eu.podePedir], [[], true]);
  assert.equal((await doBolao()).historico[0].texto, 'Desistiu do pedido de mais 1 cota.');

  p = await s.ok('', 'POST', `${ana}/pedidos?cotas=3`);
  const id = p.eu.pedidos[0].id;
  p = await s.ok('', 'POST', `${ana}/pedidos/${id}/comprovante`, PNG);
  assert.equal(p.eu.pedidos[0].comprovantes.length, 1);
  assert.match((await s.avisos(s.dono))[0]!.texto, /^Ana P\. enviou o comprovante do pedido de mais 3 cotas\. Falta você aprovar\.$/);
  await s.recusa(409, /Você já enviou o comprovante/, '', 'DELETE', `${ana}/pedidos/${id}`);
  for (let i = 0; i < 4; i++) await s.ok('', 'POST', `${ana}/pedidos/${id}/comprovante`, PNG);
  await s.recusa(409, /5 comprovantes/, '', 'POST', `${ana}/pedidos/${id}/comprovante`, PNG);

  await s.recusa(400, /Escreva o motivo/, ...responder(id, { acao: 'recusar' }));
  let b = await s.ok(...responder(id, { acao: 'recusar', motivo: 'Os jogos já foram feitos' }));
  assert.deepEqual([de(b, 'Ana').cotas, de(b, 'Ana').pedidos[0].situacao, b.historico[0].texto], [1, 'recusado', 'Não aprovou o pedido de mais 3 cotas de Ana P.'], 'o motivo fica entre quem organiza e a pessoa');
  assert.equal((await s.avisos(conta.cookie))[0]!.texto, 'O seu pedido de mais 3 cotas não foi aprovado: Os jogos já foram feitos');
  await s.recusa(409, /já foi respondido/, '', 'POST', `${ana}/pedidos/${id}/comprovante`, PNG);
  await s.recusa(409, /já foi respondido/, '', 'DELETE', `${ana}/pedidos/${id}`);
  p = await s.ok('', 'GET', ana);
  assert.deepEqual([p.eu.pedidos[0].motivoRecusa, p.eu.podePedir], ['Os jogos já foram feitos', true]);

  // Aprovado sem comprovante: chegou pelo WhatsApp.
  p = await s.ok('', 'POST', `${ana}/pedidos?cotas=1`);
  const outro = p.eu.pedidos.find((d: any) => d.situacao === 'aberto').id;
  b = await s.ok(...responder(outro, { acao: 'aprovar' }));
  assert.equal(b.historico[0].texto, 'Aprovou o pedido de mais 1 cota de Ana P., R$ 10,00, sem comprovante no BORA. Agora são 2.');
  assert.equal((await s.avisos(conta.cookie))[0]!.texto, 'O seu pedido de mais 1 cota foi aprovado. Agora você tem 2.');
  // Aprovou por engano: o pedido volta a esperar resposta.
  b = await s.ok(...responder(outro, { acao: 'desfazer' }));
  assert.deepEqual([de(b, 'Ana').cotas, de(b, 'Ana').pedidos.at(-1).situacao, b.historico[0].texto], [1, 'aberto', 'Desfez a aprovação do pedido de mais 1 cota de Ana P.']);
  await s.recusa(409, /não está aprovado/, ...responder(outro, { acao: 'desfazer' }));
  await s.ok(...responder(outro, { acao: 'aprovar' }));
  await s.ok('', 'POST', `${ana}/pedidos?cotas=1`);
  await s.recusa(409, /Responda antes ao outro pedido/, ...responder(outro, { acao: 'desfazer' }));
});

test('bolão: depois do prazo ninguém pede, mas quem pediu antes ainda é aprovado, com a hora à vista', async () => {
  const { id, ana } = await bolao();
  const p = await s.ok('', 'POST', `${ana}/pedidos?cotas=1`, PNG);
  await s.db.q(`UPDATE boloes SET pagar_ate = now() - interval '1 hour' WHERE id = $1`, [id]);
  await s.ok(...responder(p.eu.pedidos[0].id, { acao: 'aprovar' }));
  assert.equal((await s.ok('', 'GET', ana)).eu.podePedir, false);
  await s.recusa(409, /prazo de pagamento/, '', 'POST', `${ana}/pedidos?cotas=1`);
  await s.db.q(`UPDATE boloes SET sorteio_em = now() - interval '1 minute' WHERE id = $1`, [id]);
  // Com o resultado na rua, toda resposta diz no histórico que veio depois.
  const ultima = async (corpo: object) => (await s.ok(...responder(p.eu.pedidos[0].id, corpo))).historico[0].texto;
  assert.match(await ultima({ acao: 'desfazer' }), /^Desfez a aprovação .+, depois do horário do sorteio\.$/);
  assert.match(await ultima({ acao: 'aprovar' }), /, depois do horário do sorteio\. Agora são 2\.$/);
  await ultima({ acao: 'desfazer' });
  assert.match(await ultima({ acao: 'recusar', motivo: 'O dinheiro não chegou.' }), /^Não aprovou .+, depois do horário do sorteio\.$/);
});

test('bolão: o comprovante do pedido não aparece para a turma, e ninguém mexe no pedido dos outros', async () => {
  const { id, b, ana, beto, t } = await bolao();
  await s.ok(s.dono, 'POST', `/api/participacoes/${de(b, 'Beto').id}/pagamento`, { acao: 'confirmar' });
  const pedido = (await s.ok('', 'POST', `${ana}/pedidos?cotas=1`, PNG)).eu.pedidos[0];
  const foto = pedido.comprovantes[0].id;
  const publico = await s.ok('', 'GET', `/api/publico/bolao/${b.token}`);
  assert.deepEqual(publico.bilhetes, []);
  assert.deepEqual(Object.keys(publico.participacoes[0]).sort(), ['cotas', 'nome', 'pagamento', 'premio', 'premioPagoEm']);
  assert.equal((await s.chamar('', 'GET', `/api/publico/bolao/${b.token}/bilhete/${foto}`)).status, 404);
  assert.equal((await s.chamar('', 'GET', `${ana}/comprovante/${foto}`)).status, 200);
  assert.equal((await s.chamar('', 'GET', `${beto}/comprovante/${foto}`)).status, 404);
  assert.equal((await s.chamar(s.dono, 'GET', `/api/arquivos/${foto}`)).status, 200);

  await s.recusa(404, /Pedido/, '', 'DELETE', `${beto}/pedidos/${pedido.id}`);
  await s.recusa(404, /Pedido/, '', 'POST', `${beto}/pedidos/${pedido.id}/comprovante`, PNG);
  const membro = await s.comConta(t.id, t.p.Beto!, 'Beto');
  await s.recusa(403, /Só quem organiza/, ...responder(pedido.id, { acao: 'aprovar' }, 'boloes', membro.cookie));
  await s.recusa(404, /Pedido/, ...responder(pedido.id, { acao: 'aprovar' }, 'eventos'));
  const outra = await s.turmaCom('Zeca');
  const fora = await s.comConta(outra.id, outra.p.Zeca!, 'Zeca');
  await s.recusa(404, /Pedido/, ...responder(pedido.id, { acao: 'aprovar' }, 'boloes', fora.cookie));
  assert.equal(de(await s.ok(s.dono, 'GET', `/api/boloes/${id}`), 'Ana').cotas, 1);
});

/** Churrasco de R$ 90,00 pago por Ana e dividido por três, já com as contas fechadas. */
async function churrasco() {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz');
  const { id, c, e } = await s.evento(t.id, { modulo: 'churrasco', titulo: 'Churras' });
  for (const x of [c.Ana, c.Beto, c.Caio]) await s.vou(x.token);
  await s.ok('', 'POST', `${convidado(c.Ana.token)}/despesas`, { descricao: 'Carne', valor: 9000 });
  const g = await s.ok(s.dono, 'POST', `/api/eventos/${id}/contas`, { fechar: true });
  const pg = (nome: string) => g.pagamentos.find((p: any) => p.de.startsWith(nome)).id as string;
  return { t, id, e, c, pg, ana: convidado(c.Ana.token), beto: convidado(c.Beto.token), caio: convidado(c.Caio.token) };
}

test('churrasco: a cota a mais é a parte de um adulto, e o dinheiro vai para quem a pessoa já pagou', async () => {
  const { id, pg, ana, beto, caio } = await churrasco();
  assert.equal((await s.ok('', 'GET', beto)).maisCotas, null);
  await s.recusa(409, /depois que o seu pagamento for confirmado/, '', 'POST', `${beto}/pedidos?cotas=1`);
  await s.recusa(409, /depois que o seu pagamento for confirmado/, '', 'POST', `${ana}/pedidos?cotas=1`);
  await s.ok('', 'POST', `${ana}/pix`, { pixTipo: 'email', pixChave: 'ana@exemplo.com', pixTitular: 'Ana Prado' });
  await s.ok(s.dono, 'POST', `/api/pagamentos/${pg('Beto')}`, { acao: 'confirmar' });

  let p = await s.ok('', 'GET', beto);
  assert.deepEqual([p.maisCotas.valorCota, p.maisCotas.para, p.maisCotas.pix.chave], [3000, 'Ana Prado', 'ana@exemplo.com']);
  p = await s.ok('', 'POST', `${beto}/pedidos?cotas=2`, PNG);
  assert.equal(p.maisCotas, null, 'um pedido de cada vez');
  assert.deepEqual([p.devo[0].valor, p.devo[0].situacao, p.devo[0].comprovantes.length], [3000, 'pago', 0]);
  assert.deepEqual(p.devo[0].pedidos.map((d: any) => [d.cotas, d.valor, d.situacao, d.comprovantes.length]), [[2, 6000, 'aberto', 1]]);
  const { id: pedido, comprovantes: [foto] } = p.devo[0].pedidos[0];
  assert.match((await s.avisos(s.dono))[0]!.texto, /^Beto R\. pediu mais 2 cotas, R\$ 60,00, e enviou o comprovante\. Falta você aprovar\.$/);

  await s.recusa(409, /cotas a mais/, '', 'POST', `${ana}/pagamentos/${pg('Beto')}`, { acao: 'desfazer' });
  let g = await s.ok(...responder(pedido, { acao: 'aprovar' }, 'eventos'));
  const pagamento = () => g.pagamentos.find((x: any) => x.id === pg('Beto'));
  assert.deepEqual([pagamento().valor, pagamento().situacao, pagamento().pedidos[0].situacao], [9000, 'pago', 'aprovado']);
  assert.equal(g.historico[0].texto, 'Aprovou o pedido de mais 2 cotas de Beto R., R$ 60,00.');
  assert.deepEqual([g.contas.total, g.contas.porAdulto], [9000, 3000], 'a parte dos outros não muda');

  const recebe = (await s.ok('', 'GET', ana)).recebo.find((x: any) => x.id === pg('Beto'));
  assert.deepEqual([recebe.valor, recebe.pedidos.map((d: any) => d.cotas)], [9000, [2]]);
  assert.equal((await s.chamar('', 'GET', `${ana}/anexos/${foto.id}`)).status, 200, 'quem recebe o dinheiro abre o comprovante');
  assert.equal((await s.chamar('', 'GET', `${caio}/anexos/${foto.id}`)).status, 404);
  await s.recusa(409, /cotas a mais/, s.dono, 'POST', `/api/pagamentos/${pg('Beto')}`, { acao: 'desfazer' });

  g = await s.ok(...responder(pedido, { acao: 'desfazer' }, 'eventos'));
  assert.deepEqual([pagamento().valor, pagamento().pedidos[0].situacao], [3000, 'aberto']);
  g = await s.ok(...responder(pedido, { acao: 'recusar', motivo: 'A carne acabou' }, 'eventos'));
  await s.ok(s.dono, 'POST', `/api/pagamentos/${pg('Beto')}`, { acao: 'desfazer' });
  p = await s.ok('', 'GET', beto);
  assert.deepEqual([p.devo[0].situacao, p.devo[0].comprovantes, p.devo[0].pedidos[0].motivoRecusa], ['pendente', [], 'A carne acabou']);

  // O acerto costuma ser depois do evento. Cancelado, não.
  await s.ok(s.dono, 'POST', `/api/pagamentos/${pg('Beto')}`, { acao: 'confirmar' });
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/situacao`, { status: 'encerrado' });
  p = await s.ok('', 'POST', `${beto}/pedidos?cotas=1`);
  await s.ok('', 'DELETE', `${beto}/pedidos/${p.devo[0].pedidos.find((d: any) => d.situacao === 'aberto').id}`);
  await s.db.q(`UPDATE eventos SET status = 'cancelado' WHERE id = $1`, [id]);
  assert.equal((await s.ok('', 'GET', beto)).maisCotas, null);
  await s.recusa(409, /cancelado/, '', 'POST', `${beto}/pedidos?cotas=1`);
});

test('churrasco: quem paga a duas pessoas só pede depois das duas, e manda para quem recebeu mais', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz', 'Duda Melo');
  const { id, c } = await s.evento(t.id, { modulo: 'almoco' });
  for (const x of [c.Ana, c.Beto, c.Caio]) await s.vou(x.token);
  // Caio deve R$ 50,00: R$ 40,00 para Ana e R$ 10,00 para Beto.
  await s.ok('', 'POST', `${convidado(c.Ana.token)}/despesas`, { descricao: 'Carne', valor: 9000 });
  await s.ok('', 'POST', `${convidado(c.Beto.token)}/despesas`, { descricao: 'Bebida', valor: 6000 });
  const g = await s.ok(s.dono, 'POST', `/api/eventos/${id}/contas`, { fechar: true });
  assert.deepEqual(g.pagamentos.map((p: any) => [p.de, p.para, p.valor]).sort(), [['Caio Luz', 'Ana Prado', 4000], ['Caio Luz', 'Beto Reis', 1000]]);
  const [maior, menor] = [...g.pagamentos].sort((a: any, b: any) => b.valor - a.valor);
  const caio = convidado(c.Caio.token);
  await s.ok(s.dono, 'POST', `/api/pagamentos/${maior.id}`, { acao: 'confirmar' });
  assert.equal((await s.ok('', 'GET', caio)).maisCotas, null);
  await s.ok(s.dono, 'POST', `/api/pagamentos/${menor.id}`, { acao: 'confirmar' });
  assert.deepEqual([(await s.ok('', 'GET', caio)).maisCotas.para, (await s.ok('', 'GET', caio)).maisCotas.valorCota], ['Ana Prado', 5000]);
  const p = await s.ok('', 'POST', `${caio}/pedidos?cotas=1`);
  assert.equal(p.devo.find((d: any) => d.para === 'Ana Prado').pedidos.length, 1);
  // Quem não paga nada não tem o que pedir.
  await s.recusa(409, /depois que o seu pagamento for confirmado/, '', 'POST', `${convidado(c.Duda.token)}/pedidos?cotas=1`);
});

test('vaquinha: contribuir com mais é um valor livre, e a turma não vê quanto', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz');
  const { id, c } = await s.evento(t.id, { modulo: 'vaquinha', titulo: 'Surpresa', homenageadoId: t.p.Caio, pixTipo: 'email', pixChave: 'vaquinha@exemplo.com', pixTitular: 'Ana' });
  const beto = convidado(c.Beto.token);
  await s.ok('', 'POST', `${beto}/contribuicao`, { valor: 2000 });
  await s.recusa(409, /depois que o seu pagamento for confirmado/, '', 'POST', `${beto}/pedidos?valor=500`);
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/contribuicoes`, { convidadoId: c.Beto.id, valor: 2000 });
  let p = await s.ok('', 'GET', beto);
  assert.deepEqual([p.maisCotas.valorCota, p.maisCotas.pix.chave], [null, 'vaquinha@exemplo.com']);
  for (const q of ['?cotas=1', '?valor=0', '?valor=10000001', '?valor=1e3', '']) assert.equal((await s.chamar('', 'POST', `${beto}/pedidos${q}`)).status, 400, q);
  p = await s.ok('', 'POST', `${beto}/pedidos?valor=3050`, PNG);
  assert.deepEqual([p.arrecadado, p.devo[0].pedidos[0].cotas, p.devo[0].pedidos[0].valor], [2000, null, 3050]);
  const pedido = p.devo[0].pedidos[0].id;
  assert.match((await s.avisos(s.dono))[0]!.texto, /^Beto R\. quer contribuir com mais R\$ 30,50 e enviou o comprovante\. Falta você aprovar\.$/);
  const g = await s.ok(...responder(pedido, { acao: 'aprovar' }, 'eventos'));
  assert.deepEqual([g.arrecadado, g.pagamentos[0].valor], [5050, 5050]);
  const outra = await s.ok('', 'GET', convidado(c.Ana.token));
  assert.deepEqual(outra.historico.slice(0, 2).map((h: any) => h.texto), ['Aprovou a contribuição a mais de Beto R.', 'Quer contribuir com mais e enviou o comprovante.']);
  assert.ok(!/30,50|3050/.test(JSON.stringify(outra)));
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/situacao`, { status: 'encerrado' });
  await s.recusa(409, /encerrado/, '', 'POST', `${beto}/pedidos?valor=500`);
});

test('churrasco não aceita valor livre, e uma cota absurda é recusada com explicação', async () => {
  const { id, pg, beto } = await churrasco();
  await s.ok(s.dono, 'POST', `/api/pagamentos/${pg('Beto')}`, { acao: 'confirmar' });
  assert.equal((await s.chamar('', 'POST', `${beto}/pedidos?valor=500`)).status, 400);
  await s.db.q('UPDATE despesas SET valor = 9000000 WHERE evento_id = $1', [id]);
  await s.recusa(400, /passa do limite/, '', 'POST', `${beto}/pedidos?cotas=4`);
});

test('listas: quem organiza vê que há pedido esperando, e quem só participa não', async () => {
  const { t, id, ana } = await bolao();
  const membro = await s.comConta(t.id, t.p.Beto!, 'Beto');
  const meu = async (cookie: string, lista: 'boloes' | 'eventos', qual: string) => (await s.ok(cookie, 'GET', '/api/inicio'))[lista].find((x: any) => x.id === qual);
  assert.equal((await meu(s.dono, 'boloes', id)).pedidos, 0);
  await s.ok('', 'POST', `${ana}/pedidos?cotas=1`);
  assert.equal((await meu(s.dono, 'boloes', id)).pedidos, 1);
  assert.equal((await meu(membro.cookie, 'boloes', id)).pedidos, null);

  const c = await churrasco();
  const deBeto = await s.comConta(c.t.id, c.t.p.Beto!, 'Beto');
  await s.ok(s.dono, 'POST', `/api/pagamentos/${c.pg('Beto')}`, { acao: 'confirmar' });
  await s.ok('', 'POST', `${c.beto}/pedidos?cotas=1`);
  assert.equal((await meu(s.dono, 'eventos', c.id)).pedidos, 1);
  assert.equal((await meu(deBeto.cookie, 'eventos', c.id)).pedidos, 0);

  // Os meus dados levam os meus pedidos, e só eles.
  const dados = await s.ok(deBeto.cookie, 'GET', '/api/eu/dados');
  assert.deepEqual(dados.cotasAMais.map((d: any) => [d.titulo, d.cotas, d.valorEmCentavos, d.situacao]), [['Churras', 1, 3000, 'aberto']]);
  assert.deepEqual((await s.ok(membro.cookie, 'GET', '/api/eu/dados')).cotasAMais, []);
});

test('o que falta pagar: as cotas pedidas aparecem para quem pediu, até o comprovante chegar', async () => {
  const { t, id, ana } = await bolao();
  const conta = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const extra = async (cookie: string, lista: 'boloes' | 'eventos', qual: string) => (await s.ok(cookie, 'GET', '/api/inicio'))[lista].find((x: any) => x.id === qual).extra;
  assert.equal(await extra(conta.cookie, 'boloes', id), 0);
  const p = await s.ok('', 'POST', `${ana}/pedidos?cotas=2`);
  assert.equal(await extra(conta.cookie, 'boloes', id), 2000);
  assert.equal(await extra(s.dono, 'boloes', id), 0, 'só quem pediu tem o que pagar');
  await s.ok('', 'POST', `${ana}/pedidos/${p.eu.pedidos[0].id}/comprovante`, PNG);
  assert.equal(await extra(conta.cookie, 'boloes', id), 0);

  const c = await churrasco();
  const beto = await s.comConta(c.t.id, c.t.p.Beto!, 'Beto');
  await s.ok(s.dono, 'POST', `/api/pagamentos/${c.pg('Beto')}`, { acao: 'confirmar' });
  assert.equal(await extra(beto.cookie, 'eventos', c.id), 0);
  const v = await s.ok('', 'POST', `${c.beto}/pedidos?cotas=1`);
  assert.equal(await extra(beto.cookie, 'eventos', c.id), 3000);
  await s.ok('', 'POST', `${c.beto}/pedidos/${v.devo[0].pedidos[0].id}/comprovante`, PNG);
  assert.equal(await extra(beto.cookie, 'eventos', c.id), 0);
});
