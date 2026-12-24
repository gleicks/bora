export const IDS_EVENTOS = ['churrasco', 'almoco', 'amigo', 'festa', 'vaquinha', 'jogo'] as const;
export type TipoEvento = (typeof IDS_EVENTOS)[number];

/** O que uma instalação pode ligar ou desligar em MODULOS. Aniversário reúne a festa e a vaquinha. */
export const MODULOS = ['boloes', 'churrasco', 'almoco', 'amigo', 'aniversario', 'games'] as const;
export type Modulo = (typeof MODULOS)[number];
export const moduloDe = (t: TipoEvento): Modulo => (t === 'festa' || t === 'vaquinha' ? 'aniversario' : t === 'jogo' ? 'games' : t);

/** Na ordem do cabeçalho. `cor` é a cor exata da peça na logo. */
export const INFO_MODULOS: { id: Modulo; nome: string; cor: string; tipos: TipoEvento[] }[] = [
  { id: 'churrasco', nome: 'Churrasco', cor: '#fe6b43', tipos: ['churrasco'] },
  { id: 'almoco', nome: 'Almoço', cor: '#fcae31', tipos: ['almoco'] },
  { id: 'amigo', nome: 'Amigo secreto', cor: '#118f68', tipos: ['amigo'] },
  { id: 'aniversario', nome: 'Aniversário', cor: '#f55c86', tipos: ['festa', 'vaquinha'] },
  { id: 'boloes', nome: 'Bolões', cor: '#2776df', tipos: [] },
  { id: 'games', nome: 'Games', cor: '#8147c7', tipos: ['jogo'] },
];

export interface InfoEvento { nome: string; novo: string; descricao: string; cor: string }
/** Tons mais escuros das cores da logo: todos recebem texto branco com contraste de pelo menos 4,5. */
export const EVENTOS: Record<TipoEvento, InfoEvento> = {
  churrasco: { nome: 'Churrasco', novo: 'Novo churrasco', descricao: 'Presença, quantidades, quem leva o quê e a divisão dos gastos.', cor: '#c43e14' },
  almoco: { nome: 'Almoço', novo: 'Novo almoço', descricao: 'Presença, cardápio com responsáveis e a divisão dos gastos.', cor: '#955800' },
  amigo: { nome: 'Amigo secreto', novo: 'Novo amigo secreto', descricao: 'Sorteio com restrições e lista de desejos. Nem quem organiza vê os pares.', cor: '#0f7a55' },
  festa: { nome: 'Aniversário', novo: 'Nova festa de aniversário', descricao: 'Presença, quem leva o quê, lista de presentes e divisão dos gastos.', cor: '#c92b60' },
  vaquinha: { nome: 'Vaquinha surpresa', novo: 'Nova vaquinha surpresa', descricao: 'Junta o dinheiro do presente. O aniversariante não vê em lugar nenhum.', cor: '#a02a78' },
  jogo: { nome: 'Games', novo: 'Novo jogo', descricao: 'RPG, tabuleiro, cartas, futebol, vôlei e outros, com datas que se repetem e presença em cada uma.', cor: '#6f3cb8' },
};

/** Lê MODULOS, uma lista separada por vírgula. Vazia, liga todos; no público, Bolões só entra se for escrito. */
export function lerModulos(texto: string | undefined, publico: boolean): Modulo[] {
  const pedidos = (texto ?? '').split(',').map((m) => m.trim().toLowerCase()).filter(Boolean)
    // O nome do módulo até a versão 0.0.2: quem já tem MODULOS escrito não precisa mudar.
    .map((m) => (m === 'rpg' ? 'games' : m));
  const errado = pedidos.find((p) => !MODULOS.includes(p as Modulo));
  if (errado) throw new Error(`MODULOS tem "${errado}", que não existe. Use: ${MODULOS.join(', ')}.`);
  return pedidos.length ? MODULOS.filter((m) => pedidos.includes(m)) : MODULOS.filter((m) => !(publico && m === 'boloes'));
}

/** O que um prato pode conter. São os casos mais comuns nas restrições alimentares, e não a lista completa de alergênicos. */
export const CONTEM = { gluten: 'Glúten', leite: 'Leite', ovo: 'Ovo', amendoim: 'Amendoim', castanhas: 'Castanhas', mar: 'Peixe ou frutos do mar', soja: 'Soja', carne: 'Carne' } as const;
export type Contem = keyof typeof CONTEM;

export const CATEGORIAS = { prato: 'Prato principal', acompanhamento: 'Acompanhamentos', sobremesa: 'Sobremesa', bebida: 'Bebidas', item: 'Quem leva o quê' } as const;
export type Categoria = keyof typeof CATEGORIAS;
/** Partes do cardápio que ninguém assumiu. Com a lista ainda vazia, não há o que avisar. */
export const semNinguem = (itens: { categoria: Categoria; responsavel: string | null }[]): Categoria[] =>
  (itens.length ? (['prato', 'acompanhamento', 'sobremesa', 'bebida'] as const).filter((c) => !itens.some((i) => i.categoria === c && i.responsavel)) : []);
