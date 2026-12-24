export type RegraCrianca = 'inteira' | 'meia' | 'nada';
export interface Grupo { id: string; adultos: number; criancas: number; pagou: number; divide: boolean }
export interface Parte { id: string; parte: number; pagou: number; saldo: number }
export interface Transferencia { de: string; para: string; valor: number }

export const PESO: Record<RegraCrianca, number> = { inteira: 2, meia: 1, nada: 0 };

/**
 * Divide o total entre os grupos. Um adulto vale duas metades, e a criança vale conforme a regra.
 * Os centavos que não dividem por igual ficam com quem mais pagou, que recebe essa diferença a menos.
 */
export function dividir(grupos: Grupo[], regra: RegraCrianca): { total: number; porAdulto: number; sobra: number; partes: Parte[] } {
  const total = grupos.reduce((t, g) => t + g.pagou, 0);
  const pesos = grupos.map((g) => (g.divide ? g.adultos * 2 + g.criancas * PESO[regra] : 0));
  const soma = pesos.reduce((a, b) => a + b, 0);
  if (!soma) return { total, porAdulto: 0, sobra: total, partes: grupos.map((g) => ({ id: g.id, parte: 0, pagou: g.pagou, saldo: 0 })) };
  const partes = grupos.map((g, i) => {
    const parte = Math.floor((total * pesos[i]!) / soma);
    return { id: g.id, parte, pagou: g.pagou, saldo: g.pagou - parte };
  });
  const sobra = total - partes.reduce((t, p) => t + p.parte, 0);
  if (sobra) partes.reduce((a, b) => (b.pagou > a.pagou ? b : a)).saldo -= sobra;
  return { total, porAdulto: Math.floor((total * 2) / soma), sobra, partes };
}

/** Uma cadeia de n pessoas se acerta em n - 1 transferências. */
function acertarCadeia(saldos: { id: string; saldo: number }[]): Transferencia[] {
  const devem = saldos.filter((s) => s.saldo < 0).map((s) => ({ ...s })).sort((a, b) => a.saldo - b.saldo);
  const recebem = saldos.filter((s) => s.saldo > 0).map((s) => ({ ...s })).sort((a, b) => b.saldo - a.saldo);
  const saida: Transferencia[] = [];
  for (let i = 0, j = 0; i < devem.length && j < recebem.length;) {
    const valor = Math.min(-devem[i]!.saldo, recebem[j]!.saldo);
    saida.push({ de: devem[i]!.id, para: recebem[j]!.id, valor });
    devem[i]!.saldo += valor;
    recebem[j]!.saldo -= valor;
    if (!devem[i]!.saldo) i++;
    if (!recebem[j]!.saldo) j++;
  }
  return saida;
}

const MAX_EXATO = 16;
/**
 * Menor número de transferências: separa as pessoas no maior número possível de grupos que se acertam sozinhos.
 * Exato até 16 pessoas com saldo. Acima disso, casa os pares exatos e acerta o resto em uma cadeia só.
 */
export function transferencias(partes: { id: string; saldo: number }[]): Transferencia[] {
  let saldos = partes.filter((p) => p.saldo !== 0);
  const saida: Transferencia[] = [];
  if (saldos.length > MAX_EXATO) {
    for (const s of [...saldos]) {
      if (!saldos.includes(s)) continue;
      const par = saldos.find((o) => o.saldo === -s.saldo);
      if (!par) continue;
      saida.push(...acertarCadeia([s, par]));
      saldos = saldos.filter((o) => o !== s && o !== par);
    }
    if (saldos.length > MAX_EXATO) return [...saida, ...acertarCadeia(saldos)];
  }
  const n = saldos.length;
  if (!n) return saida;
  const soma = new Array<number>(1 << n).fill(0);
  // grupos[m]: quantos grupos de soma zero cabem em m; ultimo[m]: por onde se chegou lá.
  const grupos = new Uint8Array(1 << n);
  const ultimo = new Uint8Array(1 << n);
  for (let m = 1; m < 1 << n; m++) {
    const baixo = 31 - Math.clz32(m & -m);
    soma[m] = soma[m & (m - 1)]! + saldos[baixo]!.saldo;
    let melhor = -1;
    for (let i = 0; i < n; i++) {
      if (m & (1 << i) && grupos[m ^ (1 << i)]! > melhor) { melhor = grupos[m ^ (1 << i)]!; ultimo[m] = i; }
    }
    grupos[m] = melhor + (soma[m] === 0 ? 1 : 0);
  }
  let grupo: typeof saldos = [];
  for (let m = (1 << n) - 1; m;) {
    grupo.push(saldos[ultimo[m]!]!);
    m ^= 1 << ultimo[m]!;
    if (soma[m] === 0) { saida.push(...acertarCadeia(grupo)); grupo = []; }
  }
  return saida;
}
