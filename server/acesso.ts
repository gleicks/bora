import type { TipoEvento } from '../shared/modulos.ts';
import type { Banco } from './db.ts';
import { Aviso, naoEncontrado } from './erros.ts';

export type Modo = 'privado' | 'publico';
export const LIMITES = { turmas: 5, pessoas: 50 };

type Tipo = 'turma' | 'pessoa' | 'convite' | 'bolao' | 'participacao' | 'jogo' | 'arquivo' | 'pedidoDeBolao' | 'devolucaoDeBolao'
  | 'evento' | 'convidado' | 'item' | 'despesa' | 'pagamento' | 'anexo' | 'pedidoDeEvento' | 'devolucaoDeEvento' | 'restricao' | 'presente' | 'campanha' | 'jogador' | 'enquete';
/** Aquilo que a rota recebeu no endereço, como { bolao: id }. */
export type Alvo = { [T in Tipo]: Record<T, string> }[Tipo];

export interface Acesso {
  turmaId: string;
  bolaoId: string | null;
  eventoId: string | null;
  campanhaId: string | null;
  /** De que tipo é o evento, quando o alvo pertence a um. */
  modulo: TipoEvento | null;
  /** O cadastro desta conta dentro da turma. */
  pessoaId: string;
  admin: boolean;
  /** Administra a turma, organiza o evento em questão ou é mestre da campanha. */
  gere: boolean;
}

/** Toda consulta devolve turma_id; as demais colunas só existem quando o alvo pertence a um evento. */
const COLUNAS = { bolao_id: 'uuid', evento_id: 'uuid', campanha_id: 'uuid', modulo: 'text', organizador_id: 'uuid', mestre_id: 'uuid', oculto_de: 'uuid' };
function de(tabela: string, valores: Partial<Record<keyof typeof COLUNAS, string>> = {}, turma = 'x.turma_id', chave = 'x.id') {
  const colunas = Object.entries(COLUNAS).map(([c, tipo]) => `${valores[c as keyof typeof COLUNAS] ?? `NULL::${tipo}`} AS ${c}`);
  return `SELECT ${turma} AS turma_id, ${colunas.join(', ')} FROM ${tabela} WHERE ${chave} = $1`;
}
const doBolao = (tabela: string) => de(`${tabela} x JOIN boloes b ON b.id = x.bolao_id`, { bolao_id: 'b.id', organizador_id: 'b.organizador_id' });
const EVENTO = {
  evento_id: 'e.id', campanha_id: 'e.campanha_id', modulo: 'e.modulo', organizador_id: 'e.organizador_id', mestre_id: 'k.mestre_id',
  // A vaquinha não existe para o aniversariante, mesmo que ele administre a turma.
  oculto_de: `CASE WHEN e.modulo = 'vaquinha' THEN e.homenageado_id END`,
};
const doEvento = (tabela: string) => de(`${tabela} x JOIN eventos e ON e.id = x.evento_id LEFT JOIN campanhas k ON k.id = e.campanha_id`, EVENTO);
const CAMPANHA = { campanha_id: 'k.id', modulo: `'jogo'::text`, organizador_id: 'k.organizador_id', mestre_id: 'k.mestre_id' };

const ONDE: Record<Tipo, [nome: string, sql: string]> = {
  turma: ['Turma', de('turmas x', {}, 'x.id')],
  pessoa: ['Pessoa', de('pessoas x')],
  convite: ['Convite', de('convites x')],
  bolao: ['Bolão', de('boloes x', { bolao_id: 'x.id', organizador_id: 'x.organizador_id' })],
  participacao: ['Participante', doBolao('participacoes')],
  jogo: ['Jogo', doBolao('jogos')],
  arquivo: ['Arquivo', doBolao('arquivos')],
  pedidoDeBolao: ['Pedido', doBolao('pedidos_cota')],
  devolucaoDeBolao: ['Devolução', doBolao('devolucoes')],
  evento: ['Evento', de('eventos e LEFT JOIN campanhas k ON k.id = e.campanha_id', EVENTO, 'e.turma_id', 'e.id')],
  convidado: ['Convidado', doEvento('convidados')],
  item: ['Item', doEvento('itens')],
  despesa: ['Despesa', doEvento('despesas')],
  pagamento: ['Pagamento', doEvento('pagamentos')],
  anexo: ['Arquivo', doEvento('anexos')],
  pedidoDeEvento: ['Pedido', doEvento('pedidos_cota')],
  devolucaoDeEvento: ['Devolução', doEvento('devolucoes')],
  restricao: ['Restrição', doEvento('restricoes_sorteio')],
  presente: ['Presente', doEvento('presentes')],
  campanha: ['Campanha', de('campanhas k', CAMPANHA, 'k.turma_id', 'k.id')],
  enquete: ['Enquete', de('enquetes x', { organizador_id: 'x.organizador_id' })],
  jogador: ['Jogador', de('campanha_jogadores x JOIN campanhas k ON k.id = x.campanha_id', CAMPANHA)],
};

/**
 * Única porta de entrada para os dados de uma turma. Descobre de que turma é o alvo e o que a conta pode nela.
 * Quem não faz parte recebe 404, igual a um endereço que não existe.
 */
export async function acessar(db: Banco, usuarioId: string, alvo: Alvo): Promise<Acesso> {
  const [tipo, id] = Object.entries(alvo)[0] as [Tipo, string];
  const [nome, sql] = ONDE[tipo];
  const [a] = await db.q(`SELECT o.*, m.id AS pessoa_id, m.papel, o.organizador_id = $2 AS organiza
    FROM (${sql}) o JOIN pessoas m ON m.turma_id = o.turma_id AND m.usuario_id = $2 WHERE o.oculto_de IS DISTINCT FROM m.id`, [id, usuarioId]);
  if (!a) throw naoEncontrado(nome);
  const admin = a.papel === 'admin';
  return {
    turmaId: a.turma_id, bolaoId: a.bolao_id, eventoId: a.evento_id, campanhaId: a.campanha_id, modulo: a.modulo, pessoaId: a.pessoa_id,
    admin, gere: admin || a.organiza === true || a.mestre_id === a.pessoa_id,
  };
}

export function exigirAdmin(a: Acesso): Acesso {
  if (!a.admin) throw new Aviso('Só quem administra a turma pode fazer isso.', 403);
  return a;
}
export function exigirGestao(a: Acesso): Acesso {
  if (!a.gere) throw new Aviso('Só quem organiza este evento pode fazer isso.', 403);
  return a;
}
