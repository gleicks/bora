import assert from 'node:assert/strict';
import test from 'node:test';
import { semear } from '../scripts/dados-demo.ts';
import { gravar } from '../scripts/gravar-demo.ts';

/** Leituras que a demonstração sem servidor não tem: arquivos usam uma imagem só, e o Google fica desligado. */
const FORA = ['/api/saude', '/api/arquivos/:id', '/api/anexos/:id'];

test('a demonstração do site grava todas as telas, e nenhuma leitura nova fica de fora', async () => {
  const resultado = { concurso: 10, data: '2026-01-02', dezenas: [1], faixas: [], proximo: null } as any;
  const demo = await semear({ buscar: async (_l, n) => ({ ...resultado, concurso: n ?? 10 }) });
  const respostas = await gravar(demo);
  const urls = Object.keys(respostas);
  for (const rota of demo.app.rotas.filter((r) => r.startsWith('GET ')).map((r) => r.slice(4))) {
    if (FORA.includes(rota) || /\/(bilhete|comprovante|anexos)\/:/.test(rota)) continue;
    const forma = new RegExp(`^${rota.replace(/:\w+/g, '[^/]+')}$`);
    assert.ok(urls.some((u) => forma.test(u)), `${rota}: inclua em scripts/gravar-demo.ts`);
  }
  for (const link of Object.values(demo.links)) {
    const [, tipo, token] = link.split('/');
    assert.ok(urls.some((u) => u.startsWith('/api/publico/') && u.endsWith(`/${token}`)), tipo);
  }
  // Os pares do amigo secreto não podem ir para um arquivo público.
  assert.doesNotMatch(JSON.stringify(respostas), /senha_hash|totp|cifrad|segredo_/i);
  await demo.app.close();
  await demo.db.fechar();
});
