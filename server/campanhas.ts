import { mestreJoga, termos, type Jogo } from '../shared/jogos.ts';
import { descreverRegra, proximasDatas, SESSOES_FUTURAS, type Frequencia } from '../shared/sessoes.ts';
import { novoToken } from './auth.ts';
import { nomePublico } from './boloes.ts';
import type { Banco, Consulta } from './db.ts';
import { MESMO_TELEFONE } from './pelo-link.ts';
import { naoEncontrado } from './erros.ts';
import { anotar, type Resposta } from './eventos.ts';

/** Cria uma sessão com todos os jogadores da campanha. */
export async function criarSessao(q: Consulta, campanhaId: string, em: Date, prevista: boolean, autor: string): Promise<string> {
  const [e] = await q(`INSERT INTO eventos (modulo, token, titulo, em, local, mapa, organizador_id, campanha_id, previsto_em)
    SELECT 'jogo', $2, nome, $3::timestamptz, local, mapa, organizador_id, id, CASE WHEN $4::boolean THEN $3::timestamptz END FROM campanhas WHERE id = $1 RETURNING id`, [campanhaId, novoToken(), em, prevista]);
  for (const j of await q('SELECT pessoa_id FROM campanha_jogadores WHERE campanha_id = $1', [campanhaId])) {
    await q('INSERT INTO convidados (evento_id, pessoa_id, token) VALUES ($1, $2, $3)', [e!.id, j.pessoa_id, novoToken()]);
  }
  const [k] = await q('SELECT jogo FROM campanhas WHERE id = $1', [campanhaId]);
  await anotar(q, e!.id, autor, `Marcou a ${termos(k!.jogo).encontro}.`);
  return e!.id;
}

