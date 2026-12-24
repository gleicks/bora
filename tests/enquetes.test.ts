import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { cenario, daqui, type Cenario } from './apoio.ts';

let s: Cenario;
before(async () => { s = await cenario(); });
after(() => s.fechar());

test('enquete: a turma vota pelo link, cada um muda só o próprio voto, e a data escolhida avisa todos', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const { token } = await s.ok(ana.cookie, 'POST', `/api/turmas/${t.id}/enquetes`, { titulo: 'Churrasco de janeiro', datas: [daqui(72), daqui(48)] });
  const url = `/api/publico/enquete/${token}`;
  assert.deepEqual((await s.avisos(s.dono)).map((a) => [a.titulo, a.para])[0], ['Churrasco de janeiro', `/q/${token}`]);
  assert.equal((await s.avisos(ana.cookie)).some((a) => a.titulo === 'Churrasco de janeiro'), false, 'quem criou não é avisado');

  let e = await s.ok('', 'GET', url);
  assert.deepEqual([e.membro, e.gestao, e.votantes, e.datas.length], [null, null, [], 2]);
  assert.ok(e.datas[0].em < e.datas[1].em, 'as datas vêm em ordem');
  const [d1, d2] = e.datas.map((d: any) => d.id);
  const semNome = await s.chamar('', 'POST', `${url}/votos`, { votos: [{ data: d1, voto: 'sim' }] });
  assert.deepEqual([semNome.status, /nome/.test(semNome.corpo.erro)], [400, true]);
  const lia = await s.ok('', 'POST', `${url}/votos`, { nome: 'Lia Costa', votos: [{ data: d1, voto: 'sim' }, { data: d2, voto: 'nao' }] });
  assert.equal(lia.enquete.votantes[0].nome, 'Lia C.');
  assert.ok(!JSON.stringify(lia.enquete).includes(lia.codigo), 'o código só volta para quem votou');
  await s.ok('', 'POST', `${url}/votos`, { codigo: lia.codigo, votos: [{ data: d2, voto: 'talvez' }] });
  await s.ok('', 'POST', `${url}/votos`, { nome: 'Lia Costa', codigo: 'a'.repeat(24), votos: [{ data: d1, voto: 'nao' }] });
  e = await s.ok('', 'GET', url);
  assert.deepEqual(e.votantes.map((v: any) => v.votos[d1]), ['sim', 'nao'], 'um código errado não altera o voto de ninguém');
  assert.equal(e.votantes[0].votos[d2], 'talvez');

  const meu = await s.ok(ana.cookie, 'POST', `${url}/votos`, { votos: [{ data: d1, voto: 'sim' }] });
  assert.deepEqual([meu.codigo, meu.enquete.votantes[2].eu, meu.enquete.votantes[2].nome], [null, true, 'Ana P.']);
  await s.ok(ana.cookie, 'POST', `${url}/votos`, { votos: [{ data: d1, voto: 'nao' }] });
  e = await s.ok(ana.cookie, 'GET', url);
  assert.equal(e.votantes.length, 3, 'a mesma conta não vota duas vezes');

  const { enquetes } = await s.ok(s.dono, 'GET', `/api/turmas/${t.id}`);
  assert.deepEqual([enquetes[0].votos, enquetes[0].votei, enquetes[0].encerrada], [3, false, false]);
  const { id } = e.gestao;
  await s.recusa(404, /Data/, ana.cookie, 'POST', `/api/enquetes/${id}/situacao`, { aberta: false, dataId: id });
  e = await s.ok(ana.cookie, 'POST', `/api/enquetes/${id}/situacao`, { aberta: false, dataId: d2 });
  assert.equal(e.escolhida, e.datas[1].em);
  assert.match((await s.avisos(s.dono))[0]!.texto, /data escolhida/);
  await s.recusa(409, /encerrada/, '', 'POST', `${url}/votos`, { nome: 'Tarde', votos: [{ data: d1, voto: 'sim' }] });
  e = await s.ok(ana.cookie, 'POST', `/api/enquetes/${id}/situacao`, { aberta: true });
  assert.deepEqual([e.encerradaEm, e.escolhida], [null, null]);
  await s.ok(ana.cookie, 'DELETE', `/api/enquetes/${id}`);
  await s.recusa(404, /Enquete não encontrada/, '', 'GET', url);
});

test('enquete: datas repetidas ou passadas são recusadas, e quem votou não some da turma', async () => {
  const t = await s.turmaCom('Ana Prado');
  const criar = (datas: string[]) => ['POST', `/api/turmas/${t.id}/enquetes`, { titulo: 'X', datas }] as const;
  const mesma = new Date(Date.now() + 48 * 3600_000);
  await s.recusa(400, /diferentes/, s.dono, ...criar([mesma.toISOString(), mesma.toISOString().replace('Z', '+00:00')]));
  await s.recusa(400, /já passou/, s.dono, ...criar([daqui(-2), daqui(2)]));
  const { token } = await s.ok(s.dono, ...criar([daqui(24), daqui(48)]));
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const { datas } = await s.ok('', 'GET', `/api/publico/enquete/${token}`);
  await s.ok(ana.cookie, 'POST', `/api/publico/enquete/${token}/votos`, { votos: [{ data: datas[0].id, voto: 'sim' }] });
  await s.recusa(409, /registros/, s.dono, 'DELETE', `/api/pessoas/${t.p.Ana}`);
});
