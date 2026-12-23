import { MESES, type Loteria, type LoteriaId, type Rateio, validarSorteio } from '../shared/loterias.ts';

export interface ResultadoCaixa {
  concurso: number;
  dezenas: number[];
  dezenas2: number[] | null;
  extra: string | null;
  rateio: Rateio[];
  proximo: { concurso: number; data: string } | null;
}

const ENDERECO = 'https://servicebus2.caixa.gov.br/portaldeloterias/api';
const CAMINHO: Record<LoteriaId, string> = {
  megasena: 'megasena', lotofacil: 'lotofacil', quina: 'quina', lotomania: 'lotomania', duplasena: 'duplasena',
  timemania: 'timemania', diadesorte: 'diadesorte', supersete: 'supersete', maismilionaria: 'maismilionaria',
};

/** Traduz a resposta do portal da Caixa. Lança erro se o formato vier diferente do esperado. */
export function interpretar(l: Loteria, r: any): ResultadoCaixa {
  const numeros = (v: unknown) => (Array.isArray(v) ? v.map(Number) : []);
  // No Super Sete a ordem das colunas importa; nas demais, validarSorteio ordena.
  const dezenas = validarSorteio(l, numeros(r.listaDezenas));
  const dezenas2 = l.sorteios === 2 ? validarSorteio(l, numeros(r.listaDezenasSegundoSorteio)) : null;
  let extra: string | null = null;
  if (l.extra === 'trevos') extra = numeros(r.trevosSorteados).join(' ') || null;
  else if (l.extra) {
    const bruto = String(r.nomeTimeCoracaoMesSorte ?? '').replace(/\0/g, '').trim();
    extra = (l.extra === 'mes' && /^\d+$/.test(bruto) ? MESES[Number(bruto) - 1] : bruto) || null;
  }
  const rateio: Rateio[] = [];
  for (const f of Array.isArray(r.listaRateioPremio) ? r.listaRateioPremio : []) {
    const descricao = String(f.descricaoFaixa ?? '');
    const acertos = /(\d+)\s*(?:acertos?|n[úu]meros?|colunas?)/i.exec(descricao);
    const doExtra = /m[êe]s|time/i.test(descricao);
    if (!acertos && !doExtra) continue;
    rateio.push({
      sorteio: l.sorteios === 2 && Number(f.faixa) > l.faixas.length ? 2 : 1,
      acertos: acertos ? Number(acertos[1]) : null,
      valor: Math.round(Number(f.valorPremio ?? 0) * 100),
    });
  }
  const data = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(r.dataProximoConcurso ?? ''));
  return {
    concurso: Number(r.numero),
    dezenas, dezenas2, extra, rateio,
    proximo: data && r.numeroConcursoProximo
      ? { concurso: Number(r.numeroConcursoProximo), data: `${data[3]}-${data[2]}-${data[1]}` }
      : null,
  };
}

export type BuscarCaixa = (l: Loteria, concurso?: number) => Promise<ResultadoCaixa | null>;

/** Consulta o portal da Caixa. Devolve null se ele estiver fora do ar ou o concurso ainda não saiu. */
export const buscarNaCaixa: BuscarCaixa = async (l, concurso) => {
  try {
    const r = await fetch(`${ENDERECO}/${CAMINHO[l.id]}${concurso ? `/${concurso}` : ''}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    const lido = interpretar(l, await r.json());
    return concurso && lido.concurso !== concurso ? null : lido;
  } catch (e) {
    console.warn(`Consulta à Caixa (${l.id}) falhou: ${(e as Error).message}`);
    return null;
  }
};
