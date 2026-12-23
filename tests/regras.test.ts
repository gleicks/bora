import assert from 'node:assert/strict';
import test from 'node:test';
import { LOTERIAS, contarAcertos, gerarJogo, precoJogo, premioEstimado, ratear, validarJogo } from '../shared/loterias.ts';
import { crc16, normalizarChave, pixCopiaECola } from '../shared/pix.ts';
import { interpretar } from '../server/caixa.ts';
import { nomePublico } from '../server/boloes.ts';

const { megasena, lotofacil, diadesorte, duplasena, supersete, lotomania, maismilionaria } = LOTERIAS;

test('preços batem com as tabelas publicadas', () => {
  assert.equal(precoJogo(megasena, 6), 600);
  assert.equal(precoJogo(megasena, 9), 50_400);
  assert.equal(precoJogo(megasena, 15), 3_003_000);
  assert.equal(precoJogo(megasena, 20), 23_256_000);
  assert.equal(precoJogo(diadesorte, 10), 30_000);
  assert.equal(precoJogo(diadesorte, 15), 1_608_750);
  assert.equal(precoJogo(lotofacil, 16), 5_600);
  assert.equal(precoJogo(lotomania, 50), 300);
  assert.equal(precoJogo(maismilionaria, 6, '1 2'), 600);
  assert.equal(precoJogo(maismilionaria, 6, '1 2 3'), 1_800);
});

test('jogos inválidos são recusados com explicação', () => {
  assert.throws(() => validarJogo(megasena, { dezenas: [1, 2, 3] }), /de 6 a 20 números/);
  assert.throws(() => validarJogo(megasena, { dezenas: [1, 2, 3, 4, 5, 61] }), /61 não existe/);
  assert.throws(() => validarJogo(megasena, { dezenas: [1, 2, 3, 4, 5, 5] }), /repetidos/);
  assert.throws(() => validarJogo(diadesorte, { dezenas: [1, 2, 3, 4, 5, 6, 7] }), /mês da sorte/);
  assert.deepEqual(validarJogo(megasena, { dezenas: [60, 5, 4, 3, 2, 1] }).dezenas, [1, 2, 3, 4, 5, 60]);
  assert.deepEqual(validarJogo(supersete, { dezenas: [9, 0, 0, 1, 9, 3, 2] }).dezenas, [9, 0, 0, 1, 9, 3, 2]);
});

test('Super Sete confere por coluna', () => {
  assert.equal(contarAcertos(supersete, [1, 2, 3, 4, 5, 6, 7], [7, 2, 1, 4, 5, 0, 6]), 3);
});

test('prêmio soma todas as apostas contidas no jogo', () => {
  const rateio = [6, 5, 4].map((acertos, i) => ({ sorteio: 1 as const, acertos, valor: [1_000_000, 10_000, 100][i]! }));
  const resultado = { dezenas: [1, 2, 3, 4, 5, 6], dezenas2: null, extra: null, rateio };
  // 7 dezenas com 6 acertos: 1 sena e 6 quinas.
  assert.equal(premioEstimado(megasena, [{ dezenas: [1, 2, 3, 4, 5, 6, 7], extra: null }], resultado), 1_060_000);
  // 8 dezenas com 5 acertos: 3 quinas e 15 quadras.
  assert.equal(premioEstimado(megasena, [{ dezenas: [1, 2, 3, 4, 5, 10, 11, 12], extra: null }], resultado), 31_500);
  assert.equal(premioEstimado(megasena, [{ dezenas: [10, 11, 12, 13, 14, 15], extra: null }], resultado), 0);
  assert.equal(premioEstimado(megasena, [], { ...resultado, rateio: [] }), null);
});

test('Lotomania paga quem não acerta nenhum', () => {
  const sorteio = Array.from({ length: 20 }, (_, i) => i);
  const jogo = { dezenas: Array.from({ length: 50 }, (_, i) => i + 40), extra: null };
  assert.equal(premioEstimado(lotomania, [jogo], { dezenas: sorteio, dezenas2: null, extra: null, rateio: [{ sorteio: 1, acertos: 0, valor: 777 }] }), 777);
});

test('rateio não cria nem some com centavos', () => {
  const { porCota, sobra } = ratear(100_00, 3);
  assert.deepEqual([porCota, sobra], [33_33, 1]);
  assert.equal(porCota * 3 + sobra, 100_00);
});

test('jogo aleatório é sempre válido', () => {
  for (let i = 0; i < 300; i++) {
    const n = 6 + (i % 5);
    assert.equal(validarJogo(megasena, { dezenas: gerarJogo(megasena, n, (m) => Math.floor(Math.random() * m)) }).dezenas.length, n);
  }
});

test('Pix copia e cola tem a estrutura do BR Code e CRC correto', () => {
  // Exemplo do manual do Banco Central, sem valor definido.
  assert.equal(crc16('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304'), '1D3D');
  const codigo = pixCopiaECola({ chave: '123e4567-e12b-12d1-a456-426655440000', titular: 'Fulano de Tal', cidade: 'Brasília', centavos: 5000 });
  assert.match(codigo, /^00020126580014br\.gov\.bcb\.pix0136123e4567-e12b-12d1-a456-426655440000520400005303986540550\.005802BR5913FULANO DE TAL6008BRASILIA62070503\*\*\*6304[0-9A-F]{4}$/);
});

test('chaves Pix são normalizadas', () => {
  assert.equal(normalizarChave('celular', '(43) 99999-0000'), '+5543999990000');
  assert.equal(normalizarChave('celular', '+55 43 99999-0000'), '+5543999990000');
  assert.equal(normalizarChave('cpf', '529.982.247-25'), '52998224725');
  assert.throws(() => normalizarChave('cpf', '529.982.247-26'));
  assert.throws(() => normalizarChave('cpf', '111.111.111-11'));
});

test('resposta da Caixa é interpretada, inclusive na Dupla Sena', () => {
  const mega = interpretar(megasena, {
    numero: 2620, listaDezenas: ['04', '06', '13', '21', '26', '28'], numeroConcursoProximo: 2621, dataProximoConcurso: '16/08/2023',
    listaRateioPremio: [{ descricaoFaixa: '6 acertos', faixa: 1, valorPremio: 29058128.28 }, { descricaoFaixa: '5 acertos', faixa: 2, valorPremio: 23042.04 }],
  });
  assert.deepEqual(mega.dezenas, [4, 6, 13, 21, 26, 28]);
  assert.deepEqual(mega.rateio[0], { sorteio: 1, acertos: 6, valor: 2905812828 });
  assert.deepEqual(mega.proximo, { concurso: 2621, data: '2023-08-16' });
  const dupla = interpretar(duplasena, {
    numero: 1, listaDezenas: ['01', '02', '03', '04', '05', '06'], listaDezenasSegundoSorteio: ['07', '08', '09', '10', '11', '12'],
    listaRateioPremio: [{ descricaoFaixa: '6 acertos', faixa: 1, valorPremio: 10 }, { descricaoFaixa: '6 acertos', faixa: 5, valorPremio: 20 }],
  });
  assert.equal(dupla.rateio[1]!.sorteio, 2);
  assert.throws(() => interpretar(megasena, { numero: 1 }));
});

test('nome público esconde o sobrenome', () => {
  assert.equal(nomePublico('Ana Paula Souza'), 'Ana S.');
  assert.equal(nomePublico('Zé'), 'Zé');
});
