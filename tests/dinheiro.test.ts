import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { cenario, convidado, daqui, PNG, type Cenario } from './apoio.ts';

let s: Cenario;
before(async () => { s = await cenario(); });
after(() => s.fechar());

const pix = { pixTipo: 'email', pixChave: 'vaquinha@exemplo.com', pixTitular: 'Ana' };
async function vaquinha(corpo: object = {}) {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz');
  return { t, ...(await s.evento(t.id, { modulo: 'vaquinha', titulo: 'Surpresa', homenageadoId: t.p.Caio, ...pix, ...corpo })) };
}

test('vaquinha: quem organiza registra a contribuição que chegou pelo WhatsApp, já aprovada', async () => {
  const { id, c } = await vaquinha();
  const url = `/api/eventos/${id}/contribuicoes`;
  let e = await s.ok(s.dono, 'POST', url, { convidadoId: c.Ana.id, valor: 5000 });
  assert.deepEqual([e.arrecadado, e.pagamentos.map((p: any) => [p.de, p.situacao, p.valor])], [5000, [['Ana Prado', 'pago', 5000]]]);
  assert.equal(e.historico[0].texto, 'Confirmou o pagamento de Ana P., sem comprovante no BORA.', 'o valor fica entre a pessoa e quem organiza');
  await s.recusa(409, /já está confirmada/, s.dono, 'POST', url, { convidadoId: c.Ana.id, valor: 6000 });
  // Quem tinha só avisado o valor fica com o que chegou de verdade.
  await s.ok('', 'POST', `${convidado(c.Beto.token)}/contribuicao`, { valor: 1000 });
  e = await s.ok(s.dono, 'POST', url, { convidadoId: c.Beto.id, valor: 3000 });
  assert.equal(e.arrecadado, 8000);
  assert.equal(e.pagamentos.length, 2);
  const outro = await vaquinha();
  await s.recusa(404, /Convidado/, s.dono, 'POST', url, { convidadoId: outro.c.Ana.id, valor: 100 });
  const { id: festa, c: f } = await s.evento(outro.t.id, { modulo: 'churrasco' });
  await s.recusa(409, /não é uma vaquinha/, s.dono, 'POST', `/api/eventos/${festa}/contribuicoes`, { convidadoId: f.Ana.id, valor: 100 });
});

test('vaquinha: todos veem o que foi comprado, a nota e o que sobrou', async () => {
  const { id, c } = await vaquinha();
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/contribuicoes`, { convidadoId: c.Ana.id, valor: 20000 });
  let e = await s.ok(s.dono, 'POST', `/api/eventos/${id}/despesas`, { descricao: 'Fone de ouvido', valor: 15000 });
  assert.deepEqual([e.gasto, e.despesas[0].convidadoId], [15000, null]);
  e = await s.ok(s.dono, 'POST', `/api/despesas/${e.despesas[0].id}/nota`, PNG);
  const nota = e.despesas[0].notas[0].id;
  const ana = await s.ok('', 'GET', convidado(c.Ana.token));
  assert.deepEqual([ana.arrecadado, ana.gasto, ana.despesas[0].quem, ana.notas[ana.despesas[0].id].length], [20000, 15000, 'Vaquinha', 1]);
  assert.equal((await s.chamar('', 'GET', `${convidado(c.Beto.token)}/anexos/${nota}`)).status, 200, 'quem contribui abre a nota');
  const churras = await s.evento((await s.turmaCom('Zeca')).id, { modulo: 'churrasco' });
  await s.recusa(400, /Escolha quem pagou/, s.dono, 'POST', `/api/eventos/${churras.id}/despesas`, { descricao: 'Carne', valor: 100 });
});

test('foto da nota: até três, só de quem registrou o gasto, e quem divide a conta abre', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const { id, c, e } = await s.evento(t.id, { modulo: 'churrasco' });
  for (const x of [c.Ana, c.Beto]) await s.vou(x.token);
  const ana = await s.ok('', 'POST', `${convidado(c.Ana.token)}/despesas`, { descricao: 'Carne', valor: 10000 });
  const d = ana.despesas[0].id;
  await s.recusa(404, /Despesa/, '', 'POST', `${convidado(c.Beto.token)}/despesas/${d}/nota`, PNG);
  let p: any;
  for (let i = 0; i < 3; i++) p = await s.ok('', 'POST', `${convidado(c.Ana.token)}/despesas/${d}/nota`, PNG);
  await s.recusa(409, /até 3 fotos/, '', 'POST', `${convidado(c.Ana.token)}/despesas/${d}/nota`, PNG);
  const nota = p.notas[d][0].id;
  assert.equal((await s.chamar('', 'GET', `${convidado(c.Beto.token)}/anexos/${nota}`)).status, 200);
  const geral = await s.ok('', 'GET', `/api/publico/evento/${e.token}`);
  assert.equal(geral.despesas[0].temNota, true);
  assert.ok(!JSON.stringify(geral).includes(nota), 'o link geral só diz que a nota existe');
  await s.recusa(404, /Arquivo/, '', 'DELETE', `${convidado(c.Beto.token)}/anexos/${nota}`);
  p = await s.ok('', 'DELETE', `${convidado(c.Ana.token)}/anexos/${nota}`);
  assert.equal(p.notas[d].length, 2);
  await s.recusa(400, /./, '', 'POST', `${convidado(c.Ana.token)}/despesas/${d}/nota`, Buffer.from('isto não é uma foto'));

  // Comprovante de pagamento é prova: ninguém apaga, nem quem organiza.
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/contas`, { fechar: true });
  const pg = (await s.ok('', 'GET', convidado(c.Beto.token))).devo[0].id;
  const comprovante = (await s.ok('', 'POST', `${convidado(c.Beto.token)}/pagamentos/${pg}/comprovante`, PNG)).devo[0].comprovantes[0].id;
  await s.recusa(404, /Arquivo/, s.dono, 'DELETE', `/api/anexos/${comprovante}`);
  await s.recusa(404, /Arquivo/, '', 'DELETE', `${convidado(c.Beto.token)}/anexos/${comprovante}`);
});

