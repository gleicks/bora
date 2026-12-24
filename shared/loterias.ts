/**
 * Regras das loterias da Caixa usadas pelo sistema.
 * Preços e limites conferidos em dezembro de 2026. Quando a Caixa reajustar,
 * este é o único arquivo a mudar.
 */
export type LoteriaId =
  | 'megasena' | 'lotofacil' | 'quina' | 'lotomania' | 'duplasena'
  | 'timemania' | 'diadesorte' | 'supersete' | 'maismilionaria';

export type TipoExtra = 'mes' | 'time' | 'trevos';

export interface Loteria {
  id: LoteriaId;
  nome: string;
  cor: string;
  /** Cor do texto sobre `cor`. */
  corTexto: string;
  /** Primeira e última dezena do volante. */
  de: number;
  ate: number;
  /** Quantidade de dezenas aceita em um jogo. */
  min: number;
  max: number;
  /** Dezenas de uma aposta simples. */
  base: number;
  /** Preço da aposta simples, em centavos. */
  preco: number;
  /** Dezenas reveladas em cada sorteio. */
  sorteadas: number;
  sorteios: 1 | 2;
  /** Quantidades de acertos que pagam prêmio. */
  faixas: number[];
  extra?: TipoExtra;
  /** Volante em colunas: a posição do número importa e ele pode repetir. */
  colunas?: true;
}

export const LOTERIAS: Record<LoteriaId, Loteria> = {
  megasena: { id: 'megasena', nome: 'Mega-Sena', cor: '#0f7f4c', corTexto: '#ffffff', de: 1, ate: 60, min: 6, max: 20, base: 6, preco: 600, sorteadas: 6, sorteios: 1, faixas: [6, 5, 4] },
  lotofacil: { id: 'lotofacil', nome: 'Lotofácil', cor: '#930089', corTexto: '#ffffff', de: 1, ate: 25, min: 15, max: 20, base: 15, preco: 350, sorteadas: 15, sorteios: 1, faixas: [15, 14, 13, 12, 11] },
  quina: { id: 'quina', nome: 'Quina', cor: '#260085', corTexto: '#ffffff', de: 1, ate: 80, min: 5, max: 15, base: 5, preco: 300, sorteadas: 5, sorteios: 1, faixas: [5, 4, 3, 2] },
  lotomania: { id: 'lotomania', nome: 'Lotomania', cor: '#f78100', corTexto: '#2a1400', de: 0, ate: 99, min: 50, max: 50, base: 50, preco: 300, sorteadas: 20, sorteios: 1, faixas: [20, 19, 18, 17, 16, 15, 0] },
  duplasena: { id: 'duplasena', nome: 'Dupla Sena', cor: '#a61324', corTexto: '#ffffff', de: 1, ate: 50, min: 6, max: 15, base: 6, preco: 300, sorteadas: 6, sorteios: 2, faixas: [6, 5, 4, 3] },
  timemania: { id: 'timemania', nome: 'Timemania', cor: '#3fd873', corTexto: '#04331a', de: 1, ate: 80, min: 10, max: 10, base: 10, preco: 350, sorteadas: 7, sorteios: 1, faixas: [7, 6, 5, 4, 3], extra: 'time' },
  diadesorte: { id: 'diadesorte', nome: 'Dia de Sorte', cor: '#d9952f', corTexto: '#2b1800', de: 1, ate: 31, min: 7, max: 15, base: 7, preco: 250, sorteadas: 7, sorteios: 1, faixas: [7, 6, 5, 4], extra: 'mes' },
  supersete: { id: 'supersete', nome: 'Super Sete', cor: '#a8cf45', corTexto: '#1d2b08', de: 0, ate: 9, min: 7, max: 7, base: 7, preco: 300, sorteadas: 7, sorteios: 1, faixas: [7, 6, 5, 4, 3], colunas: true },
  maismilionaria: { id: 'maismilionaria', nome: '+Milionária', cor: '#2e3078', corTexto: '#ffffff', de: 1, ate: 50, min: 6, max: 12, base: 6, preco: 600, sorteadas: 6, sorteios: 1, faixas: [6, 5, 4, 3, 2], extra: 'trevos' },
};

export const LISTA_LOTERIAS = Object.values(LOTERIAS);
export const IDS_LOTERIAS = Object.keys(LOTERIAS) as LoteriaId[];

export const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

/** O concurso da Mega-Sena sorteado na virada do ano. Leva o nome do ano que termina. A Caixa não marca este concurso na consulta: o que o distingue é a data. */
export function megaDaVirada(id: LoteriaId, data: string): string | null {
  const d = /^(\d{4})-(12-31|01-01)$/.exec(data);
  return id === 'megasena' && d ? `Mega da Virada ${d[2] === '12-31' ? d[1] : Number(d[1]) - 1}` : null;
}

export function combinacoes(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) r = (r * (n - i + 1)) / i;
  return Math.round(r);
}

export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
}

export function trevosDe(extra: string | null | undefined): number[] {
  return (extra ?? '').split(/[^0-9]+/).filter(Boolean).map(Number);
}

export function formatarDezena(l: Loteria, n: number): string {
  return l.colunas ? String(n) : String(n).padStart(2, '0');
}

/** Preço de um jogo em centavos. Marcar mais dezenas equivale a fazer várias apostas simples. */
export function precoJogo(l: Loteria, quantidade: number, extra?: string | null): number {
  const multiplo = l.extra === 'trevos' ? combinacoes(trevosDe(extra).length, 2) : 1;
  return combinacoes(quantidade, l.base) * l.preco * multiplo;
}

export interface JogoEntrada { dezenas: number[]; extra?: string | null }

