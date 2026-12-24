import { mestreJoga, termos, type Jogo } from '../shared/jogos.ts';
import { descreverRegra, proximasDatas, SESSOES_FUTURAS, type Frequencia } from '../shared/sessoes.ts';
import { classificar, pontosDe, type Time } from '../shared/times.ts';
import { novoToken } from './auth.ts';
import { nomePublico } from './boloes.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { MESMO_TELEFONE } from './pelo-link.ts';
import { naoEncontrado } from './erros.ts';
import { anotar, lugarNaFila, type Resposta } from './eventos.ts';
import { convidar } from './presenca.ts';

/** Cria uma sessão com todos os jogadores da campanha. */
export async function criarSessao(q: Consulta, campanhaId: string, em: Date, prevista: boolean, autor: string): Promise<string> {
  const [e] = await q(`INSERT INTO eventos (modulo, token, titulo, em, local, mapa, organizador_id, campanha_id, previsto_em)
    SELECT 'jogo', $2, nome, $3::timestamptz, local, mapa, organizador_id, id, CASE WHEN $4::boolean THEN $3::timestamptz END FROM campanhas WHERE id = $1 RETURNING id`, [campanhaId, novoToken(), em, prevista]);
  await convidar(q, e!.id, (await q('SELECT pessoa_id FROM campanha_jogadores WHERE campanha_id = $1', [campanhaId])).map((j) => j.pessoa_id));
  const [k] = await q('SELECT jogo FROM campanhas WHERE id = $1', [campanhaId]);
  await anotar(q, e!.id, autor, `Marcou a ${termos(k!.jogo).encontro}.`);
  return e!.id;
}

/** Inclui na campanha e em todas as sessões que ainda vão acontecer. Quem já está é ignorado. */
export async function incluirNaCampanha(q: Consulta, campanhaId: string, pessoaIds: string[]) {
  const novos = (await q('SELECT id FROM pessoas WHERE id = ANY($1::uuid[]) AND id NOT IN (SELECT pessoa_id FROM campanha_jogadores WHERE campanha_id = $2)', [pessoaIds, campanhaId])).map((p) => p.id as string);
  if (!novos.length) return 0;
  await q('INSERT INTO campanha_jogadores (campanha_id, pessoa_id, token) SELECT $1, * FROM unnest($2::uuid[], $3::text[])', [campanhaId, novos, novos.map(novoToken)]);
  for (const e of await q(`SELECT id FROM eventos WHERE campanha_id = $1 AND status = 'marcado' AND em > now()`, [campanhaId])) await convidar(q, e.id, novos);
  return novos.length;
}

/** Mantém as próximas oito sessões criadas. Repetir a chamada não duplica nada. */
export async function completarSessoes(q: Consulta, campanhaId: string, autor: string) {
  const [k] = await q('SELECT * FROM campanhas WHERE id = $1 FOR UPDATE', [campanhaId]);
  if (!k || k.status !== 'ativa' || k.frequencia === 'avulsa') return;
  const sessoes = await q(`SELECT em, previsto_em, previsto_em IS NOT NULL AND status = 'marcado' AND em > now() AS futura FROM eventos WHERE campanha_id = $1`, [campanhaId]);
  const faltam = SESSOES_FUTURAS - sessoes.filter((s) => s.futura).length;
  if (faltam <= 0) return;
  // Uma data cancelada ou mudada continua ocupada pela sessão que nasceu nela, e não é criada de novo.
  const ocupadas = new Set(sessoes.flatMap((s) => (s.previsto_em ? [s.em, s.previsto_em] : [s.em])).map((d) => +new Date(d)));
  const agora = Date.now();
  const adiante = [...ocupadas].filter((d) => d > agora).length;
  const livres = proximasDatas(new Date(k.inicio), k.frequencia as Frequencia, new Date(agora), faltam + adiante).filter((d) => !ocupadas.has(+d));
  for (const d of livres.slice(0, faltam)) await criarSessao(q, campanhaId, d, true, autor);
}

/** Passa por todas as campanhas ativas. O servidor chama ao iniciar e algumas vezes por dia. */
export async function manterSessoes(db: Banco) {
  for (const k of await db.q(`SELECT id, turma_id FROM campanhas WHERE status = 'ativa' AND frequencia <> 'avulsa'`)) {
    // Uma campanha com problema não pode deixar as outras sem sessões.
    await db.turma(k.turma_id, (q) => completarSessoes(q, k.id, 'BORA')).catch((e) => console.error(`Sessões da campanha ${k.id} falharam:`, e));
  }
}

