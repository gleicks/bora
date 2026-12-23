import { buscarNaCaixa } from './caixa.ts';
import { LISTA_LOTERIAS } from '../shared/loterias.ts';

/** Confere se o portal da Caixa ainda responde no formato que o sistema entende. */
for (const l of LISTA_LOTERIAS) {
  const r = await buscarNaCaixa(l);
  console.log(l.nome.padEnd(13), r ? JSON.stringify({ concurso: r.concurso, dezenas: r.dezenas, dezenas2: r.dezenas2, extra: r.extra, faixas: r.rateio.map((f) => [f.sorteio, f.acertos, f.valor]), proximo: r.proximo }) : 'SEM RESPOSTA');
}
