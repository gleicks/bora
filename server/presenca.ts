import type { Consulta, Linha } from './db.ts';
import { novoToken } from './auth.ts';
import { nomePublico } from './boloes.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import type { Time } from '../shared/times.ts';
import { avisar } from './avisos.ts';
import { anotar, comFila, dataHora, type Resposta } from './eventos.ts';
import { limparDeFora } from './pelo-link.ts';
import { refazerSorteio } from './sorteio.ts';

export interface CorpoPresenca { resposta: Resposta; adultos?: number; criancas?: number; semCarne?: number; semAlcool?: number }
const DIZ: Record<Resposta, string> = { vou: 'vai', talvez: 'talvez vá', nao: 'não vai' };
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Registra a presença. `propria` é falso quando quem gere responde no lugar da pessoa. */
export const responder = (q: Consulta, chave: Buffer, evento: Linha, convidadoId: string, c: CorpoPresenca, autor: string, propria: boolean) => comFila(q, [evento], () => gravarResposta(q, chave, evento, convidadoId, c, autor, propria));
async function gravarResposta(q: Consulta, chave: Buffer, evento: Linha, convidadoId: string, c: CorpoPresenca, autor: string, propria: boolean) {
  const [antes] = await q('SELECT c.*, p.nome FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.id = $1 AND c.evento_id = $2', [convidadoId, evento.id]);
  if (!antes) throw naoEncontrado('Convidado');
  if (evento.modulo === 'vaquinha') throw new Aviso('A vaquinha não tem lista de presença.', 409);
  if (evento.contas_em) throw new Aviso('As contas já foram fechadas com as presenças atuais. Peça ao organizador para reabrir.', 409);
  if (propria && evento.responder_ate && new Date(evento.responder_ate) < new Date()) throw new Aviso('O prazo para responder terminou. Fale com o organizador.', 409);
  // Depois do evento, mudar a própria resposta seria um jeito de sair da conta.
  if (propria && new Date(evento.em) < new Date()) throw new Aviso('O evento já começou. Para mudar a resposta, fale com o organizador.', 409);
  if (evento.sorteio_em && c.resposta === 'vou' && !antes.tirou) throw new Aviso('O sorteio já foi feito sem esta pessoa. Para ela entrar, desfaça o sorteio, confirme a presença e sorteie de novo.', 409);
  const vai = c.resposta !== 'nao';
  const leva = vai && ['churrasco', 'almoco', 'festa'].includes(evento.modulo);
  const adultos = leva ? c.adultos ?? antes.adultos : 0;
  const criancas = leva ? c.criancas ?? antes.criancas : 0;
  const total = 1 + adultos + criancas;
  // A hora do "vou" decide a vaga. Confirmar de novo não faz perder o lugar.
  await q(`UPDATE convidados SET resposta = $2, adultos = $3, criancas = $4, sem_carne = $5, sem_alcool = $6, vou_em = CASE WHEN $2 = 'vou' THEN CASE WHEN resposta = 'vou' THEN vou_em ELSE clock_timestamp() END END WHERE id = $1`,
    [antes.id, c.resposta, adultos, criancas, leva ? Math.min(c.semCarne ?? antes.sem_carne, total) : 0, leva ? Math.min(c.semAlcool ?? antes.sem_alcool, 1 + adultos) : 0]);
  if (antes.resposta !== c.resposta || antes.adultos !== adultos || antes.criancas !== criancas) {
    const com = [adultos && plural(adultos, 'adulto', 'adultos'), criancas && plural(criancas, 'criança', 'crianças')].filter(Boolean).join(' e ');
    await anotar(q, evento.id, autor, `${nomePublico(antes.nome)} ${DIZ[c.resposta]}${com ? `, com mais ${com}` : ''}.`);
  }
  if (!vai) {
    // Outra pessoa vai usar outra receita, então o que o prato contém também sai.
    const soltos = await q('UPDATE itens SET responsavel_id = NULL, contem = NULL WHERE responsavel_id = $1 RETURNING nome', [antes.id]);
    if (soltos.length) await anotar(q, evento.id, autor, `Ficou sem responsável: ${soltos.map((i) => i.nome).join(', ')}.`);
  }
  const times = (evento.times ?? []) as Time[];
  if (c.resposta !== 'vou' && times.some((t) => t.ids.includes(antes.pessoa_id)) && times.every((t) => t.pontos === null)) {
    await q('UPDATE eventos SET times = $2 WHERE id = $1', [evento.id, JSON.stringify(times.map((t) => ({ ...t, ids: t.ids.filter((id) => id !== antes.pessoa_id) })))]);
  }
  if (antes.tirou && c.resposta !== 'vou') await refazerSorteio(q, chave, evento, autor);
}

