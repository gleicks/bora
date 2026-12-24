import assert from 'node:assert/strict';
import test from 'node:test';
import { calcularChurrasco, PADRAO_CHURRASCO } from '../shared/churrasco.ts';
import { dividir, transferencias } from '../shared/contas.ts';
import { EVENTOS, lerModulos } from '../shared/modulos.ts';
import { descreverRegra, proximasDatas, proximoAniversario } from '../shared/sessoes.ts';
import { sortear } from '../shared/sorteio.ts';
import { classificar, pontosDe, sortearTimes } from '../shared/times.ts';

const g = (id: string, pagou: number, adultos = 1, criancas = 0, divide = true) => ({ id, pagou, adultos, criancas, divide });
const acaso = (n: number) => Math.floor(Math.random() * n);

test('rateio: criança paga inteiro, metade ou nada, e a sobra aparece', () => {
  const grupos = [g('a', 10000), g('b', 0, 1, 1), g('c', 0)];
  assert.deepEqual(dividir(grupos, 'nada').partes.map((p) => p.parte), [3333, 3333, 3333]);
  assert.deepEqual(dividir(grupos, 'inteira').partes.map((p) => p.parte), [2500, 5000, 2500]);
  const meia = dividir(grupos, 'meia');
  assert.deepEqual(meia.partes.map((p) => p.parte), [2857, 4285, 2857]);
  assert.equal(meia.sobra, 1);
  for (const r of ['inteira', 'meia', 'nada'] as const) assert.equal(dividir(grupos, r).partes.reduce((t, p) => t + p.saldo, 0), 0, 'os saldos fecham em zero');
  const fora = dividir([g('a', 3000), g('b', 0), g('avó', 0, 1, 0, false)], 'nada');
  assert.deepEqual(fora.partes.map((p) => p.saldo), [1500, -1500, 0]);
  assert.deepEqual(dividir([g('a', 100, 0)], 'nada').partes[0]!.saldo, 0, 'sem ninguém para dividir, nada quebra');
});

test('transferências: usa o menor número, inclusive quando há grupos que se acertam sozinhos', () => {
  const t = transferencias([{ id: 'a', saldo: 5 }, { id: 'b', saldo: 4 }, { id: 'c', saldo: -3 }, { id: 'd', saldo: -2 }, { id: 'e', saldo: -4 }]);
  assert.equal(t.length, 3, 'b recebe só de e; a recebe de c e d');
  assert.deepEqual(t.find((x) => x.para === 'b'), { de: 'e', para: 'b', valor: 4 });
  for (const n of [2, 7, 16, 40]) {
    const s = Array.from({ length: n }, (_, i) => ({ id: String(i), saldo: acaso(2000) - 1000 }));
    s[0]!.saldo -= s.reduce((x, y) => x + y.saldo, 0);
    const ts = transferencias(s);
    assert.ok(ts.length <= n - 1 && ts.every((x) => x.valor > 0));
    for (const p of s) assert.equal(p.saldo + ts.reduce((x, y) => x + (y.de === p.id ? y.valor : 0) - (y.para === p.id ? y.valor : 0), 0), 0, `${n}: ${p.id}`);
  }
  assert.deepEqual(transferencias([{ id: 'a', saldo: 0 }]), []);
});

test('calculadora separa crianças, quem não come carne e quem não bebe', () => {
  const c = Object.fromEntries(calcularChurrasco({ adultos: 10, criancas: 4, semCarne: 2, semAlcool: 3 }, PADRAO_CHURRASCO).map((x) => [x.nome, x.quantidade]));
  assert.deepEqual(c, { Carne: '4 kg', 'Legumes e queijo para grelhar': '0,6 kg', Cerveja: '24 latas de 350 ml', Refrigerante: '7 L', Água: '14 L', Gelo: '21 kg', Carvão: '4,6 kg' });
  assert.deepEqual(calcularChurrasco({ adultos: 0, criancas: 0, semCarne: 0, semAlcool: 0 }, PADRAO_CHURRASCO), []);
});

test('sorteio: ninguém tira a si mesmo, todos dão e recebem, e as restrições valem', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const vistos = new Set<string>();
  for (let i = 0; i < 300; i++) {
    const r = sortear(ids, [{ de: 'a', para: 'b' }], acaso);
    assert.ok('pares' in r);
    assert.equal(new Set(r.pares.values()).size, 5);
    for (const [x, y] of r.pares) assert.notEqual(x, y);
    assert.notEqual(r.pares.get('a'), 'b');
    vistos.add(r.pares.get('a')!);
  }
  assert.deepEqual([...vistos].sort(), ['c', 'd', 'e']);
});

test('sorteio impossível diz quem está no impasse', () => {
  const r = sortear(['a', 'b', 'c', 'd'], [{ de: 'a', para: 'b' }, { de: 'a', para: 'c' }, { de: 'b', para: 'a' }, { de: 'b', para: 'c' }], acaso);
  assert.deepEqual(r, { impossivel: ['a', 'b'] }, 'a e b só podem tirar d');
  // Uma única saída entre 30 pessoas: embaralhar não acharia, mas a prova acha.
  const ids = Array.from({ length: 30 }, (_, i) => String(i));
  const so = ids.flatMap((de, i) => ids.filter((_, j) => j !== (i + 1) % 30 && j !== i).map((para) => ({ de, para })));
  const unico = sortear(ids, so, acaso);
  assert.ok('pares' in unico && unico.pares.get('29') === '0');
});