/** Sessão futura em que ninguém mexeu: sem resposta nem gasto, no horário previsto, com o nome e o local do jogo, sem recado nem resumo. */
export const INTOCADA = `campanha_id = $1 AND status = 'marcado' AND em > now() AND previsto_em = em AND resumo = '' AND recado = '' AND (titulo, local, mapa) = (SELECT nome, local, mapa FROM campanhas WHERE id = $1) AND NOT EXISTS (SELECT 1 FROM convidados c WHERE c.evento_id = eventos.id AND c.resposta IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM despesas d WHERE d.evento_id = eventos.id)`;

/** Tira da agenda o que ainda não aconteceu. Some a sessão em que ninguém mexeu; as outras ficam canceladas, com o motivo no histórico. */
export async function encerrarSessoes(q: Consulta, k: Linha, autor: string) {
  const t = termos(k.jogo);
  await q(`DELETE FROM eventos WHERE ${INTOCADA}`, [k.id]);
  for (const e of await q(`UPDATE eventos SET status = 'cancelado' WHERE campanha_id = $1 AND status = 'marcado' AND em > now() RETURNING id`, [k.id])) await anotar(q, e.id, autor, `Cancelou a ${t.encontro}, porque ${t.o} ${t.conjunto} foi encerrad${t.o}.`);
}
/** Devolve à agenda, com as respostas, as que o encerramento cancelou. As que alguém cancelou antes ("Cancelou o evento. Motivo") não voltam. */
export async function remarcarSessoes(q: Consulta, k: Linha, autor: string) {
  const t = termos(k.jogo);
  const voltaram = await q(`UPDATE eventos SET status = 'marcado' WHERE campanha_id = $1 AND status = 'cancelado' AND em > now()
    AND (SELECT h.texto FROM historico_eventos h WHERE h.evento_id = eventos.id AND h.texto LIKE 'Cancelou%' ORDER BY h.id DESC LIMIT 1) LIKE 'Cancelou a %' RETURNING id`, [k.id]);
  for (const e of voltaram) await anotar(q, e.id, autor, `Remarcou a ${t.encontro}, porque ${t.o} ${t.conjunto} foi reabert${t.o}.`);
}

export async function carregarCampanha(q: Consulta, id: string, minhaPessoaId: string | null = null) {
  const [k] = await q(`SELECT k.*, t.nome AS turma, m.nome AS mestre, o.nome AS organizador FROM campanhas k JOIN turmas t ON t.id = k.turma_id JOIN pessoas m ON m.id = k.mestre_id
    LEFT JOIN pessoas o ON o.turma_id = k.turma_id AND o.usuario_id = k.organizador_id WHERE k.id = $1`, [id]);
  if (!k) throw naoEncontrado('Grupo de jogo');
  const jogo = k.jogo as Jogo;
  const jogadores = await q(`SELECT j.id, j.pessoa_id, j.token, j.personagem, p.nome, p.telefone, p.pelo_link, ${MESMO_TELEFONE} FROM campanha_jogadores j JOIN pessoas p ON p.id = j.pessoa_id WHERE j.campanha_id = $1 ORDER BY lower(p.nome)`, [id]);
  const sessoes = await q(`SELECT e.id, e.em, e.local, e.mapa, e.recado, e.status, e.resumo, e.token, e.previsto_em IS NOT NULL AND e.previsto_em <> e.em AS mudada,
      (SELECT coalesce(json_agg(json_build_object('pessoaId', c.pessoa_id, 'nome', p.nome, 'resposta', c.resposta, 'em', c.vou_em) ORDER BY lower(p.nome)), '[]') FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.evento_id = e.id) AS presencas,
      e.times, (SELECT coalesce(sum(d.valor), 0) FROM despesas d WHERE d.evento_id = e.id)::int AS gastos
    FROM eventos e WHERE e.campanha_id = $1 ORDER BY e.em`, [id]);
  const tabela = classificar(sessoes.filter((s) => s.status !== 'cancelado' && s.times).map((s) => s.times as Time[]));
  const nomes = tabela.size ? await q('SELECT id, nome FROM pessoas WHERE id = ANY($1::uuid[])', [[...tabela.keys()]]) : [];
  return {
    minhaPessoaId, id: k.id as string, turmaId: k.turma_id as string, turma: k.turma as string, nome: k.nome as string, jogo, sistema: k.sistema as string, local: k.local as string, mapa: k.mapa as string, recado: k.recado as string,
    mestreId: k.mestre_id as string, mestre: k.mestre as string, organizador: k.organizador as string | null, inicio: k.inicio as Date, frequencia: k.frequencia as Frequencia,
    regra: descreverRegra(new Date(k.inicio), k.frequencia), minimo: k.minimo as number, maximo: k.maximo as number, status: k.status as 'ativa' | 'encerrada',
    /** Link geral, criado na primeira vez que alguém compartilha. */
    token: k.token as string | null, aceitaDeFora: k.aceita_de_fora as boolean | null,
    jogadores: jogadores.map((j) => ({ id: j.id as string, pessoaId: j.pessoa_id as string, token: j.token as string, nome: j.nome as string, telefone: j.telefone as string, personagem: j.personagem as string, mestre: j.pessoa_id === k.mestre_id, peloLink: j.pelo_link as boolean, mesmoTelefone: j.mesmo_telefone as string | null })),
    /** Soma das partidas com placar. Quem saiu da turma não aparece. */
    ranking: nomes.map((p) => ({ nome: p.nome as string, ...tabela.get(p.id)! })).sort((a, b) => pontosDe(b) - pontosDe(a) || b.vitorias - a.vitorias || a.jogos - b.jogos || a.nome.localeCompare(b.nome)),
    sessoes: sessoes.map((s) => {
      const lista = s.presencas as { pessoaId: string; nome: string; resposta: Resposta | null; em: string | null }[];
      const fila = lugarNaFila(lista.filter((p) => p.resposta === 'vou' && (mestreJoga(jogo) || p.pessoaId !== k.mestre_id)).map((p) => ({ id: p.pessoaId, em: p.em })), k.maximo);
      const presencas = lista.map(({ em: _, ...p }) => ({ ...p, espera: fila.get(p.pessoaId) ?? null }));
      return {
        id: s.id as string, em: s.em as Date, local: s.local as string, mapa: s.mapa as string, recado: s.recado as string, status: s.status as 'marcado' | 'encerrado' | 'cancelado', resumo: s.resumo as string,
        mudada: s.mudada as boolean, passou: +new Date(s.em) < Date.now(), presencas,
        jogadoresVao: presencas.filter((p) => p.resposta === 'vou' && !p.espera && (mestreJoga(jogo) || p.pessoaId !== k.mestre_id)).length, naFila: fila.size, gastos: s.gastos as number,
        times: ((s.times ?? []) as Time[]).map((t) => ({ pontos: t.pontos, nomes: presencas.filter((p) => t.ids.includes(p.pessoaId)).map((p) => p.nome) })),
        mestreVai: presencas.find((p) => p.pessoaId === k.mestre_id)?.resposta ?? null,
      };
    }),
  };
}
export type CampanhaCompleta = Awaited<ReturnType<typeof carregarCampanha>>;

