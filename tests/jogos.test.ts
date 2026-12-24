import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { cenario, convidado, daqui, PNG, type Cenario } from './apoio.ts';

let s: Cenario;
before(async () => { s = await cenario(); });
after(() => s.fechar());

async function grupo(turma: { id: string; p: Record<string, string> }, corpo: object = {}) {
  const { id } = await s.ok(s.dono, 'POST', `/api/turmas/${turma.id}/campanhas`, { nome: 'Pelada', jogo: 'futebol', mestreId: turma.p.Dono, inicio: daqui(48), frequencia: 'semanal', jogadorIds: Object.values(turma.p), ...corpo });
  const k = await s.ok(s.dono, 'GET', `/api/campanhas/${id}`);
  return { id: id as string, j: s.primeiros(k.jogadores), data: k.sessoes[0].id as string };
}
const mesa = (t: string) => `/api/publico/jogador/${t}`;
const responder = (token: string, data: string, resposta: string) => s.ok('', 'POST', `${mesa(token)}/sessoes/${data}/presenca`, { resposta });

test('vagas: a fila segue a ordem das respostas e anda quando alguém desiste', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz');
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const { id, j, data } = await grupo(t, { minimo: 2, maximo: 2 });
  await s.recusa(400, /menor que o mínimo/, s.dono, 'PUT', `/api/campanhas/${id}`, { nome: 'Pelada', jogo: 'futebol', mestreId: t.p.Dono, inicio: daqui(48), frequencia: 'semanal', minimo: 5, maximo: 4 });
  await responder(j.Beto.token, data, 'vou');
  await responder(j.Caio.token, data, 'vou');
  let p = await responder(j.Ana.token, data, 'vou');
  assert.deepEqual([p.sessoes[0].jogadoresVao, p.sessoes[0].naFila, p.sessoes[0].espera, p.sessoes[0].fila, p.sessoes[0].vao], [2, 1, 1, ['Ana P.'], ['Beto R.', 'Caio L.']]);
  p = await responder(j.Dono.token, data, 'vou');
  assert.equal(p.sessoes[0].espera, 2);
  await responder(j.Beto.token, data, 'vou');
  assert.equal((await s.ok('', 'GET', mesa(j.Beto.token))).sessoes[0].espera, null, 'confirmar de novo não perde a vaga');
  const noInicio = async (cookie: string) => (await s.ok(cookie, 'GET', '/api/inicio')).eventos.find((e: any) => e.id === data);
  assert.equal((await noInicio(ana.cookie)).espera, 1);
  assert.equal((await noInicio(s.dono)).espera, 2);

  await responder(j.Beto.token, data, 'nao');
  assert.equal((await noInicio(ana.cookie)).espera, null);
  const [aviso] = await s.avisos(ana.cookie);
  assert.deepEqual([/saiu da fila/.test(aviso!.texto), aviso!.para], [true, `/m/${j.Ana.token}`]);
  p = await responder(j.Beto.token, data, 'vou');
  assert.equal(p.sessoes[0].espera, 2, 'quem saiu e voltou vai para o fim');
  // Mais vagas chamam a fila inteira.
  await s.ok(s.dono, 'PUT', `/api/campanhas/${id}`, { nome: 'Pelada', jogo: 'futebol', mestreId: t.p.Dono, inicio: (await s.ok(s.dono, 'GET', `/api/campanhas/${id}`)).inicio, frequencia: 'semanal', minimo: 2, maximo: 0 });
  assert.match((await s.avisos(s.dono))[0]!.texto, /saiu da fila/);
  assert.equal((await s.ok('', 'GET', mesa(j.Beto.token))).sessoes[0].naFila, 0);
});

test('no RPG o mestre não ocupa vaga', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const { j, data } = await grupo(t, { jogo: 'rpg', maximo: 1 });
  for (const nome of ['Dono', 'Ana']) await responder(j[nome].token, data, 'vou');
  const p = await responder(j.Beto.token, data, 'vou');
  assert.deepEqual([p.sessoes[0].jogadoresVao, p.sessoes[0].fila], [1, ['Beto R.']]);
  await s.recusa(409, /não tem times/, s.dono, 'POST', `/api/eventos/${data}/times`, { quantos: 2 });
});