test('cartão da vaquinha: cada um escreve o seu, e o link do aniversariante não fala de dinheiro', async () => {
  const { t, id, c } = await vaquinha();
  const caio = await s.comConta(t.id, t.p.Caio!, 'Caio');
  let ana = await s.ok('', 'PUT', `${convidado(c.Ana.token)}/cartao`, { texto: ' Parabéns, você merece! ' });
  assert.equal(ana.eu.cartao, 'Parabéns, você merece!');
  await s.ok('', 'PUT', `${convidado(c.Beto.token)}/cartao`, { texto: 'Felicidades' });
  assert.ok(!JSON.stringify(await s.ok('', 'GET', convidado(c.Beto.token))).includes('merece'), 'o recado de um não aparece na página do outro');
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/contribuicoes`, { convidadoId: c.Ana.id, valor: 4321 });
  const { cartao } = await s.ok(s.dono, 'POST', `/api/eventos/${id}/cartao`);
  assert.equal(cartao.mensagens.length, 2);
  const visto = await s.ok(caio.cookie, 'GET', `/api/publico/cartao/${cartao.token}`);
  assert.deepEqual(visto, { para: 'Caio Luz', turma: 'Amigos', mensagens: [{ nome: 'Ana P.', texto: 'Parabéns, você merece!' }, { nome: 'Beto R.', texto: 'Felicidades' }] });
  await s.recusa(404, /Convidado/, caio.cookie, 'GET', convidado(c.Ana.token));
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/cartao`);
  await s.recusa(404, /Cartão/, '', 'GET', `/api/publico/cartao/${cartao.token}`);
  ana = await s.ok('', 'PUT', `${convidado(c.Ana.token)}/cartao`, { texto: '' });
  assert.equal(ana.eu.cartao, '');
  const { c: f } = await s.evento(t.id, { modulo: 'churrasco' });
  await s.recusa(409, /Só a vaquinha/, '', 'PUT', `${convidado(f.Ana.token)}/cartao`, { texto: 'x' });
});