/** Grava todos os convites de uma vez, cada um com o seu link. Quem já está é ignorado. */
export const convidar = (q: Consulta, eventoId: string, pessoaIds: string[], aniversarianteId: string | null = null) => q(`INSERT INTO convidados (evento_id, pessoa_id, token, divide, resposta)
  SELECT $1, x.id, x.token, x.id IS DISTINCT FROM $4::uuid, CASE WHEN x.id = $4::uuid THEN 'vou' END FROM unnest($2::uuid[], $3::text[]) AS x(id, token) ON CONFLICT DO NOTHING`,
  [eventoId, pessoaIds, pessoaIds.map(novoToken), aniversarianteId]);

/** Convida pessoas da turma. Quem já está no evento é ignorado. O aniversariante nunca entra na vaquinha dele. */
export async function convidarPessoas(q: Consulta, evento: Linha, pessoaIds: string[] | 'ativas', autor: string, menos: string | null = null): Promise<number> {
  const pessoas = await q(`SELECT id, nome FROM pessoas WHERE ${pessoaIds === 'ativas' ? 'ativo AND $1::uuid[] IS NULL' : 'id = ANY($1::uuid[])'}
    AND id NOT IN (SELECT pessoa_id FROM convidados WHERE evento_id = $2) AND ($3::uuid IS NULL OR id <> $3)`,
    [pessoaIds === 'ativas' ? null : pessoaIds, evento.id, evento.modulo === 'vaquinha' ? evento.homenageado_id : null]);
  // O aniversariante vem na própria festa sem dividir a conta. Quem organiza pode mudar.
  await convidar(q, evento.id, pessoas.map((p) => p.id), evento.modulo === 'festa' ? evento.homenageado_id : null);
  if (pessoas.length) await anotar(q, evento.id, autor, `Convidou ${pessoas.length > 5 ? plural(pessoas.length, 'pessoa', 'pessoas') : pessoas.map((p) => nomePublico(p.nome)).join(', ')}.`);
  await avisar(q, pessoas.map((p) => p.id), {
    evento: evento.id, chave: `convite:${evento.id}`, titulo: evento.titulo,
    texto: evento.modulo === 'vaquinha' ? `${nomePublico(autor)} chamou você para a vaquinha.` : `${nomePublico(autor)} convidou você: ${dataHora(evento.em)}. Você vai?`,
  }, menos);
  return pessoas.length;
}

export async function removerConvidado(q: Consulta, chave: Buffer, evento: Linha, id: string, autor: string) {
  const [c] = await q('SELECT c.tirou, c.pessoa_id, p.nome FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.id = $1', [id]);
  if (!c) throw naoEncontrado('Convidado');
  const vaquinha = evento.modulo === 'vaquinha';
  // Na vaquinha ninguém depende da parte do outro: a contribuição sai junto, com o comprovante, e o total diminui.
  const contribuiu = vaquinha && (await q('DELETE FROM pagamentos WHERE de_id = $1 RETURNING situacao', [id])).some((p) => p.situacao !== 'pendente');
  const [uso] = await q(`SELECT 1 FROM despesas WHERE convidado_id = $1 UNION ALL SELECT 1 FROM pagamentos WHERE de_id = $1 OR para_id = $1 LIMIT 1`, [id]);
  if (uso) throw new Aviso('Esta pessoa tem despesas ou pagamentos neste evento. Marque que ela não vai, em vez de remover.', 409);
  await q('DELETE FROM convidados WHERE id = $1', [id]);
  await anotar(q, evento.id, autor, `Removeu ${nomePublico(c.nome)} do evento${contribuiu ? ', com a contribuição' : ''}.`);
  if (contribuiu) await avisar(q, [c.pessoa_id], { evento: evento.id, chave: `removido:${id}`, titulo: evento.titulo, texto: 'Quem organiza tirou você da vaquinha. Se você já pagou, combine a devolução.' });
  if (c.tirou) await refazerSorteio(q, chave, evento, autor);
  await limparDeFora(q);
}

/** Impede apagar da turma quem aparece em algum bolão, evento, jogo ou enquete. */
export const temRegistros = async (q: Consulta, pessoaId: string) => (await q(`SELECT 1 FROM participacoes WHERE pessoa_id = $1 UNION ALL SELECT 1 FROM convidados WHERE pessoa_id = $1
  UNION ALL SELECT 1 FROM campanha_jogadores WHERE pessoa_id = $1 UNION ALL SELECT 1 FROM enquete_votantes WHERE pessoa_id = $1 UNION ALL SELECT 1 FROM eventos WHERE homenageado_id = $1 UNION ALL SELECT 1 FROM campanhas WHERE mestre_id = $1 LIMIT 1`, [pessoaId])).length > 0;
