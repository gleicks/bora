import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { calcularChurrasco, custoPrevisto, PADRAO_CHURRASCO } from '../shared/churrasco.ts';
import { semNinguem } from '../shared/modulos.ts';
import { cenario, convidado, daqui, type Cenario } from './apoio.ts';

let s: Cenario;
before(async () => { s = await cenario(); });
after(() => s.fechar());

test('custo previsto: soma o que tem preço, diz o que faltou e divide como as contas', () => {
  const publico = { adultos: 2, criancas: 2, semCarne: 0, semAlcool: 0 };
  // 2 adultos e 2 crianças: 1,2 kg de carne. Com criança pagando meia, são três partes de adulto.
  const compras = calcularChurrasco(publico, PADRAO_CHURRASCO, { carne: 5000, carvao: 1000 });
  assert.deepEqual(compras.filter((c) => c.valor !== null).map((c) => [c.id, c.valor]), [['carne', 6000], ['carvao', 1200]]);
  assert.deepEqual(custoPrevisto(compras, publico, 'meia'), { total: 7200, porAdulto: 2400, faltam: compras.length - 2 });
  assert.equal(custoPrevisto(compras, publico, 'nada')!.porAdulto, 3600);
  assert.equal(custoPrevisto(calcularChurrasco(publico, PADRAO_CHURRASCO), publico, 'meia'), null, 'sem preço nenhum, não inventa um total');
  assert.equal(custoPrevisto([], { adultos: 0, criancas: 0, semCarne: 0, semAlcool: 0 }, 'meia'), null);
});

test('cardápio: avisa a parte que ninguém assumiu, mas não em uma lista vazia', () => {
  assert.deepEqual(semNinguem([]), []);
  assert.deepEqual(semNinguem([{ categoria: 'prato', responsavel: 'Ana' }, { categoria: 'sobremesa', responsavel: null }]), ['acompanhamento', 'sobremesa', 'bebida']);
});

test('lista de compras vira itens, e repetir atualiza a quantidade sem tirar quem assumiu', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const { id, c } = await s.evento(t.id, { modulo: 'churrasco', precos: { carne: 5000, gelo: 0 } });
  const compras = `/api/eventos/${id}/compras`;
  await s.recusa(409, /está vazia/, s.dono, 'POST', compras);
  await s.vou(c.Ana.token);
  let e = await s.ok(s.dono, 'POST', compras);
  assert.deepEqual([e.dados.precos, e.custo.total], [{ carne: 5000 }, 2000]);
  const carne = e.itens.find((i: any) => i.nome === 'Carne');
  assert.deepEqual([carne.quantidade, carne.compra], ['0,4 kg', true]);
  await s.ok('', 'POST', `${convidado(c.Ana.token)}/itens/${carne.id}`, { assumir: true });
  await s.ok(s.dono, 'POST', `/api/eventos/${id}/itens`, { itens: [{ nome: 'Gelo', quantidade: '1 saco' }] });
  await s.vou(c.Beto.token);
  const antes = e.itens.length;
  e = await s.ok(s.dono, 'POST', compras);
  assert.equal(e.itens.length, antes + 1, 'só o item escrito à mão entrou a mais');
  assert.deepEqual(e.itens.filter((i: any) => i.nome === 'Carne').map((i: any) => [i.quantidade, i.responsavel]), [['0,8 kg', 'Ana Prado']]);
  assert.deepEqual(e.itens.filter((i: any) => i.nome === 'Gelo').map((i: any) => i.quantidade).sort(), ['1 saco', '3 kg'], 'o que alguém escreveu não muda sozinho');
  const almoco = await s.evento(t.id, { modulo: 'almoco' });
  await s.recusa(409, /Só o churrasco/, s.dono, 'POST', `/api/eventos/${almoco.id}/compras`);
});

