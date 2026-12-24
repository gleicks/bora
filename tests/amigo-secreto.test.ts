import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { decifrar } from '../server/cofre.ts';
import { chaveSorteio } from '../server/sorteio.ts';
import { cenario, convidado, daqui, type Cenario } from './apoio.ts';

let s: Cenario;
let chave: Buffer;
before(async () => { s = await cenario(); chave = await chaveSorteio(s.db); });
after(() => s.fechar());

/** Quem tirou quem, pelo cadastro na turma. Só o teste abre isto. */
async function pares(eventoId: string): Promise<Map<string, string>> {
  const l = await s.db.q('SELECT id, pessoa_id, tirou FROM convidados WHERE evento_id = $1 AND tirou IS NOT NULL', [eventoId]);
  const pessoa = new Map(l.map((c) => [c.id, c.pessoa_id]));
  return new Map(l.map((c) => [c.pessoa_id, pessoa.get(decifrar(chave, c.id, c.tirou))!]));
}
async function sorteado(turma: string, corpo: object = {}) {
  const { id, c } = await s.evento(turma, { modulo: 'amigo', ...corpo });
  for (const x of Object.values(c)) await s.vou(x.token);
  return { id, c, e: await s.ok(s.dono, 'POST', `/api/eventos/${id}/sorteio`) };
}