test('times: só quem tem vaga entra, posições se espalham, e o placar soma na classificação', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz', 'Duda Paz');
  const { id, j, data } = await grupo(t, { maximo: 4 });
  for (const nome of ['Ana', 'Beto']) await s.ok(s.dono, 'PUT', `/api/jogadores/${j[nome].id}`, { personagem: nome === 'Ana' ? 'Goleiro' : ' goleiro ' });
  await s.recusa(409, /só 0 confirmaram/, s.dono, 'POST', `/api/eventos/${data}/times`, { quantos: 2 });
  for (const nome of ['Ana', 'Beto', 'Caio', 'Duda', 'Dono']) await responder(j[nome].token, data, 'vou');
  await s.recusa(409, /Sorteie os times/, s.dono, 'PUT', `/api/eventos/${data}/placar`, { pontos: [1, 0] });
  let e: any;
  for (let i = 0; i < 6; i++) {
    e = await s.ok(s.dono, 'POST', `/api/eventos/${data}/times`, { quantos: 2 });
    assert.deepEqual(e.times.map((x: any) => x.nomes.length), [2, 2]);
    assert.equal(e.times.filter((x: any) => x.nomes.some((y: string) => /Ana|Beto/.test(y))).length, 2, 'cada goleiro em um time');
    assert.ok(!JSON.stringify(e.times).includes('Dono'), 'quem está na fila não joga');
  }
  await responder(j.Ana.token, data, 'nao');
  e = await s.ok(s.dono, 'GET', `/api/eventos/${data}`);
  assert.ok(!JSON.stringify(e.times).includes('Ana'));
  assert.deepEqual(e.semTime, ['Dono Silva'], 'quem saiu da fila aparece sem time');
  e = await s.ok(s.dono, 'POST', `/api/eventos/${data}/times`, { quantos: 2 });
  await s.recusa(400, /todos os times/, s.dono, 'PUT', `/api/eventos/${data}/placar`, { pontos: [1] });
  e = await s.ok(s.dono, 'PUT', `/api/eventos/${data}/placar`, { pontos: [3, 1] });
  await s.recusa(409, /Apague o placar/, s.dono, 'POST', `/api/eventos/${data}/times`, { quantos: 3 });
  await responder(j.Beto.token, data, 'nao');
  assert.equal((await s.ok(s.dono, 'GET', `/api/eventos/${data}`)).times.flatMap((x: any) => x.nomes).length, 4, 'com placar, o time não muda mais');
  const k = await s.ok(s.dono, 'GET', `/api/campanhas/${id}`);
  assert.deepEqual(k.ranking.map((r: any) => [r.vitorias, r.derrotas]), [[1, 0], [1, 0], [0, 1], [0, 1]]);
  assert.deepEqual(k.ranking.slice(0, 2).map((r: any) => r.nome).sort(), [...e.times[0].nomes].sort());
  const doJogador = await s.ok('', 'GET', mesa(j.Caio.token));
  assert.equal(doJogador.ranking.length, 4);
  assert.ok(!JSON.stringify(doJogador).includes('Luz"') || doJogador.eu.nome === 'Caio Luz');
  await s.ok(s.dono, 'PUT', `/api/eventos/${data}/placar`, { pontos: [] });
  await s.ok(s.dono, 'POST', `/api/eventos/${data}/times`, { quantos: 0 });
  assert.deepEqual((await s.ok(s.dono, 'GET', `/api/campanhas/${id}`)).ranking, []);
});

test('gastos da partida: divide só quem jogou, e a dívida aparece na página do jogador', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz');
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const { id, j, data } = await grupo(t, { maximo: 2 });
  for (const nome of ['Dono', 'Ana', 'Beto']) await responder(j[nome].token, data, 'vou');
  const e = await s.ok(s.dono, 'GET', `/api/eventos/${data}`);
  const c = s.primeiros(e.convidados);
  await s.ok(s.dono, 'POST', `/api/eventos/${data}/despesas`, { convidadoId: c.Dono.id, descricao: 'Quadra', valor: 10000 });
  await s.recusa(409, /gastos ou pagamentos/, s.dono, 'DELETE', `/api/jogadores/${j.Dono.id}`).catch(() => s.recusa(409, /organizador/, s.dono, 'DELETE', `/api/jogadores/${j.Dono.id}`));
  const fechado = await s.ok(s.dono, 'POST', `/api/eventos/${data}/contas`, { fechar: true });
  assert.deepEqual(fechado.pagamentos.map((p: any) => [p.de, p.valor]), [['Ana Prado', 5000]], 'quem ficou na fila não paga');
  await s.recusa(409, /gastos ou pagamentos/, s.dono, 'DELETE', `/api/jogadores/${j.Ana.id}`);
  const minhas = (await s.ok('', 'GET', mesa(j.Ana.token))).sessoes[0].minhas;
  assert.deepEqual([minhas.devo, minhas.conferir], [5000, 0]);
  const deAna = (await s.ok(ana.cookie, 'GET', '/api/inicio')).eventos.find((x: any) => x.id === data);
  assert.deepEqual([deAna.devo, deAna.meuToken, deAna.tokenNaData], [5000, j.Ana.token, minhas.token], 'a lista leva direto à data que falta pagar');
  const aviso = (await s.avisos(ana.cookie))[0]!;
  assert.deepEqual([/Você paga R\$ 50,00 a Dono S\./.test(aviso.texto), aviso.para], [true, `/v/${minhas.token}`], aviso.texto);
  const eu = await s.ok('', 'GET', convidado(minhas.token));
  await s.ok('', 'POST', `${convidado(minhas.token)}/pagamentos/${eu.devo[0].id}/comprovante`, PNG);
  assert.equal((await s.ok('', 'GET', mesa(j.Dono.token))).sessoes[0].minhas.conferir, 1);

  // A partida passou, e a conta em aberto continua no início de quem deve e de quem confere.
  await s.db.q(`UPDATE eventos SET em = now() - interval '3 days' WHERE id = $1`, [data]);
  assert.ok((await s.ok(s.dono, 'GET', '/api/inicio')).eventos.some((x: any) => x.id === data && x.emAnalise === 1));
  await s.ok(s.dono, 'POST', `/api/pagamentos/${eu.devo[0].id}`, { acao: 'confirmar' });
  assert.ok(!(await s.ok(s.dono, 'GET', '/api/inicio')).eventos.some((x: any) => x.id === data));
  assert.ok(id);
});
