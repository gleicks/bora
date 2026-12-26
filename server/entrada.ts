import { MAX_COTAS } from '../shared/entrada.ts';
import { novoToken } from './auth.ts';
import { nomePublico, registrar } from './boloes.ts';
import { incluirNaCampanha } from './campanhas.ts';
import type { Consulta, Linha } from './db.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import { anotar } from './eventos.ts';
import { limparDeFora } from './pelo-link.ts';
import { nomeLimpo, telefoneLimpo } from './rotas-turmas.ts';

/** Onde a pessoa entra: no jogo inteiro, e não em uma data dele. */
export type TipoEntrada = 'bolao' | 'evento' | 'campanha';
export interface Onde { tipo: TipoEntrada; id: string }

const TABELAS = {
  bolao: { nome: 'Bolão', tabela: 'boloes', filha: 'participacoes', chave: 'bolao_id', pagina: 'p' },
  evento: { nome: 'Evento', tabela: 'eventos', filha: 'convidados', chave: 'evento_id', pagina: 'v' },
  campanha: { nome: 'Grupo de jogo', tabela: 'campanhas', filha: 'campanha_jogadores', chave: 'campanha_id', pagina: 'm' },
} as const;
/** Um robô com o link não enche a turma. */
const MAX_DE_FORA = 200;

/** O que o link geral diz sobre entrar. */
export interface Entrada {
  /** Por que ninguém mais entra, ou null enquanto dá. */
  fechada: string | null;
  /** Aceita quem não é da turma. */
  deFora: boolean;
  /** Primeiro nome de quem está com a conta aberta e é da turma. */
  membro: string | null;
  /** Página pessoal de quem está com a conta aberta e já participa. */
  meuLink: string | null;
}

export const passou = (d: Date | null) => d !== null && +new Date(d) < Date.now();
function porQueFechou(tipo: TipoEntrada, l: Linha): string | null {
  if (l.status === 'cancelado') return tipo === 'bolao' ? 'Este bolão foi cancelado.' : 'Este evento foi cancelado.';
  if (tipo === 'campanha') return l.status === 'ativa' ? null : 'Este grupo de jogo foi encerrado.';
  if (tipo === 'bolao') return l.status !== 'aberto' ? 'Este bolão já fechou e não aceita mais participantes.' : passou(l.pagar_ate) || passou(l.sorteio_em) ? 'O prazo para entrar neste bolão terminou.' : null;
  if (l.status !== 'marcado' || passou(l.em)) return 'Este evento já aconteceu ou foi encerrado.';
  if (passou(l.responder_ate)) return 'O prazo para entrar neste evento terminou.';
  if (l.sorteio_em) return 'O sorteio já foi feito, e ninguém mais entra.';
  return l.contas_em ? 'As contas já foram fechadas, e ninguém mais entra.' : null;
}

/** O cadastro de quem está com a conta aberta. Dentro de db.turma, só existe um por conta. */
const cadastroDe = async (q: Consulta, usuarioId?: string) => (usuarioId ? (await q('SELECT id, nome FROM pessoas WHERE usuario_id = $1', [usuarioId]))[0] : undefined);
async function paginaDe(q: Consulta, { tipo, id }: Onde, pessoaId: string): Promise<string | null> {
  const t = TABELAS[tipo];
  const [x] = await q(`SELECT token FROM ${t.filha} WHERE ${t.chave} = $1 AND pessoa_id = $2`, [id, pessoaId]);
  return x ? `/${t.pagina}/${x.token}` : null;
}

/** Usar dentro de db.turma. */
export async function verEntrada(q: Consulta, onde: Onde, usuarioId?: string): Promise<Entrada> {
  const [l] = await q(`SELECT * FROM ${TABELAS[onde.tipo].tabela} WHERE id = $1`, [onde.id]);
  if (!l) throw naoEncontrado(TABELAS[onde.tipo].nome);
  const eu = await cadastroDe(q, usuarioId);
  return { fechada: porQueFechou(onde.tipo, l), deFora: l.aceita_de_fora === true, membro: eu ? eu.nome.split(' ')[0] : null, meuLink: eu ? await paginaDe(q, onde, eu.id) : null };
}

/** Evento de um link geral. O link do jogo abre na próxima data. */
export async function acharEvento(q: Consulta, token: string): Promise<{ id: string; turmaId: string; modulo: string; onde: Onde } | null> {
  const [e] = await q(`SELECT e.id, e.turma_id, e.modulo, e.campanha_id FROM eventos e LEFT JOIN campanhas k ON k.id = e.campanha_id WHERE e.token = $1 OR k.token = $1
    ORDER BY e.token = $1 DESC, (e.status = 'marcado' AND e.em > now()) DESC, abs(extract(epoch FROM e.em - now())) LIMIT 1`, [token]);
  return e ? { id: e.id, turmaId: e.turma_id, modulo: e.modulo, onde: e.campanha_id ? { tipo: 'campanha', id: e.campanha_id } : { tipo: 'evento', id: e.id } } : null;
}

export interface CorpoEntrada { nome?: string; telefone?: string; cotas?: number }

