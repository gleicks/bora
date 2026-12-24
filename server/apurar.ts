import { LOTERIAS, premioEstimado, contarAcertos, type LoteriaId } from '../shared/loterias.ts';
import { avisar } from './avisos.ts';
import { registrar, type Resultado } from './boloes.ts';
import type { BuscarCaixa } from './caixa.ts';
import type { Banco, Consulta, Linha } from './db.ts';

const ORIGEM: Record<Resultado['fonte'], string> = { caixa: ', consultado na Caixa', aberta: ', consultado na API aberta Loterias Caixa', manual: ', digitado à mão' };
const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');

/** Grava o resultado de um bolão já travado e avisa os participantes. */
export async function gravarResultado(q: Consulta, b: Linha, resultado: Resultado, autor: string, menos: string | null = null) {
  await q(`UPDATE boloes SET status = 'apurado', resultado = $2 WHERE id = $1`, [b.id, JSON.stringify(resultado)]);
  const numeros = [resultado.dezenas, resultado.dezenas2].filter(Boolean).map((d) => d!.join(' ')).join(' e ');
  await registrar(q, b.id, autor, `${b.resultado ? 'Corrigiu' : 'Registrou'} o resultado: ${numeros}${ORIGEM[resultado.fonte]}.`);
  const l = LOTERIAS[b.loteria as LoteriaId];
  const jogos = await q('SELECT dezenas, extra FROM jogos WHERE bolao_id = $1', [b.id]) as unknown as { dezenas: number[]; extra: string | null }[];
  const melhor = Math.max(0, ...jogos.flatMap((j) => [resultado.dezenas, resultado.dezenas2].map((s) => (s ? contarAcertos(l, j.dezenas, s) : 0))));
  const premio = premioEstimado(l, jogos, resultado);
  const participantes = (await q(`SELECT pessoa_id FROM participacoes WHERE bolao_id = $1 AND pagamento = 'pago'`, [b.id])).map((p) => p.pessoa_id as string);
  await avisar(q, participantes, {
    bolao: b.id, chave: `resultado:${b.id}:${numeros}`, titulo: b.titulo,
    texto: premio ? `Saiu o resultado, e o bolão ganhou! Prêmio estimado: ${reais(premio)}.` : `Saiu o resultado: ${numeros}. O melhor jogo fez ${melhor} ${melhor === 1 ? 'acerto' : 'acertos'}.`,
  }, menos);
}

const diaDeBrasilia = (d: Date | string) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

/** Busca sozinho o resultado dos bolões fechados que já foram sorteados. O organizador só precisa conferir o prêmio. */
export async function apurarSozinho(db: Banco, buscar: BuscarCaixa) {
  const boloes = await db.q(`SELECT id, turma_id, loteria, concurso, sorteio_em, sorteio_em < now() - interval '1 day' AS esperou FROM boloes
    WHERE status = 'fechado' AND resultado IS NULL AND concurso IS NOT NULL AND sorteio_em < now() - interval '20 minutes' AND sorteio_em > now() - interval '30 days'`);
  for (const b of boloes) {
    const r = await buscar(LOTERIAS[b.loteria as LoteriaId], b.concurso);
    // Um número de concurso digitado errado traria o resultado de outro dia.
    if (!r || r.data !== diaDeBrasilia(b.sorteio_em)) continue;
    // Logo depois do sorteio, a Caixa publica os números sem os valores, e o prêmio estimado sairia errado.
    if (!r.rateio.some((x) => x.valor > 0) && !b.esperou) continue;
    try {
      await db.turma(b.turma_id, async (q) => {
        const [atual] = await q(`SELECT * FROM boloes WHERE id = $1 AND status = 'fechado' AND resultado IS NULL FOR UPDATE`, [b.id]);
        if (atual) await gravarResultado(q, atual, { dezenas: r.dezenas, dezenas2: r.dezenas2, extra: r.extra, rateio: r.rateio, fonte: r.fonte }, 'BORA');
      });
    } catch (e) {
      console.error(`Resultado do bolão ${b.id} não foi gravado:`, e);
    }
  }
}
