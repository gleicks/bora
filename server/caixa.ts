import { MESES, type Loteria, type LoteriaId, type Rateio, validarSorteio } from '../shared/loterias.ts';

export interface ResultadoCaixa {
  concurso: number;
  dezenas: number[];
  dezenas2: number[] | null;
  extra: string | null;
  rateio: Rateio[];
  /** Tabela de premiação como foi publicada, para exibição. */
  faixas: { nome: string; sorteio: 1 | 2; ganhadores: number; valor: number }[];
  /** Dia do sorteio, no formato AAAA-MM-DD. */
  data: string | null;
  local: string;
  acumulou: boolean;
  proximo: { concurso: number; data: string; estimativa: number | null } | null;
  fonte: 'caixa' | 'aberta';
}

const ENDERECO = 'https://servicebus2.caixa.gov.br/portaldeloterias/api';
/** API comunitária de código aberto (github.com/guto-alves/loterias-api). Só entra quando a Caixa falha. */
const ENDERECO_ABERTO = 'https://loteriascaixa-api.herokuapp.com/api';
const CAMINHO: Record<LoteriaId, string> = {
  megasena: 'megasena', lotofacil: 'lotofacil', quina: 'quina', lotomania: 'lotomania', duplasena: 'duplasena',
  timemania: 'timemania', diadesorte: 'diadesorte', supersete: 'supersete', maismilionaria: 'maismilionaria',
};

const dataIso = (v: unknown): string | null => {
  const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(v ?? ''));
  return d ? `${d[3]}-${d[2]}-${d[1]}` : null;
};

/** Traduz a resposta do portal da Caixa. Lança erro se o formato vier diferente do esperado. */
export function interpretar(l: Loteria, r: any, fonte: ResultadoCaixa['fonte'] = 'caixa'): ResultadoCaixa {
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
  const faixas: ResultadoCaixa['faixas'] = [];
  for (const f of Array.isArray(r.listaRateioPremio) ? r.listaRateioPremio : []) {
    const descricao = String(f.descricaoFaixa ?? '');
    const sorteio = l.sorteios === 2 && Number(f.faixa) > l.faixas.length ? 2 : 1;
    const valor = Math.round(Number(f.valorPremio ?? 0) * 100);
    faixas.push({ nome: descricao, sorteio, ganhadores: Number(f.numeroDeGanhadores ?? 0), valor });
    const acertos = /(\d+)\s*(?:acertos?|n[úu]meros?|colunas?)/i.exec(descricao);
    const doExtra = /m[êe]s|time/i.test(descricao);
    if (!acertos && !doExtra) continue;
    rateio.push({ sorteio, acertos: acertos ? Number(acertos[1]) : null, valor });
  }
  const proxima = dataIso(r.dataProximoConcurso);
  return {
    concurso: Number(r.numero),
    dezenas, dezenas2, extra, rateio, faixas,
    data: dataIso(r.dataApuracao),
    local: String(r.nomeMunicipioUFSorteio ?? '').replace(/\s+/g, ' ').trim(),
    acumulou: Boolean(r.acumulado),
    proximo: proxima && r.numeroConcursoProximo
      ? { concurso: Number(r.numeroConcursoProximo), data: proxima, estimativa: Math.round(Number(r.valorEstimadoProximoConcurso ?? 0) * 100) || null }
      : null,
    fonte,
  };
}

export type BuscarCaixa = (l: Loteria, concurso?: number) => Promise<ResultadoCaixa | null>;

/** Leva a resposta da API aberta ao formato da Caixa, para passar pelas mesmas validações. */
export function interpretarAberta(l: Loteria, r: any): ResultadoCaixa {
  const dezenas: unknown[] = Array.isArray(r.dezenas) ? r.dezenas : [];
  return interpretar(l, {
    numero: r.concurso,
    listaDezenas: dezenas.slice(0, l.sorteios === 2 ? l.sorteadas : undefined),
    listaDezenasSegundoSorteio: l.sorteios === 2 ? dezenas.slice(l.sorteadas) : null,
    trevosSorteados: r.trevos,
    nomeTimeCoracaoMesSorte: r.timeCoracao ?? r.mesSorte,
    listaRateioPremio: (Array.isArray(r.premiacoes) ? r.premiacoes : []).map((p: any) => ({ descricaoFaixa: p.descricao, faixa: p.faixa, numeroDeGanhadores: p.ganhadores, valorPremio: p.valorPremio })),
    dataApuracao: r.data,
    nomeMunicipioUFSorteio: String(r.local ?? '').split(' em ').at(-1),
    acumulado: r.acumulou,
    numeroConcursoProximo: r.proximoConcurso,
    dataProximoConcurso: r.dataProximoConcurso,
    valorEstimadoProximoConcurso: r.valorEstimadoProximoConcurso,
  }, 'aberta');
}

async function consultar(url: string, traduzir: (r: any) => ResultadoCaixa, concurso?: number): Promise<ResultadoCaixa | null> {
  try {
    const r = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const lido = traduzir(await r.json());
    return concurso && lido.concurso !== concurso ? null : lido;
  } catch (e) {
    console.warn(`Consulta de resultado falhou (${url}): ${(e as Error).message}`);
    return null;
  }
}

/** Consulta a Caixa e, se ela falhar, a API aberta. Devolve null se nenhuma tiver o concurso. */
export const buscarResultado: BuscarCaixa = async (l, concurso) =>
  (await consultar(`${ENDERECO}/${CAMINHO[l.id]}${concurso ? `/${concurso}` : ''}`, (r) => interpretar(l, r), concurso))
  ?? consultar(`${ENDERECO_ABERTO}/${CAMINHO[l.id]}/${concurso ?? 'latest'}`, (r) => interpretarAberta(l, r), concurso);

const MINUTO = 60_000;
/**
 * Guarda as respostas por alguns minutos e junta pedidos simultâneos, para não sobrecarregar as fontes.
 * Se todas falharem, o último resultado conhecido continua valendo.
 */
export function comMemoria(buscar: BuscarCaixa, agora = Date.now): BuscarCaixa {
  const guardados = new Map<string, { ate: number; valor: ResultadoCaixa | null }>();
  const emCurso = new Map<string, Promise<ResultadoCaixa | null>>();
  return (l, concurso) => {
    const chave = `${l.id}/${concurso ?? ''}`;
    const g = guardados.get(chave);
    if (g && g.ate > agora()) return Promise.resolve(g.valor);
    const pendente = emCurso.get(chave);
    if (pendente) return pendente;
    const pedido = buscar(l, concurso).then((novo) => {
      const valor = novo ?? g?.valor ?? null;
      if (guardados.size >= 500) guardados.delete(guardados.keys().next().value!);
      // O rateio de um concurso recente ainda pode ser completado pela Caixa: nada fica guardado por muito tempo.
      guardados.set(chave, { ate: agora() + (novo ? 10 * MINUTO : MINUTO / 2), valor });
      return valor;
    }).finally(() => emCurso.delete(chave));
    emCurso.set(chave, pedido);
    return pedido;
  };
}
