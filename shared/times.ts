/** Time de uma partida. As pessoas são guardadas pelo cadastro na turma, para a classificação valer entre as datas. */
export interface Time { ids: string[]; pontos: number | null }

/**
 * Divide as pessoas em times de tamanho parecido. Quem joga na mesma posição é espalhado: dois goleiros caem em times diferentes.
 * `inteiro(n)` devolve um número de 0 a n - 1.
 */
export function sortearTimes(pessoas: { id: string; posicao: string }[], quantos: number, inteiro: (n: number) => number): string[][] {
  const lista = [...pessoas];
  for (let i = lista.length - 1; i > 0; i--) { const j = inteiro(i + 1); [lista[i], lista[j]] = [lista[j]!, lista[i]!]; }
  const posicao = (p: { posicao: string }) => p.posicao.trim().toLowerCase();
  // Uma posição por vez, na ordem em que saíram no embaralhamento. Quem não informou vai por último e completa os times.
  const ordem = [...new Set(lista.map(posicao))].sort((a, b) => Number(!a) - Number(!b));
  const times: string[][] = Array.from({ length: quantos }, () => []);
  const comeca = inteiro(quantos);
  ordem.flatMap((o) => lista.filter((p) => posicao(p) === o)).forEach((p, i) => times[(comeca + i) % quantos]!.push(p.id));
  return times;
}

export interface Campanha { jogos: number; vitorias: number; empates: number; derrotas: number }
/** Soma as partidas com placar completo. Com três times ou mais, vence quem fez mais pontos. */
export function classificar(partidas: Time[][]): Map<string, Campanha> {
  const tabela = new Map<string, Campanha>();
  for (const times of partidas) {
    if (times.length < 2 || times.some((t) => t.pontos === null)) continue;
    const maior = Math.max(...times.map((t) => t.pontos!));
    const empate = times.filter((t) => t.pontos === maior).length > 1;
    for (const t of times) {
      for (const id of t.ids) {
        const c = tabela.get(id) ?? { jogos: 0, vitorias: 0, empates: 0, derrotas: 0 };
        c.jogos++;
        if (t.pontos !== maior) c.derrotas++; else if (empate) c.empates++; else c.vitorias++;
        tabela.set(id, c);
      }
    }
  }
  return tabela;
}
/** Três pontos por vitória e um por empate. */
export const pontosDe = (c: Campanha) => c.vitorias * 3 + c.empates;