/** Põe a pessoa no evento e devolve a página dela. Membro entra com o próprio cadastro; quem é de fora ganha um que só vale aqui. */
export async function entrarPeloLink(q: Consulta, onde: Onde, c: CorpoEntrada, usuarioId?: string): Promise<string> {
  const t = TABELAS[onde.tipo];
  const [l] = await q(`SELECT * FROM ${t.tabela} WHERE id = $1 FOR UPDATE`, [onde.id]);
  if (!l) throw naoEncontrado(t.nome);
  const eu = await cadastroDe(q, usuarioId);
  // Dois toques seguidos levam à mesma página.
  const minha = eu && await paginaDe(q, onde, eu.id);
  if (minha) return minha;
  const motivo = porQueFechou(onde.tipo, l);
  if (motivo) throw new Aviso(motivo, 409);
  const pessoa = eu ?? await cadastrarDeFora(q, onde, l, c);
  const autor = nomePublico(pessoa.nome);
  if (onde.tipo === 'campanha') await incluirNaCampanha(q, onde.id, [pessoa.id]);
  else if (onde.tipo === 'bolao') {
    const cotas = c.cotas ?? 1;
    await q('INSERT INTO participacoes (bolao_id, pessoa_id, token, cotas) VALUES ($1, $2, $3, $4)', [onde.id, pessoa.id, novoToken(), cotas]);
    await registrar(q, onde.id, autor, `Entrou no bolão${eu ? '' : ' pelo link'}, com ${cotas} ${cotas === 1 ? 'cota' : 'cotas'}.`);
  } else {
    // O aniversariante vem na própria festa sem dividir a conta.
    await q(`INSERT INTO convidados (evento_id, pessoa_id, token, divide, resposta) VALUES ($1, $2, $3, $4, 'vou')`, [onde.id, pessoa.id, novoToken(), pessoa.id !== l.homenageado_id]);
    await anotar(q, onde.id, autor, `Entrou no evento${eu ? '' : ' pelo link'} e vai.`);
  }
  return (await paginaDe(q, onde, pessoa.id))!;
}

async function cadastrarDeFora(q: Consulta, onde: Onde, l: Linha, c: CorpoEntrada): Promise<{ id: string; nome: string }> {
  if (!l.aceita_de_fora) throw new Aviso('Só quem é da turma pode entrar. Se você tem conta, entre com ela. Se não, fale com quem organiza.', 403);
  const nome = nomeLimpo(c.nome ?? '');
  const telefone = telefoneLimpo(c.telefone);
  if (!telefone) throw new Aviso('Informe o seu WhatsApp com DDD, como 43 99999-0000.');
  const t = TABELAS[onde.tipo];
  const [n] = await q(`SELECT count(*) AS n FROM ${t.filha} x JOIN pessoas p ON p.id = x.pessoa_id WHERE x.${t.chave} = $1 AND p.pelo_link`, [onde.id]);
  if (n!.n >= MAX_DE_FORA) throw new Aviso('Muita gente já entrou por este link. Fale com quem organiza.', 409);
  // Um contato com o mesmo WhatsApp não é ligado sozinho: qualquer um poderia digitar o número dele. Quem organiza recebe um aviso.
  const [p] = await q('INSERT INTO pessoas (turma_id, nome, telefone, ativo, pelo_link) VALUES ($1, $2, $3, false, true) RETURNING id, nome', [l.turma_id, nome, telefone]);
  return p as { id: string; nome: string };
}

/** Enquanto não pagou e o prazo não acabou, a pessoa muda as próprias cotas ou sai. */
export const podeMudar = (b: { status: string; pagarAte: Date; sorteioEm: Date }, p: { pagamento: string; comprovantes: unknown[] }) =>
  b.status === 'aberto' && !passou(b.pagarAte) && !passou(b.sorteioEm) && p.pagamento === 'pendente' && !p.comprovantes.length;

/** Muda as cotas da própria pessoa. Com `cotas` nulo, ela sai do bolão. */
export async function mudarMinhaParte(q: Consulta, bolaoId: string, id: string, cotas: number | null) {
  const [b] = await q('SELECT status, pagar_ate, sorteio_em FROM boloes WHERE id = $1 FOR UPDATE', [bolaoId]);
  const [p] = await q(`SELECT pa.pagamento, pa.cotas, pe.nome, (SELECT count(*) FROM arquivos a WHERE a.participacao_id = pa.id)::int AS enviados
    FROM participacoes pa JOIN pessoas pe ON pe.id = pa.pessoa_id WHERE pa.id = $1`, [id]);
  if (!b || !p) throw naoEncontrado('Participante');
  if (!podeMudar({ status: b.status, pagarAte: b.pagar_ate, sorteioEm: b.sorteio_em }, { pagamento: p.pagamento, comprovantes: Array(p.enviados) })) throw new Aviso('Sua parte não pode mais ser mudada por aqui. Fale com quem organiza.', 409);
  const autor = nomePublico(p.nome);
  if (cotas === null) {
    await q('DELETE FROM participacoes WHERE id = $1', [id]);
    await registrar(q, bolaoId, autor, 'Saiu do bolão antes de pagar.');
    return limparDeFora(q);
  }
  // Quem organiza pode ter dado mais cotas que o limite. Diminuir continua valendo.
  if (cotas > Math.max(MAX_COTAS, p.cotas)) throw new Aviso(`Por aqui dá para escolher até ${MAX_COTAS} cotas. Para mais, fale com quem organiza.`);
  if (cotas === p.cotas) return;
  await q('UPDATE participacoes SET cotas = $2 WHERE id = $1', [id, cotas]);
  await registrar(q, bolaoId, autor, `Mudou de ${p.cotas} para ${cotas} ${cotas === 1 ? 'cota' : 'cotas'}.`);
}
