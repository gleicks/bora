export const IDS_EVENTOS = ['churrasco', 'almoco', 'amigo', 'festa', 'vaquinha', 'rpg'] as const;
export type TipoEvento = (typeof IDS_EVENTOS)[number];

/** O que uma instalação pode ligar ou desligar em MODULOS. Aniversário reúne a festa e a vaquinha. */
export const MODULOS = ['boloes', 'churrasco', 'almoco', 'amigo', 'aniversario', 'rpg'] as const;
export type Modulo = (typeof MODULOS)[number];
export const moduloDe = (t: TipoEvento): Modulo => (t === 'festa' || t === 'vaquinha' ? 'aniversario' : t);

/** Na ordem do cabeçalho. `cor` é a cor exata da peça na logo; `curto` é o nome no celular. */
export const INFO_MODULOS: { id: Modulo; nome: string; curto?: string; cor: string; tipos: TipoEvento[] }[] = [
  { id: 'churrasco', nome: 'Churrasco', cor: '#fe6b43', tipos: ['churrasco'] },
  { id: 'almoco', nome: 'Almoço', cor: '#fcae31', tipos: ['almoco'] },
  { id: 'amigo', nome: 'Amigo secreto', curto: 'Amigo', cor: '#118f68', tipos: ['amigo'] },
  { id: 'aniversario', nome: 'Aniversário', curto: 'Niver', cor: '#f55c86', tipos: ['festa', 'vaquinha'] },
  { id: 'boloes', nome: 'Bolões', cor: '#2776df', tipos: [] },
  { id: 'rpg', nome: 'RPG', cor: '#8147c7', tipos: ['rpg'] },
];

export interface InfoEvento { nome: string; novo: string; descricao: string; cor: string }
/** Tons mais escuros das cores da logo: todos recebem texto branco com contraste de pelo menos 4,5. */
export const EVENTOS: Record<TipoEvento, InfoEvento> = {
  churrasco: { nome: 'Churrasco', novo: 'Novo churrasco', descricao: 'Presença, quantidades, quem leva o quê e a divisão dos gastos.', cor: '#c43e14' },
  almoco: { nome: 'Almoço', novo: 'Novo almoço', descricao: 'Presença, cardápio com responsáveis e a divisão dos gastos.', cor: '#955800' },
  amigo: { nome: 'Amigo secreto', novo: 'Novo amigo secreto', descricao: 'Sorteio com restrições e lista de desejos. Nem quem organiza vê os pares.', cor: '#0f7a55' },
  festa: { nome: 'Aniversário', novo: 'Nova festa de aniversário', descricao: 'Presença, quem leva o quê, lista de presentes e divisão dos gastos.', cor: '#c92b60' },
  vaquinha: { nome: 'Vaquinha surpresa', novo: 'Nova vaquinha surpresa', descricao: 'Junta o dinheiro do presente. O aniversariante não vê em lugar nenhum.', cor: '#a02a78' },
  rpg: { nome: 'RPG', novo: 'Nova campanha de RPG', descricao: 'Sessões que se repetem, presença por sessão e resumo do que aconteceu.', cor: '#6f3cb8' },
};

/** Lê MODULOS, uma lista separada por vírgula. Vazia, liga todos; no público, Bolões só entra se for escrito. */
export function lerModulos(texto: string | undefined, publico: boolean): Modulo[] {
  const pedidos = (texto ?? '').split(',').map((m) => m.trim().toLowerCase()).filter(Boolean);
  const errado = pedidos.find((p) => !MODULOS.includes(p as Modulo));
  if (errado) throw new Error(`MODULOS tem "${errado}", que não existe. Use: ${MODULOS.join(', ')}.`);
  return pedidos.length ? MODULOS.filter((m) => pedidos.includes(m)) : MODULOS.filter((m) => !(publico && m === 'boloes'));
}

export const CATEGORIAS = { prato: 'Prato principal', acompanhamento: 'Acompanhamentos', sobremesa: 'Sobremesa', bebida: 'Bebidas', item: 'Quem leva o quê' } as const;
export type Categoria = keyof typeof CATEGORIAS;
