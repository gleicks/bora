import { PESO, type RegraCrianca } from './contas.ts';

/** Quantidades por pessoa. Gramas e mililitros, exceto o carvão, em gramas por quilo de carne. */
export interface PorPessoa { carne: number; carneCrianca: number; semCarne: number; cerveja: number; refrigerante: number; agua: number; gelo: number; carvao: number }

export const FONTE_CHURRASCO = { nome: 'Calcula Centro', url: 'https://calculacentro.com/blog/calcular-churrasco-quantidades' };
/** Valores da fonte acima. Criança com metade da carne e 300 g de legumes ou queijo para quem não come carne são estimativas nossas. */
export const PADRAO_CHURRASCO: PorPessoa = { carne: 400, carneCrianca: 200, semCarne: 300, cerveja: 1200, refrigerante: 500, agua: 1000, gelo: 1500, carvao: 1000 };

export const CAMPOS_CHURRASCO: { id: keyof PorPessoa; nome: string; unidade: 'g' | 'ml' }[] = [
  { id: 'carne', nome: 'Carne por adulto', unidade: 'g' },
  { id: 'carneCrianca', nome: 'Carne por criança', unidade: 'g' },
  { id: 'semCarne', nome: 'Legumes e queijo por quem não come carne', unidade: 'g' },
  { id: 'cerveja', nome: 'Cerveja por adulto que bebe', unidade: 'ml' },
  { id: 'refrigerante', nome: 'Refrigerante por pessoa', unidade: 'ml' },
  { id: 'agua', nome: 'Água por pessoa', unidade: 'ml' },
  { id: 'gelo', nome: 'Gelo por pessoa', unidade: 'g' },
  { id: 'carvao', nome: 'Carvão por quilo na grelha', unidade: 'g' },
];

export interface Publico { adultos: number; criancas: number; semCarne: number; semAlcool: number }
export type ItemCompra = 'carne' | 'semCarne' | 'cerveja' | 'refrigerante' | 'agua' | 'gelo' | 'carvao';
/** Centavos por quilo, litro ou lata. O que ninguém informou fica de fora da conta. */
export type Precos = Partial<Record<ItemCompra, number>>;
export const CAMPOS_PRECO: { id: ItemCompra; nome: string; por: string }[] = [
  { id: 'carne', nome: 'Carne', por: 'quilo' }, { id: 'semCarne', nome: 'Legumes e queijo', por: 'quilo' }, { id: 'cerveja', nome: 'Cerveja', por: 'lata' },
  { id: 'refrigerante', nome: 'Refrigerante', por: 'litro' }, { id: 'agua', nome: 'Água', por: 'litro' }, { id: 'gelo', nome: 'Gelo', por: 'quilo' }, { id: 'carvao', nome: 'Carvão', por: 'quilo' },
];
export interface Compra { id: ItemCompra; nome: string; quantidade: string; valor: number | null }

const numero = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
/** Arredonda para cima, de 100 em 100 gramas ou mililitros. */
const cheio = (v: number) => Math.ceil(v / 100) / 10;

/** Estimativa de compras. Quem não come carne sai primeiro da conta dos adultos. */
export function calcularChurrasco(p: Publico, q: PorPessoa, precos: Precos = {}): Compra[] {
  const semCarne = Math.min(p.semCarne, p.adultos + p.criancas);
  const adultos = Math.max(0, p.adultos - semCarne);
  const criancas = p.adultos + p.criancas - semCarne - adultos;
  const carne = adultos * q.carne + criancas * q.carneCrianca;
  const legumes = semCarne * q.semCarne;
  const bebem = Math.max(0, p.adultos - p.semAlcool);
  const todos = p.adultos + p.criancas;
  const latas = Math.ceil((bebem * q.cerveja) / 350);
  const item = (id: ItemCompra, nome: string, v: number, unidade: string) => ({ id, nome, quanto: cheio(v), quantidade: `${numero(cheio(v))} ${unidade}` });
  return [
    item('carne', 'Carne', carne, 'kg'),
    item('semCarne', 'Legumes e queijo para grelhar', legumes, 'kg'),
    { id: 'cerveja' as const, nome: 'Cerveja', quanto: latas, quantidade: `${latas} ${latas === 1 ? 'lata' : 'latas'} de 350 ml` },
    item('refrigerante', 'Refrigerante', todos * q.refrigerante, 'L'),
    item('agua', 'Água', todos * q.agua, 'L'),
    item('gelo', 'Gelo', todos * q.gelo, 'kg'),
    item('carvao', 'Carvão', ((carne + legumes) * q.carvao) / 1000, 'kg'),
  ].filter((c) => c.quanto > 0).map(({ quanto, ...c }) => ({ ...c, valor: precos[c.id] ? Math.round(quanto * precos[c.id]!) : null }));
}

/** Quanto deve custar, antes de comprar. `faltam` conta os itens sem preço, que ficaram de fora. */
export function custoPrevisto(compras: Compra[], p: Publico, regra: RegraCrianca): { total: number; porAdulto: number; faltam: number } | null {
  const total = compras.reduce((t, c) => t + (c.valor ?? 0), 0);
  const partes = p.adultos * 2 + p.criancas * PESO[regra];
  return total && partes ? { total, porAdulto: Math.ceil((total * 2) / partes), faltam: compras.filter((c) => c.valor === null).length } : null;
}