/** Inclui na campanha e em todas as sessões que ainda vão acontecer. Quem já está é ignorado. */
export async function incluirNaCampanha(q: Consulta, campanhaId: string, pessoaIds: string[]) {
  const pessoas = await q('SELECT id FROM pessoas WHERE id = ANY($1::uuid[]) AND id NOT IN (SELECT pessoa_id FROM campanha_jogadores WHERE campanha_id = $2)', [pessoaIds, campanhaId]);
  for (const p of pessoas) {
    await q('INSERT INTO campanha_jogadores (campanha_id, pessoa_id, token) VALUES ($1, $2, $3)', [campanhaId, p.id, novoToken()]);
    for (const e of await q(`SELECT id FROM eventos WHERE campanha_id = $1 AND status = 'marcado' AND em > now()`, [campanhaId])) {
      await q('INSERT INTO convidados (evento_id, pessoa_id, token) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [e.id, p.id, novoToken()]);
    }
  }
  return pessoas.length;
}

/** Mantém as próximas oito sessões criadas. Repetir a chamada não duplica nada. */
export async function completarSessoes(q: Consulta, campanhaId: string, autor: string) {
  const [k] = await q('SELECT * FROM campanhas WHERE id = $1 FOR UPDATE', [campanhaId]);
  if (!k || k.status !== 'ativa' || k.frequencia === 'avulsa') return;
  const [s] = await q(`SELECT count(*) FILTER (WHERE status = 'marcado' AND em > now()) AS futuras, max(previsto_em) AS ultima FROM eventos WHERE campanha_id = $1 AND previsto_em IS NOT NULL`, [campanhaId]);
  const faltam = SESSOES_FUTURAS - s!.futuras;
  if (faltam <= 0) return;
  const depois = new Date(Math.max(Date.now(), s!.ultima ? +new Date(s!.ultima) : 0));
  const ocupadas = new Set((await q('SELECT em FROM eventos WHERE campanha_id = $1', [campanhaId])).map((e) => +new Date(e.em)));
  for (const d of proximasDatas(new Date(k.inicio), k.frequencia as Frequencia, depois, faltam)) if (!ocupadas.has(+d)) await criarSessao(q, campanhaId, d, true, autor);
}

/** Passa por todas as campanhas ativas. O servidor chama ao iniciar e algumas vezes por dia. */
export async function manterSessoes(db: Banco) {
  for (const k of await db.q(`SELECT id, turma_id FROM campanhas WHERE status = 'ativa' AND frequencia <> 'avulsa'`)) {
    // Uma campanha com problema não pode deixar as outras sem sessões.
    await db.turma(k.turma_id, (q) => completarSessoes(q, k.id, 'BORA')).catch((e) => console.error(`Sessões da campanha ${k.id} falharam:`, e));
  }
}

/** Sessão futura em que ninguém mexeu: sem resposta, no horário previsto, sem recado nem resumo. */
export const INTOCADA = `campanha_id = $1 AND status = 'marcado' AND em > now() AND previsto_em = em AND resumo = '' AND recado = '' AND NOT EXISTS (SELECT 1 FROM convidados c WHERE c.evento_id = eventos.id AND c.resposta IS NOT NULL)`;

export async function carregarCampanha(q: Consulta, id: string, minhaPessoaId: string | null = null) {
  const [k] = await q(`SELECT k.*, t.nome AS turma, m.nome AS mestre, o.nome AS organizador FROM campanhas k JOIN turmas t ON t.id = k.turma_id JOIN pessoas m ON m.id = k.mestre_id
    LEFT JOIN pessoas o ON o.turma_id = k.turma_id AND o.usuario_id = k.organizador_id WHERE k.id = $1`, [id]);
  if (!k) throw naoEncontrado('Grupo de jogo');
  const jogo = k.jogo as Jogo;
  const jogadores = await q(`SELECT j.id, j.pessoa_id, j.token, j.personagem, p.nome, p.telefone, p.pelo_link, ${MESMO_TELEFONE} FROM campanha_jogadores j JOIN pessoas p ON p.id = j.pessoa_id WHERE j.campanha_id = $1 ORDER BY lower(p.nome)`, [id]);
  const sessoes = await q(`SELECT e.id, e.em, e.local, e.mapa, e.recado, e.status, e.resumo, e.token, e.previsto_em IS NOT NULL AND e.previsto_em <> e.em AS mudada,
      (SELECT coalesce(json_agg(json_build_object('pessoaId', c.pessoa_id, 'nome', p.nome, 'resposta', c.resposta) ORDER BY lower(p.nome)), '[]') FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.evento_id = e.id) AS presencas
    FROM eventos e WHERE e.campanha_id = $1 ORDER BY e.em`, [id]);
  return {
    minhaPessoaId, id: k.id as string, turmaId: k.turma_id as string, turma: k.turma as string, nome: k.nome as string, jogo, sistema: k.sistema as string, local: k.local as string, mapa: k.mapa as string, recado: k.recado as string,
    mestreId: k.mestre_id as string, mestre: k.mestre as string, organizador: k.organizador as string | null, inicio: k.inicio as Date, frequencia: k.frequencia as Frequencia,
    regra: descreverRegra(new Date(k.inicio), k.frequencia), minimo: k.minimo as number, status: k.status as 'ativa' | 'encerrada',
    /** Link geral, criado na primeira vez que alguém compartilha. */
    token: k.token as string | null, aceitaDeFora: k.aceita_de_fora as boolean | null,
    jogadores: jogadores.map((j) => ({ id: j.id as string, pessoaId: j.pessoa_id as string, token: j.token as string, nome: j.nome as string, telefone: j.telefone as string, personagem: j.personagem as string, mestre: j.pessoa_id === k.mestre_id, peloLink: j.pelo_link as boolean, mesmoTelefone: j.mesmo_telefone as string | null })),
    sessoes: sessoes.map((s) => {
      const presencas = s.presencas as { pessoaId: string; nome: string; resposta: Resposta | null }[];
      return {
        id: s.id as string, em: s.em as Date, local: s.local as string, mapa: s.mapa as string, recado: s.recado as string, status: s.status as 'marcado' | 'encerrado' | 'cancelado', resumo: s.resumo as string,
        mudada: s.mudada as boolean, passou: +new Date(s.em) < Date.now(), presencas,
        jogadoresVao: presencas.filter((p) => p.resposta === 'vou' && (mestreJoga(jogo) || p.pessoaId !== k.mestre_id)).length,
        mestreVai: presencas.find((p) => p.pessoaId === k.mestre_id)?.resposta ?? null,
      };
    }),
  };
}
export type CampanhaCompleta = Awaited<ReturnType<typeof carregarCampanha>>;

/** Página do jogador: um link só para todas as sessões da campanha. */
export function visaoJogador(k: CampanhaCompleta, jogadorId: string) {
  const eu = k.jogadores.find((j) => j.id === jogadorId)!;
  return {
    turma: k.turma, nome: k.nome, jogo: k.jogo, sistema: k.sistema, local: k.local, mapa: k.mapa, recado: k.recado, mestre: nomePublico(k.mestre), regra: k.regra, minimo: k.minimo, status: k.status,
    eu: { nome: eu.nome, personagem: eu.personagem, mestre: eu.mestre },
    jogadores: k.jogadores.map((j) => ({ nome: nomePublico(j.nome), personagem: j.personagem, mestre: j.mestre })),
    sessoes: k.sessoes.filter((s) => !s.passou || s.status !== 'cancelado').map(({ presencas, ...s }) => ({
      ...s, minha: presencas.find((p) => p.pessoaId === eu.pessoaId)?.resposta ?? null, convidado: presencas.some((p) => p.pessoaId === eu.pessoaId),
      vao: presencas.filter((p) => p.resposta === 'vou').map((p) => nomePublico(p.nome)),
    })),
  };
}
export type PaginaDoJogador = ReturnType<typeof visaoJogador>;