test('o prato diz o que contém, e a informação sai junto com quem cozinharia', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const { id, c } = await s.evento(t.id, { modulo: 'almoco' });
  let e = await s.ok(s.dono, 'POST', `/api/eventos/${id}/itens`, { itens: [{ nome: 'Lasanha', categoria: 'prato' }, { nome: 'Salada', categoria: 'acompanhamento', contem: [] }] });
  const [lasanha, salada] = e.itens;
  assert.deepEqual([lasanha.contem, salada.contem], [null, []], 'não informado é diferente de "não tem nada disso"');
  const ana = await s.ok('', 'POST', `${convidado(c.Ana.token)}/itens/${lasanha.id}`, { assumir: true, contem: ['gluten', 'leite'] });
  assert.deepEqual(ana.itens[0].contem, ['gluten', 'leite']);
  await s.recusa(400, /campos/, '', 'POST', `${convidado(c.Ana.token)}/itens/${lasanha.id}`, { assumir: true, contem: ['veneno'] });
  await s.recusa(409, /Outra pessoa/, '', 'POST', `${convidado(c.Beto.token)}/itens/${lasanha.id}`, { assumir: true, contem: [] });
  await s.ok('', 'POST', `${convidado(c.Ana.token)}/presenca`, { resposta: 'nao' });
  e = await s.ok(s.dono, 'GET', `/api/eventos/${id}`);
  assert.deepEqual([e.itens[0].responsavel, e.itens[0].contem], [null, null]);
  e = await s.ok(s.dono, 'PUT', `/api/itens/${lasanha.id}`, { contem: ['ovo'] });
  e = await s.ok(s.dono, 'PUT', `/api/itens/${lasanha.id}`, { responsavelId: c.Beto.id });
  assert.deepEqual([e.itens[0].responsavel, e.itens[0].contem], ['Beto Reis', null], 'outra pessoa, outra receita');
  await s.recusa(400, /campos/, s.dono, 'PUT', `/api/itens/${lasanha.id}`, {});
  const churras = await s.evento(t.id, { modulo: 'churrasco' });
  const item = (await s.ok(s.dono, 'POST', `/api/eventos/${churras.id}/itens`, { itens: [{ nome: 'Pão' }] })).itens[0].id;
  await s.recusa(409, /Só o cardápio/, s.dono, 'PUT', `/api/itens/${item}`, { contem: ['gluten'] });
});

test('rodízio: quem nunca recebeu vem primeiro, depois quem recebeu há mais tempo', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis', 'Caio Luz');
  const receber = async (em: string, quem: string | null) => {
    const { id } = await s.evento(t.id, { modulo: 'almoco', em });
    return s.ok(s.dono, 'PUT', `/api/eventos/${id}/anfitriao`, { pessoaId: quem && t.p[quem] });
  };
  const um = await receber(daqui(24), 'Beto');
  assert.equal(um.anfitriao, 'Beto Reis');
  assert.match(um.historico[0].texto, /Beto R\. vai receber/);
  await receber(daqui(48), 'Ana');
  const tres = await receber(daqui(72), null);
  assert.deepEqual(tres.rodizio.map((r: any) => [r.nome.split(' ')[0], r.vezes]), [['Caio', 0], ['Dono', 0], ['Beto', 1], ['Ana', 1]]);
  await s.ok(s.dono, 'POST', `/api/eventos/${um.id}/situacao`, { status: 'cancelado', motivo: 'Choveu' });
  assert.deepEqual((await s.ok(s.dono, 'GET', `/api/eventos/${tres.id}`)).rodizio.map((r: any) => r.vezes), [0, 0, 0, 1], 'o cancelado não conta');
  const outra = await s.turmaCom('Zeca');
  await s.recusa(404, /Convidado/, s.dono, 'PUT', `/api/eventos/${tres.id}/anfitriao`, { pessoaId: outra.p.Zeca });
  const geral = await s.ok('', 'GET', `/api/publico/evento/${tres.token}`);
  assert.ok(!('rodizio' in geral));
});
