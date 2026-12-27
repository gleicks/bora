import { gravarAnexo, gravarArquivo } from './arquivos.ts';
import { avisar, quemOrganiza } from './avisos.ts';
import { marcaTardia, nomePublico, registrar, type BolaoCompleto } from './boloes.ts';
import type { Consulta, Linha } from './db.ts';
import { passou } from './entrada.ts';
import { ajustarPedidos, pedirDevolucao } from './devolucoes.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import { anotar, reais } from './eventos.ts';

/** Onde está o pedido, já travado. */
export interface Onde { tipo: 'bolao' | 'evento'; linha: Linha }
export type AcaoPedido = 'aprovar' | 'recusar' | 'desfazer';
export interface CorpoPedido { acao: AcaoPedido; motivo?: string }
export const camposPedido = {
  type: 'object', required: ['acao'], additionalProperties: false,
  properties: { acao: { enum: ['aprovar', 'recusar', 'desfazer'] }, motivo: { type: 'string', maxLength: 200 } },
};
const MAX_COMPROVANTES = 5;

const quantas = (n: number) => `${n} ${n === 1 ? 'cota' : 'cotas'}`;
const naVaquinha = (o: Onde) => o.linha.modulo === 'vaquinha';
/** No bolão, o que acontece com o resultado já na rua fica marcado. */
const tarde = (o: Onde) => (o.tipo === 'bolao' ? marcaTardia(o.linha) : '');
/** Como o pedido aparece no histórico e nos avisos. */
const chamar = (o: Onde, d: Linha) => (naVaquinha(o) ? 'a contribuição a mais' : `o pedido de mais ${quantas(d.cotas)}`);
/** "Ana P." já termina com ponto. */
const ponto = (t: string) => (t.endsWith('.') ? t : `${t}.`);
const contar = (q: Consulta, o: Onde, autor: string, texto: string) => (o.tipo === 'bolao' ? registrar : anotar)(q, o.linha.id, autor, ponto(texto));
const avisarQuemOrganiza = async (q: Consulta, o: Onde, chave: string, texto: string) =>
  avisar(q, await quemOrganiza(q, o.linha.organizador_id), { [o.tipo]: o.linha.id, gerir: true, chave, titulo: o.linha.titulo, texto: `${texto} Falta você aprovar.` });

/** Por que a pessoa não pode pedir mais cotas do bolão agora. Nulo quando pode. */
export function impedeMaisCotas(b: BolaoCompleto, p: BolaoCompleto['participacoes'][number]): string | null {
  if (b.status !== 'aberto') return `Este bolão está ${b.status} e não aceita mais cotas.`;
  if (p.pagamento !== 'pago') return 'Dá para pedir mais cotas depois que o seu pagamento for confirmado.';
  if (passou(b.pagarAte) || passou(b.sorteioEm)) return 'O prazo de pagamento deste bolão terminou. Fale com quem organiza.';
  return p.pedidos.some((d) => d.situacao === 'aberto') ? 'Você já tem um pedido esperando resposta.' : null;
}

/** O comprovante fica no pedido, separado dos do primeiro pagamento. */
const guardar = (q: Consulta, o: Onde, d: Linha, corpo: unknown) => (o.tipo === 'bolao'
  ? gravarArquivo(q, { bolaoId: o.linha.id, participacaoId: d.participacao_id, pedidoId: d.id, corpo })
  : gravarAnexo(q, { eventoId: o.linha.id, pagamentoId: d.pagamento_id, pedidoId: d.id, corpo }));