/** Devolve o jogo pronto para gravar ou lança um erro que pode ser mostrado à pessoa. */
export function validarJogo(l: Loteria, jogo: JogoEntrada): { dezenas: number[]; extra: string | null } {
  const { dezenas } = jogo;
  const faixa = l.min === l.max ? `${l.min}` : `de ${l.min} a ${l.max}`;
  if (dezenas.length < l.min || dezenas.length > l.max) {
    throw new Error(`Um jogo da ${l.nome} tem ${faixa} números. Este tem ${dezenas.length}.`);
  }
  for (const n of dezenas) {
    if (!Number.isInteger(n) || n < l.de || n > l.ate) {
      throw new Error(`O número ${n} não existe no volante da ${l.nome}.`);
    }
  }
  if (!l.colunas && new Set(dezenas).size !== dezenas.length) {
    throw new Error('Há números repetidos neste jogo.');
  }
  let extra = jogo.extra?.trim() || null;
  if (l.extra === 'mes') {
    const mes = MESES.find((m) => normalizar(m) === normalizar(extra ?? ''));
    if (!mes) throw new Error('Escolha o mês da sorte.');
    extra = mes;
  } else if (l.extra === 'time') {
    if (!extra) throw new Error('Informe o time do coração.');
    extra = extra.slice(0, 40);
  } else if (l.extra === 'trevos') {
    const trevos = [...new Set(trevosDe(extra))].sort((a, b) => a - b);
    if (trevos.length < 2 || trevos.length > 6 || trevos.some((t) => t < 1 || t > 6)) {
      throw new Error('Escolha de 2 a 6 trevos, de 1 a 6.');
    }
    extra = trevos.join(' ');
  } else {
    extra = null;
  }
  return { dezenas: l.colunas ? [...dezenas] : [...dezenas].sort((a, b) => a - b), extra };
}

/** Valida as dezenas de um sorteio. */
export function validarSorteio(l: Loteria, dezenas: number[]): number[] {
  if (dezenas.length !== l.sorteadas) {
    throw new Error(`O resultado da ${l.nome} tem ${l.sorteadas} números. Foram informados ${dezenas.length}.`);
  }
  if (dezenas.some((n) => !Number.isInteger(n) || n < l.de || n > l.ate)) {
    throw new Error(`Os números da ${l.nome} vão de ${l.de} a ${l.ate}.`);
  }
  if (!l.colunas && new Set(dezenas).size !== dezenas.length) throw new Error('Há números repetidos no resultado.');
  return l.colunas ? [...dezenas] : [...dezenas].sort((a, b) => a - b);
}

export function contarAcertos(l: Loteria, dezenas: number[], sorteio: number[]): number {
  if (l.colunas) return dezenas.filter((n, i) => sorteio[i] === n).length;
  const s = new Set(sorteio);
  return dezenas.filter((n) => s.has(n)).length;
}

export function acertouExtra(l: Loteria, extra: string | null, sorteado: string | null): boolean {
  if (!l.extra || l.extra === 'trevos' || !extra || !sorteado) return false;
  // A Caixa publica o time como "NOME/UF"; quem digita costuma omitir a UF.
  const limpar = (t: string) => normalizar(t).split('/')[0]!.trim();
  return limpar(extra) === limpar(sorteado);
}

/** Uma faixa de premiação publicada pela Caixa para um concurso. */
export interface Rateio { sorteio: 1 | 2; acertos: number | null; valor: number }

/**
 * Valor que a cartela paga, em centavos, somando todas as apostas simples contidas em cada jogo.
 * Devolve null na +Milionária, cuja premiação depende da combinação de números e trevos.
 */
export function premioEstimado(
  l: Loteria,
  jogos: { dezenas: number[]; extra: string | null }[],
  resultado: { dezenas: number[]; dezenas2: number[] | null; extra: string | null; rateio: Rateio[] },
): number | null {
  if (l.extra === 'trevos' || resultado.rateio.length === 0) return null;
  let total = 0;
  for (const jogo of jogos) {
    for (const [i, sorteio] of [resultado.dezenas, resultado.dezenas2].entries()) {
      if (!sorteio) continue;
      const h = contarAcertos(l, jogo.dezenas, sorteio);
      for (const faixa of resultado.rateio) {
        if (faixa.sorteio !== i + 1 || faixa.acertos === null) continue;
        const apostas = l.colunas
          ? Number(h === faixa.acertos)
          : combinacoes(h, faixa.acertos) * combinacoes(jogo.dezenas.length - h, l.base - faixa.acertos);
        total += apostas * faixa.valor;
      }
    }
    if (acertouExtra(l, jogo.extra, resultado.extra)) {
      total += resultado.rateio.find((f) => f.acertos === null)?.valor ?? 0;
    }
  }
  return total;
}

/** Jogo aleatório, como a Surpresinha da lotérica. `sortear(n)` devolve um inteiro em [0, n). */
export function gerarJogo(l: Loteria, quantidade: number, sortear: (n: number) => number): number[] {
  if (l.colunas) return Array.from({ length: quantidade }, () => l.de + sortear(l.ate - l.de + 1));
  const urna = Array.from({ length: l.ate - l.de + 1 }, (_, i) => l.de + i);
  const jogo: number[] = [];
  for (let i = 0; i < quantidade; i++) jogo.push(urna.splice(sortear(urna.length), 1)[0]!);
  return jogo.sort((a, b) => a - b);
}

/** Divide o prêmio por cota. A sobra são os centavos que não fecham divisão exata. */
export function ratear(premio: number, cotas: number): { porCota: number; sobra: number } {
  if (cotas <= 0) return { porCota: 0, sobra: premio };
  const porCota = Math.floor(premio / cotas);
  return { porCota, sobra: premio - porCota * cotas };
}
