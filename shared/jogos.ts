/** O que o módulo Games organiza. Para incluir um jogo, basta uma linha aqui e o ícone em src/ui/evento.tsx. */
export const IDS_JOGOS = ['rpg', 'tabuleiro', 'cartas', 'futebol', 'futsal', 'volei', 'basquete', 'videogame', 'outro'] as const;
export type Jogo = (typeof IDS_JOGOS)[number];

export interface InfoJogo {
  nome: string;
  /** Campo opcional que diz qual jogo é, com um exemplo. */
  qual: { rotulo: string; dica: string } | null;
  /** O que cada jogador informa sobre si. */
  detalhe: 'Personagem' | 'Posição' | null;
}
export const JOGOS: Record<Jogo, InfoJogo> = {
  rpg: { nome: 'RPG', qual: { rotulo: 'Sistema', dica: 'Como D&D ou Tormenta.' }, detalhe: 'Personagem' },
  tabuleiro: { nome: 'Tabuleiro', qual: { rotulo: 'Qual jogo', dica: 'Como Catan ou xadrez.' }, detalhe: null },
  cartas: { nome: 'Cartas', qual: { rotulo: 'Qual jogo', dica: 'Como truco ou buraco.' }, detalhe: null },
  futebol: { nome: 'Futebol', qual: { rotulo: 'Modalidade', dica: 'Como campo ou society.' }, detalhe: 'Posição' },
  futsal: { nome: 'Futsal', qual: null, detalhe: 'Posição' },
  volei: { nome: 'Vôlei', qual: { rotulo: 'Modalidade', dica: 'Como quadra ou areia.' }, detalhe: 'Posição' },
  basquete: { nome: 'Basquete', qual: { rotulo: 'Modalidade', dica: 'Como 5 contra 5 ou 3 contra 3.' }, detalhe: 'Posição' },
  videogame: { nome: 'Videogame', qual: { rotulo: 'Qual jogo', dica: 'Como FIFA ou Mario Kart.' }, detalhe: null },
  outro: { nome: 'Outro jogo', qual: { rotulo: 'Qual jogo', dica: 'Como sinuca, boliche ou tênis.' }, detalhe: null },
};

/** As palavras de cada jogo. `o` é a terminação do gênero: "da campanha encerrada", "do grupo encerrado". */
export interface Termos { conjunto: string; o: 'a' | 'o'; este: string; encontro: string; encontros: string; mestre: string; historico: string }
const DE_RPG: Termos = { conjunto: 'campanha', o: 'a', este: 'esta', encontro: 'sessão', encontros: 'sessões', mestre: 'mestre', historico: 'Diário' };
const DOS_OUTROS: Termos = { conjunto: 'grupo', o: 'o', este: 'este', encontro: 'partida', encontros: 'partidas', mestre: 'organizador', historico: 'Histórico' };
export const termos = (j: Jogo): Termos => (j === 'rpg' ? DE_RPG : DOS_OUTROS);
/** O mestre conduz a mesa e fica fora da conta. Nos outros jogos, quem organiza também joga. */
export const mestreJoga = (j: Jogo) => j !== 'rpg';

export const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** "Nova campanha de RPG", "Novo grupo de futebol". */
export const novoJogo = (j: Jogo) => `Nov${termos(j).o} ${termos(j).conjunto} de ${j === 'rpg' ? 'RPG' : j === 'outro' ? 'jogo' : JOGOS[j].nome.toLowerCase()}`;
/** "Campanha de Tormenta", "Futebol, society". */
export const descreverJogo = (j: Jogo, qual: string) => (j === 'rpg' ? `Campanha de ${qual || 'RPG'}` : j === 'outro' ? qual || 'Jogo' : `${JOGOS[j].nome}${qual && `, ${qual}`}`);
