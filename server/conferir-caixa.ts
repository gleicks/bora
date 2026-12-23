import { buscarResultado } from './caixa.ts';
import { LISTA_LOTERIAS } from '../shared/loterias.ts';

/** Confere se as fontes de resultado ainda respondem no formato que o sistema entende. */
for (const l of LISTA_LOTERIAS) {
  const r = await buscarResultado(l);
  console.log(l.nome.padEnd(13), r ? JSON.stringify({ fonte: r.fonte, concurso: r.concurso, dezenas: r.dezenas, dezenas2: r.dezenas2, extra: r.extra, faixas: r.rateio.map((f) => [f.sorteio, f.acertos, f.valor]), proximo: r.proximo }) : 'SEM RESPOSTA');
}