/** Cria o pedido, com ou sem comprovante. `alvo` é a participação ou o pagamento, já confirmado, em que ele vai somar. */
export async function pedirMais(q: Consulta, o: Onde, c: { alvo: string; nome: string; cotas: number | null; valor: number; corpo: unknown }) {
  const [d] = await q(`INSERT INTO pedidos_cota (${o.tipo}_id, ${o.tipo === 'bolao' ? 'participacao_id' : 'pagamento_id'}, cotas, valor) VALUES ($1, $2, $3, $4) RETURNING *`, [o.linha.id, c.alvo, c.cotas, c.valor]);
  const enviou = c.corpo !== undefined && c.corpo !== null;
  if (enviou) await guardar(q, o, d!, c.corpo);
  if (naVaquinha(o)) {
    // Quanto cada um dá fica entre a pessoa e quem organiza.
    const fim = enviou ? ' e enviou o comprovante.' : '.';
    await contar(q, o, c.nome, `Quer contribuir com mais${fim}`);
    return avisarQuemOrganiza(q, o, `pedido:${d!.id}`, `${c.nome} quer contribuir com mais ${reais(c.valor)}${fim}`);
  }
  const resto = `mais ${quantas(c.cotas!)}, ${reais(c.valor)}${enviou ? ', e enviou o comprovante' : ''}.`;
  await contar(q, o, c.nome, `Pediu ${resto}`);
  await avisarQuemOrganiza(q, o, `pedido:${d!.id}`, `${c.nome} pediu ${resto}`);
}

/** `dono` limita à participação ou ao convite de quem pediu. */
async function acharPedido(q: Consulta, o: Onde, id: string, dono?: string): Promise<Linha> {
  const [anexos, quem] = o.tipo === 'bolao' ? ['arquivos', 'participacoes x ON x.id = d.participacao_id'] : ['anexos', 'pagamentos g ON g.id = d.pagamento_id JOIN convidados x ON x.id = g.de_id'];
  const [d] = await q(`SELECT d.*, x.pessoa_id, p.nome, (SELECT count(*) FROM ${anexos} a WHERE a.pedido_id = d.id) AS enviados
    FROM pedidos_cota d JOIN ${quem} JOIN pessoas p ON p.id = x.pessoa_id WHERE d.id = $1 AND d.${o.tipo}_id = $2 AND ($3::uuid IS NULL OR x.id = $3)`, [id, o.linha.id, dono ?? null]);
  if (!d) throw naoEncontrado('Pedido');
  return d;
}
function exigirAberto(d: Linha) {
  if (d.situacao !== 'aberto') throw new Aviso('Este pedido já foi respondido. Atualize a página.', 409);
}

export async function enviarComprovanteDoPedido(q: Consulta, o: Onde, id: string, dono: string, corpo: unknown) {
  const d = await acharPedido(q, o, id, dono);
  exigirAberto(d);
  if (d.enviados >= MAX_COMPROVANTES) throw new Aviso(`Você já enviou ${MAX_COMPROVANTES} comprovantes. Fale com o organizador.`, 409);
  await guardar(q, o, d, corpo);
  const nome = nomePublico(d.nome);
  const texto = `nviou o comprovante d${chamar(o, d)}`;
  await contar(q, o, nome, `E${texto}${tarde(o)}`);
  await avisarQuemOrganiza(q, o, `pedido:${id}:${d.enviados}`, `${nome} e${texto}.`);
}

/** Com o comprovante enviado, o dinheiro já pode ter saído. Aí o registro fica, e quem organiza responde. */
export async function desistirDoPedido(q: Consulta, o: Onde, id: string, dono: string) {
  const d = await acharPedido(q, o, id, dono);
  exigirAberto(d);
  if (d.enviados) throw new Aviso('Você já enviou o comprovante deste pedido. Para desistir, fale com quem organiza.', 409);
  await q('DELETE FROM pedidos_cota WHERE id = $1', [id]);
  await contar(q, o, nomePublico(d.nome), `Desistiu d${chamar(o, d)}`);
}