test('grupo que não se tira vale para todos os pares e sai de uma vez', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz', 'Duda Paz', 'Enzo Sá');
  const { id, c } = await s.evento(t.id, { modulo: 'amigo' });
  for (const x of Object.values(c)) await s.vou(x.token);
  const familia = [c.Ana.id, c.Beto.id, c.Caio.id];
  let e = await s.ok(s.dono, 'POST', `/api/eventos/${id}/restricoes`, { grupo: familia });
  assert.deepEqual([e.gruposSorteio.map((g: any) => g.nomes), e.restricoesSorteio], [[['Ana Prado', 'Beto Reis', 'Caio Luz']], []]);
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/restricoes`, { deId: c.Ana.id, paraId: c.Beto.id });
  const daFamilia = new Set([t.p.Ana, t.p.Beto, t.p.Caio]);
  for (let i = 0; i < 8; i++) {
    await s.ok(s.dono, 'POST', `/api/eventos/${id}/sorteio`);
    for (const [de, para] of await pares(id)) assert.ok(!(daFamilia.has(de) && daFamilia.has(para)), 'alguém da família tirou outra pessoa da família');
  }
  await s.ok(s.dono, 'DELETE', `/api/eventos/${id}/sorteio`);
  e = await s.ok(s.dono, 'DELETE', `/api/restricoes/${e.gruposSorteio[0].id}`);
  assert.deepEqual([e.gruposSorteio, e.restricoesSorteio.length], [[], 1], 'o grupo some inteiro, e a restrição avulsa fica');
  await s.recusa(404, /Convidado/, s.dono, 'POST', `/api/eventos/${id}/restricoes`, { grupo: [c.Ana.id, '00000000-0000-4000-8000-000000000000'] });
  await s.recusa(400, /campos/, s.dono, 'POST', `/api/eventos/${id}/restricoes`, { grupo: [c.Ana.id] });
});

test('repetir não sorteia a mesma pessoa do ano passado, e nada disso aparece para quem organiza', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz', 'Duda Paz', 'Enzo Sá');
  const { id } = await sorteado(t.id);
  const antes = await pares(id);
  const { id: novo } = await s.ok(s.dono, 'POST', `/api/eventos/${id}/repetir`, { titulo: 'Este ano', em: daqui(200) });
  const { convidados } = await s.ok(s.dono, 'GET', `/api/eventos/${novo}`);
  for (const x of convidados) await s.vou(x.token);
  for (let i = 0; i < 8; i++) {
    const e = await s.ok(s.dono, 'POST', `/api/eventos/${novo}/sorteio`);
    for (const [de, para] of await pares(novo)) assert.notEqual(antes.get(de), para, 'repetiu o par');
    assert.match(e.historico[0].texto, /Ninguém tirou a mesma pessoa do último/);
  }
});

test('com pouca gente, ou quando travaria o sorteio, o par antigo pode repetir', async () => {
  const pouca = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz');
  const { id } = await sorteado(pouca.id);
  const { id: novo } = await s.ok(s.dono, 'POST', `/api/eventos/${id}/repetir`, { titulo: 'Este ano', em: daqui(200) });
  for (const x of (await s.ok(s.dono, 'GET', `/api/eventos/${novo}`)).convidados) await s.vou(x.token);
  const e = await s.ok(s.dono, 'POST', `/api/eventos/${novo}/sorteio`);
  assert.doesNotMatch(e.historico[0].texto, /mesma pessoa/, 'com quatro pessoas, evitar o par entregaria o resultado');

  // Cada um só pode tirar uma pessoa, que é a mesma do ano passado.
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz', 'Duda Paz');
  const um = await sorteado(t.id);
  const antigos = await pares(um.id);
  const { id: outro } = await s.ok(s.dono, 'POST', `/api/eventos/${um.id}/repetir`, { titulo: 'Travado', em: daqui(200) });
  const { convidados } = await s.ok(s.dono, 'GET', `/api/eventos/${outro}`);
  for (const x of convidados) await s.vou(x.token);
  for (const a of convidados) for (const b of convidados) if (a !== b && antigos.get(a.pessoaId) !== b.pessoaId) await s.ok(s.dono, 'POST', `/api/eventos/${outro}/restricoes`, { deId: a.id, paraId: b.id });
  await s.ok(s.dono, 'POST', `/api/eventos/${outro}/sorteio`);
  assert.deepEqual([...await pares(outro)].sort(), [...antigos].sort());
});

test('recados sem nome: cada um conversa com quem tirou, e ninguém mais lê', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz');
  const contas: Record<string, string> = {};
  for (const nome of ['Ana', 'Beto', 'Caio']) contas[nome] = (await s.comConta(t.id, t.p[nome]!, nome)).cookie;
  const { id, c } = await sorteado(t.id);
  const par = await pares(id);
  const nomeDe = (pessoaId: string) => Object.keys(t.p).find((k) => t.p[k] === pessoaId)!;
  const cookie = (nome: string) => (nome === 'Dono' ? s.dono : contas[nome]!);
  const alvo = nomeDe(par.get(t.p.Ana!)!);
  const url = (nome: string) => `${convidado(c[nome].token)}/recados`;

  await s.recusa(403, /Entre com a sua conta/, '', 'POST', url('Ana'), { para: 'tirei', texto: 'oi' });
  await s.recusa(403, /Entre com a sua conta/, s.dono, 'POST', url('Ana'), {});
  const enviado = await s.ok(contas.Ana!, 'POST', url('Ana'), { para: 'tirei', texto: 'Qual o seu tamanho?' });
  assert.deepEqual([enviado.nome.split(' ')[0], enviado.tirei.map((r: any) => [r.meu, r.texto])], [alvo, [[true, 'Qual o seu tamanho?']]]);

  assert.equal((await s.ok(cookie(alvo), 'GET', convidado(c[alvo].token))).recadosNovos, 1);
  assert.equal((await s.ok('', 'GET', convidado(c[alvo].token))).recadosNovos, 0, 'só a própria conta sabe que há recado');
  const doAlvo = (await s.avisos(cookie(alvo)))[0]!;
  assert.match(doAlvo.texto, /sem dizer o nome/);
  assert.ok(!JSON.stringify(doAlvo).includes('Ana'));

  const lido = await s.ok(cookie(alvo), 'POST', url(alvo), { para: 'meTirou', texto: 'Uso M' });
  assert.deepEqual(lido.meTirou.map((r: any) => [r.meu, r.texto]), [[false, 'Qual o seu tamanho?'], [true, 'Uso M']]);
  assert.ok(!JSON.stringify(lido.meTirou).includes('Ana'), 'a conversa não conta quem escreveu');
  assert.equal((await s.ok(cookie(alvo), 'GET', convidado(c[alvo].token))).recadosNovos, 0);
  assert.equal((await s.ok(contas.Ana!, 'GET', convidado(c.Ana.token))).recadosNovos, 1);
  assert.deepEqual((await s.ok(contas.Ana!, 'POST', url('Ana'), {})).tirei.map((r: any) => r.texto), ['Qual o seu tamanho?', 'Uso M']);
  const outros = ['Ana', 'Beto', 'Caio', 'Dono'].filter((x) => x !== 'Ana' && x !== alvo);
  for (const o of outros) assert.ok(!JSON.stringify(await s.ok(cookie(o), 'POST', url(o), {})).includes('tamanho'), `${o} leu a conversa dos outros`);
  assert.ok(!JSON.stringify(await s.ok(s.dono, 'GET', `/api/eventos/${id}`)).includes('tamanho'), 'quem organiza não lê');
  assert.ok(!JSON.stringify(await s.db.q('SELECT texto FROM recados_amigo')).includes('tamanho'), 'fica cifrado no banco');

  await s.ok(s.dono, 'POST', `/api/eventos/${id}/sorteio`);
  assert.deepEqual(await s.db.q('SELECT 1 FROM recados_amigo WHERE evento_id = $1', [id]), [], 'o par mudou, então a conversa some');
});

test('recados sem conta pedem o PIN criado ao ver o par, e o PIN errado conta', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz');
  const { c } = await sorteado(t.id);
  const url = convidado(c.Ana.token);
  await s.recusa(403, /Crie um PIN/, '', 'POST', `${url}/recados`, { para: 'tirei', texto: 'oi' });
  await s.ok('', 'POST', `${url}/revelar`, { pin: '4821', criar: true });
  await s.recusa(403, /PIN incorreto/, '', 'POST', `${url}/recados`, { pin: '1111', para: 'tirei', texto: 'oi' });
  assert.equal((await s.db.q('SELECT pin_erros FROM convidados WHERE id = $1', [c.Ana.id]))[0]!.pin_erros, 1);
  assert.equal((await s.ok('', 'POST', `${url}/recados`, { pin: '4821', para: 'tirei', texto: 'oi' })).tirei.length, 1);
});