test('presente dividido: quem reservou primeiro escolhe, os outros entram, e o aniversariante não sabe', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz', 'Duda Paz');
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const { id, c } = await s.evento(t.id, { modulo: 'festa', homenageadoId: t.p.Caio });
  const { presentes: [bike, livro] } = await s.ok(s.dono, 'POST', `/api/eventos/${id}/presentes`, { nome: 'Bicicleta' }).then(() => s.ok(s.dono, 'POST', `/api/eventos/${id}/presentes`, { nome: 'Livro' }));
  const reservar = (nome: string, presente: any, corpo: object) => s.chamar('', 'POST', `${convidado(c[nome].token)}/presentes/${presente.id}`, corpo);
  assert.equal((await reservar('Ana', bike, { reservar: true, dividir: true })).status, 200);
  assert.equal((await reservar('Ana', livro, { reservar: true })).status, 200);
  assert.equal((await reservar('Beto', livro, { reservar: true, dividir: true })).status, 409, 'só divide quando quem reservou aceita');
  const beto = (await reservar('Beto', bike, { reservar: true })).corpo;
  assert.deepEqual(beto.reservas.minhas.map((p: any) => [p.nome, p.com]), [['Bicicleta', 'Ana P.']]);
  assert.match((await s.avisos(ana.cookie))[0]!.texto, /Beto R\. vai dividir com você: Bicicleta/);
  const duda = await s.ok('', 'GET', convidado(c.Duda.token));
  assert.deepEqual([duda.reservas.tomadas.length, duda.reservas.abertas.map((a: any) => a.com)], [2, ['Ana P., Beto R.']]);
  const caio = await s.ok('', 'GET', convidado(c.Caio.token));
  assert.deepEqual([caio.reservas, /Ana P\.|dividir/.test(JSON.stringify(caio.presentes))], [null, false]);
  assert.equal((await reservar('Caio', bike, { reservar: true })).status, 403);

  // O aniversariante tira da lista: quem reservou continua com o presente, e ninguém novo entra.
  await s.ok('', 'DELETE', `${convidado(c.Caio.token)}/presentes/${bike.id}`);
  assert.equal((await s.ok('', 'GET', convidado(c.Ana.token))).reservas.minhas.find((p: any) => p.nome === 'Bicicleta').retirado, true);
  assert.equal((await reservar('Ana', bike, { reservar: false })).status, 200);
  assert.equal((await reservar('Beto', bike, { reservar: false })).status, 200);
  assert.deepEqual(await s.db.q('SELECT 1 FROM presentes WHERE id = $1', [bike.id]), []);
});

test('bolão repetido leva pessoas, cotas e, se pedido, os jogos; e a conta do ano soma só o que é meu', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const { id } = await s.ok(s.dono, 'POST', `/api/turmas/${t.id}/boloes`, { titulo: 'Semana 1', loteria: 'megasena', concurso: 3100, sorteioEm: daqui(48), pagarAte: daqui(24), valorCota: 1500, incluirTodos: true });
  let b = await s.ok(s.dono, 'POST', `/api/boloes/${id}/jogos`, { jogos: [{ dezenas: [1, 2, 3, 4, 5, 6] }, { dezenas: [7, 8, 9, 10, 11, 12, 13] }] });
  const de = (x: any, nome: string) => x.participacoes.find((p: any) => p.nome.startsWith(nome));
  b = await s.ok(s.dono, 'PUT', `/api/participacoes/${de(b, 'Ana').id}`, { cotas: 3 });
  await s.ok(s.dono, 'POST', `/api/participacoes/${de(b, 'Ana').id}/pagamento`, { acao: 'confirmar' });
  const repetir = (corpo: object) => ['POST', `/api/boloes/${id}/repetir`, { titulo: 'Semana 2', concurso: 3101, sorteioEm: daqui(96), pagarAte: daqui(72), jogos: true, ...corpo }] as const;
  const novo = await s.ok(s.dono, 'GET', `/api/boloes/${(await s.ok(s.dono, ...repetir({}))).id}`);
  assert.deepEqual([novo.titulo, novo.concurso, novo.valorCota, novo.status, novo.jogos.map((j: any) => j.dezenas.length), novo.bilhetes], ['Semana 2', 3101, 1500, 'aberto', [6, 7], []]);
  assert.deepEqual(novo.participacoes.map((p: any) => [p.nome, p.cotas, p.pagamento]), [['Ana Prado', 3, 'pendente'], ['Beto Reis', 1, 'pendente'], ['Dono Silva', 1, 'pendente']]);
  assert.notEqual(de(novo, 'Ana').token, de(b, 'Ana').token);
  assert.match((await s.avisos(ana.cookie))[0]!.texto, /3 cotas: R\$ 45,00/);
  assert.equal((await s.ok(s.dono, 'GET', `/api/boloes/${(await s.ok(s.dono, ...repetir({ jogos: false }))).id}`)).jogos.length, 0);
  await s.recusa(400, /ainda não aconteceu/, s.dono, ...repetir({ sorteioEm: daqui(-5), pagarAte: daqui(-6) }));

  const { anos } = await s.ok(ana.cookie, 'GET', '/api/boloes/conta');
  assert.deepEqual(anos.map((a: any) => [a.boloes, a.pago, a.recebido, a.aReceber]), [[1, 4500, 0, 0]]);
  assert.deepEqual((await s.ok(s.dono, 'GET', '/api/boloes/conta')).anos, [], 'quem não pagou nada não tem conta');
});