/** Por que a pessoa não pode tirar cotas já pagas do bolão agora. Nulo quando pode. */
export function impedeTirarCotas(b: BolaoCompleto, p: BolaoCompleto['participacoes'][number], cotas = 1): string | null {
  if (p.pagamento !== 'pago') return 'O seu pagamento ainda não foi confirmado.';
  return impedeMaisCotas(b, p) ?? (p.cotas - cotas < 1 ? 'Você precisa ficar com pelo menos uma cota. Para sair do bolão, fale com quem organiza.' : null);
}
/** A própria pessoa tira cotas que já pagou. O pagamento continua confirmado, e o valor fica para devolver. */
export async function tirarCotas(q: Consulta, o: Onde, c: { alvo: string; nome: string; cotas: number; valor: number }) {
  const [p] = await q('UPDATE participacoes SET cotas = cotas - $2 WHERE id = $1 RETURNING cotas', [c.alvo, c.cotas]);
  await ajustarPedidos(q, c.alvo);
  await pedirDevolucao(q, o, { ...c, restam: p!.cotas });
}
/** Em um evento, só as cotas a mais podem sair: a parte da pessoa no acerto não é opcional. */
export async function retirarPedido(q: Consulta, o: Onde, id: string, dono: string) {
  const d = await acharPedido(q, o, id, dono);
  if (naVaquinha(o) && o.linha.status !== 'marcado') throw new Aviso('A vaquinha já foi encerrada. Fale com quem organiza.', 409);
  if (d.situacao !== 'aprovado') throw new Aviso('Este pedido não está aprovado.', 409);
  await q('UPDATE pagamentos SET valor = valor - $2 WHERE id = $1', [d.pagamento_id, d.valor]);
  await q(`UPDATE pedidos_cota SET situacao = 'ajustado' WHERE id = $1`, [id]);
  await pedirDevolucao(q, o, { alvo: d.pagamento_id, nome: nomePublico(d.nome), cotas: d.cotas, valor: d.valor });
}

/** Aprovar soma o pedido nas cotas ou no pagamento da pessoa. Desfazer tira de novo, e o pedido volta a esperar resposta. */
export async function responderPedido(q: Consulta, o: Onde, id: string, { acao, motivo: bruto = '' }: CorpoPedido, autor: string, menos: string | null) {
  const d = await acharPedido(q, o, id);
  const motivo = bruto.trim();
  const oQue = chamar(o, d);
  const nome = nomePublico(d.nome);
  const avisarPessoa = (texto: string) => avisar(q, [d.pessoa_id], { [o.tipo]: o.linha.id, chave: `pedido:${id}:${acao}:${Date.now()}`, titulo: o.linha.titulo, texto }, menos);
  const somar = async (sinal: 1 | -1): Promise<number | null> => {
    if (o.tipo === 'bolao') return (await q('UPDATE participacoes SET cotas = cotas + $2 WHERE id = $1 RETURNING cotas', [d.participacao_id, sinal * d.cotas]))[0]!.cotas;
    await q('UPDATE pagamentos SET valor = valor + $2 WHERE id = $1', [d.pagamento_id, sinal * d.valor]);
    return null;
  };
  const responder = (situacao: string) => q('UPDATE pedidos_cota SET situacao = $2, motivo_recusa = $3 WHERE id = $1', [id, situacao, situacao === 'recusado' ? motivo : '']);

  if (acao === 'desfazer') {
    if (d.situacao !== 'aprovado') throw new Aviso('Este pedido não está aprovado.', 409);
    const [outro] = await q(`SELECT 1 FROM pedidos_cota WHERE situacao = 'aberto' AND coalesce(participacao_id, pagamento_id) = $1`, [d.participacao_id ?? d.pagamento_id]);
    if (outro) throw new Aviso('Responda antes ao outro pedido desta pessoa.', 409);
    await responder('aberto');
    await somar(-1);
    return contar(q, o, autor, `Desfez a aprovação d${oQue} de ${nome}${tarde(o)}`);
  }
  exigirAberto(d);
  if (acao === 'recusar') {
    if (!motivo) throw new Aviso('Escreva o motivo, para a pessoa entender.');
    await responder('recusado');
    await contar(q, o, autor, `Não aprovou ${oQue} de ${nome}${tarde(o)}`);
    return avisarPessoa(naVaquinha(o) ? `A sua contribuição a mais não foi aprovada: ${motivo}` : `O seu pedido de mais ${quantas(d.cotas)} não foi aprovado: ${motivo}`);
  }
  await responder('aprovado');
  const total = await somar(1);
  const valor = naVaquinha(o) ? '' : `, ${reais(d.valor)}`;
  await contar(q, o, autor, ponto(`Aprovou ${oQue} de ${nome}${valor}${d.enviados ? '' : ', sem comprovante no BORA'}${tarde(o)}`) + (total ? ` Agora são ${total}.` : ''));
  await avisarPessoa(naVaquinha(o) ? `A sua contribuição a mais, de ${reais(d.valor)}, foi aprovada.` : `O seu pedido de mais ${quantas(d.cotas)} foi aprovado.${total ? ` Agora você tem ${total}.` : ''}`);
}
