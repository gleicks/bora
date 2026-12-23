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
export interface Compra { nome: string; quantidade: string }

const numero = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
/** Arredonda para cima, de 100 em 100 gramas ou mililitros. */
const medida = (v: number, grande: string) => `${numero(Math.ceil(v / 100) / 10)} ${grande}`;

/** Estimativa de compras. Quem não come carne sai primeiro da conta dos adultos. */
export function calcularChurrasco(p: Publico, q: PorPessoa): Compra[] {
  const semCarne = Math.min(p.semCarne, p.adultos + p.criancas);
  const adultos = Math.max(0, p.adultos - semCarne);
  const criancas = p.adultos + p.criancas - semCarne - adultos;
  const carne = adultos * q.carne + criancas * q.carneCrianca;
  const legumes = semCarne * q.semCarne;
  const bebem = Math.max(0, p.adultos - p.semAlcool);
  const todos = p.adultos + p.criancas;
  const latas = Math.ceil((bebem * q.cerveja) / 350);
  return [
    { nome: 'Carne', quantidade: medida(carne, 'kg'), v: carne },
    { nome: 'Legumes e queijo para grelhar', quantidade: medida(legumes, 'kg'), v: legumes },
    { nome: 'Cerveja', quantidade: `${latas} ${latas === 1 ? 'lata' : 'latas'} de 350 ml`, v: latas },
    { nome: 'Refrigerante', quantidade: medida(todos * q.refrigerante, 'L'), v: todos * q.refrigerante },
    { nome: 'Água', quantidade: medida(todos * q.agua, 'L'), v: todos * q.agua },
    { nome: 'Gelo', quantidade: medida(todos * q.gelo, 'kg'), v: todos * q.gelo },
    { nome: 'Carvão', quantidade: medida(((carne + legumes) * q.carvao) / 1000, 'kg'), v: (carne + legumes) * q.carvao },
  ].filter((c) => c.v > 0).map(({ nome, quantidade }) => ({ nome, quantidade }));
}