/** O link e o dinheiro da pessoa em cada data. */
export const minhasDatas = async (q: Consulta, campanhaId: string, pessoaId: string) => new Map((await q(`SELECT c.evento_id AS id, c.token,
    (SELECT coalesce(sum(g.valor), 0) FROM pagamentos g WHERE g.de_id = c.id AND g.situacao = 'pendente')::int AS devo, (SELECT count(*) FROM pagamentos g WHERE g.para_id = c.id AND g.situacao = 'em_analise') AS conferir
  FROM convidados c JOIN eventos e ON e.id = c.evento_id WHERE e.campanha_id = $1 AND c.pessoa_id = $2`, [campanhaId, pessoaId])).map((c) => [c.id as string, { token: c.token as string, devo: c.devo as number, conferir: c.conferir as number }]));

/** Página do jogador: um link só para todas as sessões da campanha. */
export function visaoJogador(k: CampanhaCompleta, jogadorId: string, minhas: Awaited<ReturnType<typeof minhasDatas>>) {
  const eu = k.jogadores.find((j) => j.id === jogadorId)!;
  return {
    turma: k.turma, nome: k.nome, jogo: k.jogo, sistema: k.sistema, local: k.local, mapa: k.mapa, recado: k.recado, mestre: nomePublico(k.mestre), regra: k.regra, minimo: k.minimo, maximo: k.maximo, status: k.status,
    ranking: k.ranking.map((r) => ({ ...r, nome: nomePublico(r.nome) })),
    eu: { nome: eu.nome, personagem: eu.personagem, mestre: eu.mestre },
    jogadores: k.jogadores.map((j) => ({ nome: nomePublico(j.nome), personagem: j.personagem, mestre: j.mestre })),
    sessoes: k.sessoes.filter((s) => !s.passou || s.status !== 'cancelado').map(({ presencas, ...s }) => ({
      ...s, minha: presencas.find((p) => p.pessoaId === eu.pessoaId)?.resposta ?? null, convidado: presencas.some((p) => p.pessoaId === eu.pessoaId), espera: presencas.find((p) => p.pessoaId === eu.pessoaId)?.espera ?? null,
      vao: presencas.filter((p) => p.resposta === 'vou' && !p.espera).map((p) => nomePublico(p.nome)), fila: presencas.filter((p) => p.espera).sort((a, b) => a.espera! - b.espera!).map((p) => nomePublico(p.nome)),
      times: s.times.map((t) => ({ pontos: t.pontos, nomes: t.nomes.map(nomePublico) })), minhas: minhas.get(s.id) ?? null,
    })),
  };
}
export type PaginaDoJogador = ReturnType<typeof visaoJogador>;