test('sorteio com muitas restrições não entrega o par: quem eu tirei não tirou a mim', () => {
  // Dois times de 10, e cada um só tira gente do outro. Embaralhar quase nunca serve, e vale a combinação de reserva.
  const ids = Array.from({ length: 20 }, (_, i) => String(i));
  const time = (i: number) => i < 10;
  const proibidos = ids.flatMap((de, i) => ids.filter((_, j) => i !== j && time(i) === time(j)).map((para) => ({ de, para })));
  let duplas = 0;
  for (let t = 0; t < 40; t++) {
    const r = sortear(ids, proibidos, acaso);
    assert.ok('pares' in r);
    for (const [a, b] of r.pares) if (r.pares.get(b) === a) duplas++;
  }
  assert.ok(duplas / 2 / 40 < 3, `${duplas / 2 / 40} duplas por sorteio, e o acaso puro dá 1`);
});

test('sorteio com muita gente não para o servidor, que atende todos no mesmo processo', () => {
  const ids = Array.from({ length: 500 }, (_, i) => `pessoa-${i}`);
  // Ninguém tira o próprio par, como em uma festa de casais.
  const casais = ids.map((de, i) => ({ de, para: ids[i ^ 1]! }));
  const comeco = performance.now();
  const r = sortear(ids, casais, acaso);
  const levou = performance.now() - comeco;
  assert.ok('pares' in r && new Set(r.pares.values()).size === 500 && casais.every((c) => r.pares.get(c.de) !== c.para));
  assert.ok(levou < 1000, `levou ${Math.round(levou)} ms`);
});

test('sessões mensais seguem "primeiro sábado", e o quinto vira o último', () => {
  const dias = (ini: string, f: 'semanal' | 'quinzenal' | 'mensal', depois: string, n = 3) => proximasDatas(new Date(ini), f, new Date(depois), n).map((d) => new Date(+d - 3 * 3600_000).toISOString().slice(0, 16));
  assert.deepEqual(dias('2027-01-02T20:00:00-03:00', 'mensal', '2027-01-01T00:00:00Z'), ['2027-01-02T20:00', '2027-02-06T20:00', '2027-03-06T20:00']);
  assert.deepEqual(dias('2027-01-30T22:00:00-03:00', 'mensal', '2027-01-31T12:00:00Z'), ['2027-02-27T22:00', '2027-03-27T22:00', '2027-04-24T22:00']);
  assert.deepEqual(dias('2027-01-02T20:00:00-03:00', 'semanal', '2027-01-09T20:00:00-03:00', 1), ['2027-01-16T20:00'], 'a data exata não se repete');
  assert.deepEqual(dias('2027-01-02T20:00:00-03:00', 'quinzenal', '2027-01-03T00:00:00Z', 2), ['2027-01-16T20:00', '2027-01-30T20:00']);
  assert.equal(descreverRegra(new Date('2027-01-02T20:00:00-03:00'), 'mensal'), 'Todo primeiro sábado do mês');
  assert.equal(descreverRegra(new Date('2027-01-29T22:00:00-03:00'), 'mensal'), 'Toda última sexta-feira do mês');
});

test('aniversário: hoje conta, vira o ano e 29/02 tem data todo ano', () => {
  const em = new Date('2026-12-24T01:00:00Z'); // 23/12 às 22h em Brasília
  assert.deepEqual(proximoAniversario(23, 12, em), { data: '2026-12-23', faltam: 0 });
  assert.deepEqual(proximoAniversario(22, 1, em), { data: '2027-01-22', faltam: 30 });
  assert.equal(proximoAniversario(29, 2, em).data, '2027-02-28');
});

test('módulos: no público, Bolões só liga se for pedido; nome errado é recusado', () => {
  assert.ok(lerModulos('', false).includes('boloes'));
  assert.ok(!lerModulos(undefined, true).includes('boloes'));
  assert.deepEqual(lerModulos('games, Churrasco', true), ['churrasco', 'games']);
  assert.deepEqual(lerModulos('rpg', true), ['games'], 'o nome antigo continua valendo');
  assert.throws(() => lerModulos('bingo', false), /bingo/);
  const luz = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  for (const e of Object.values(EVENTOS)) assert.ok(1.05 / (luz(e.cor) + 0.05) >= 4.5, `${e.nome} sem contraste`);
});

test('times: tamanhos parecidos, ninguém fora, e quem joga na mesma posição se espalha', () => {
  const pessoas = Array.from({ length: 11 }, (_, i) => ({ id: `p${i}`, posicao: i < 2 ? 'Goleiro' : i < 5 ? 'zagueiro' : '' }));
  for (let i = 0; i < 200; i++) {
    const times = sortearTimes(pessoas, 3, acaso);
    assert.deepEqual(times.map((t) => t.length).sort(), [3, 4, 4]);
    assert.deepEqual(times.flat().sort(), pessoas.map((p) => p.id).sort());
    assert.equal(times.filter((t) => t.includes('p0') || t.includes('p1')).length, 2);
    assert.equal(times.filter((t) => ['p2', 'p3', 'p4'].some((z) => t.includes(z))).length, 3);
  }
});

test('classificação: empate divide, placar incompleto não conta, e vence quem fez mais pontos', () => {
  const time = (ids: string[], pontos: number | null) => ({ ids, pontos });
  const t = classificar([[time(['a'], 2), time(['b'], 1)], [time(['a'], 1), time(['b'], 1)], [time(['a'], 5), time(['b'], null)], [time(['a'], 1), time(['b'], 3), time(['c'], 3)]]);
  assert.deepEqual(t.get('a'), { jogos: 3, vitorias: 1, empates: 1, derrotas: 1 });
  assert.deepEqual(t.get('b'), { jogos: 3, vitorias: 0, empates: 2, derrotas: 1 });
  assert.deepEqual([pontosDe(t.get('a')!), pontosDe(t.get('b')!), pontosDe(t.get('c')!)], [4, 2, 1]);
});
