import type { Banco } from './db.ts';
import { Aviso, naoEncontrado } from './erros.ts';

export type Modo = 'privado' | 'publico';
export const LIMITES = { turmas: 5, pessoas: 50 };

type Tipo = 'turma' | 'bolao' | 'pessoa' | 'convite' | 'participacao' | 'jogo' | 'arquivo';
/** Aquilo que a rota recebeu no endereço, como { bolao: id }. */
export type Alvo = { [T in Tipo]: Record<T, string> }[Tipo];

export interface Acesso {
  turmaId: string;
  bolaoId: string | null;
  /** O cadastro desta conta dentro da turma. */
  pessoaId: string;
  admin: boolean;
  /** Administra a turma ou organiza o evento em questão. */
  gere: boolean;
}

const doBolao = (tabela: string) => `SELECT x.turma_id, x.bolao_id, b.organizador_id FROM ${tabela} x JOIN boloes b ON b.id = x.bolao_id WHERE x.id = $1`;
const semBolao = (tabela: string, coluna = 'turma_id') => `SELECT ${coluna} AS turma_id, NULL::uuid AS bolao_id, NULL::uuid AS organizador_id FROM ${tabela} WHERE id = $1`;
const ONDE: Record<Tipo, [nome: string, sql: string]> = {
  turma: ['Turma', semBolao('turmas', 'id')],
  pessoa: ['Pessoa', semBolao('pessoas')],
  convite: ['Convite', semBolao('convites')],
  bolao: ['Bolão', 'SELECT turma_id, id AS bolao_id, organizador_id FROM boloes WHERE id = $1'],
  participacao: ['Participante', doBolao('participacoes')],
  jogo: ['Jogo', doBolao('jogos')],
  arquivo: ['Arquivo', doBolao('arquivos')],
};

/**
 * Única porta de entrada para os dados de uma turma. Descobre de que turma é o alvo e o que a conta pode nela.
 * Quem não faz parte recebe 404, igual a um endereço que não existe.
 */
export async function acessar(db: Banco, usuarioId: string, alvo: Alvo): Promise<Acesso> {
  const [tipo, id] = Object.entries(alvo)[0] as [Tipo, string];
  const [nome, sql] = ONDE[tipo];
  const [a] = await db.q(`SELECT o.turma_id, o.bolao_id, m.id AS pessoa_id, m.papel, o.organizador_id = $2 AS organiza
    FROM (${sql}) o JOIN pessoas m ON m.turma_id = o.turma_id AND m.usuario_id = $2`, [id, usuarioId]);
  if (!a) throw naoEncontrado(nome);
  const admin = a.papel === 'admin';
  return { turmaId: a.turma_id, bolaoId: a.bolao_id, pessoaId: a.pessoa_id, admin, gere: admin || a.organiza === true };
}

export function exigirAdmin(a: Acesso): Acesso {
  if (!a.admin) throw new Aviso('Só quem administra a turma pode fazer isso.', 403);
  return a;
}
export function exigirGestao(a: Acesso): Acesso {
  if (!a.gere) throw new Aviso('Só quem organiza este evento pode fazer isso.', 403);
  return a;
}
