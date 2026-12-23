export interface Proibido { de: string; para: string }
export type Sorteio = { pares: Map<string, string> } | { impossivel: string[] };

/**
 * Sorteia quem tira quem. `inteiro(n)` devolve um número de 0 a n - 1.
 * Se as restrições não deixarem saída, devolve as pessoas envolvidas no impasse.
 */
export function sortear(ids: string[], proibidos: Proibido[], inteiro: (n: number) => number): Sorteio {
  const nao = new Set(proibidos.map((p) => `${p.de}>${p.para}`));
  const pode = (a: string, b: string) => a !== b && !nao.has(`${a}>${b}`);
  const embaralhar = (lista: string[]) => {
    const l = [...lista];
    for (let i = l.length - 1; i > 0; i--) { const j = inteiro(i + 1); [l[i], l[j]] = [l[j]!, l[i]!]; }
    return l;
  };

  // Primeiro prova que existe solução, com caminhos aumentantes. O que ficou preso explica o impasse.
  const quemTirou = new Map<string, string>();
  const ordem = embaralhar(ids);
  for (const id of ordem) {
    const vistos = new Set<string>();
    const presos = new Set<string>();
    const tentar = (a: string): boolean => {
      presos.add(a);
      for (const b of ordem) {
        if (!pode(a, b) || vistos.has(b)) continue;
        vistos.add(b);
        const dono = quemTirou.get(b);
        if (!dono || tentar(dono)) { quemTirou.set(b, a); return true; }
      }
      return false;
    };
    if (!tentar(id)) return { impossivel: ids.filter((x) => presos.has(x)) };
  }
  // Embaralhar até servir dá a mesma chance a todas as combinações válidas.
  for (let t = 0; t < 5000; t++) {
    const b = embaralhar(ids);
    if (ids.every((a, i) => pode(a, b[i]!))) return { pares: new Map(ids.map((a, i) => [a, b[i]!])) };
  }
  // Com muitas restrições, quase nenhuma combinação serve: vale a que já foi encontrada.
  return { pares: new Map([...quemTirou].map(([b, a]) => [a, b])) };
}
