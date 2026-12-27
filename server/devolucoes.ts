import { avisar, quemOrganiza } from './avisos.ts';
import { nomePublico, registrar } from './boloes.ts';
import type { Consulta, Linha } from './db.ts';
import { naoEncontrado } from './erros.ts';
import { anotar, reais } from './eventos.ts';
import type { Onde } from './pedidos.ts';

const quantas = (n: number) => `${n} ${n === 1 ? 'cota' : 'cotas'}`;
const contar = (q: Consulta, o: Onde, autor: string, texto: string) => (o.tipo === 'bolao' ? registrar : anotar)(q, o.linha.id, autor, texto.endsWith('.') ? texto : `${texto}.`);

/** Depois de uma mudança nas cotas ou no valor, desfazer um pedido aprovado antes dela descontaria duas vezes. `alvo` é a participação ou o pagamento. */
export const ajustarPedidos = (q: Consulta, alvo: string) => q(`UPDATE pedidos_cota SET situacao = 'ajustado' WHERE coalesce(participacao_id, pagamento_id) = $1 AND situacao = 'aprovado'`, [alvo]);

/** A própria pessoa tirou algo que já tinha pagado. O valor continua no total até quem organiza marcar que devolveu. */
export async function pedirDevolucao(q: Consulta, o: Onde, c: { alvo: string; nome: string; cotas: number | null; valor: number; restam?: number }) {
  const [d] = await q(`INSERT INTO devolucoes (${o.tipo}_id, ${o.tipo === 'bolao' ? 'participacao_id' : 'pagamento_id'}, cotas, valor) VALUES ($1, $2, $3, $4) RETURNING id`, [o.linha.id, c.alvo, c.cotas, c.valor]);
  const oQue = c.cotas === null ? 'a contribuição a mais' : `${quantas(c.cotas)} já ${c.cotas === 1 ? 'paga' : 'pagas'}`;
  // Na vaquinha, quanto cada um dá fica entre a pessoa e quem organiza.
  await contar(q, o, c.nome, `Tirou ${oQue}${c.restam ? ` e ficou com ${c.restam}` : ''}.${c.cotas === null ? '' : ` Falta devolver ${reais(c.valor)}.`}`);
  await avisar(q, await quemOrganiza(q, o.linha.organizador_id), { [o.tipo]: o.linha.id, gerir: true, chave: `devolucao:${d!.id}`, titulo: o.linha.titulo, texto: `${c.nome} tirou ${oQue}. Falta você devolver ${reais(c.valor)}.` });
}

/** Quem organiza marca que o dinheiro voltou, ou desfaz a marca. */
export async function marcarDevolucao(q: Consulta, o: Onde, id: string, feita: boolean, autor: string, menos: string | null) {
  const quem = o.tipo === 'bolao' ? 'participacoes x ON x.id = d.participacao_id' : 'pagamentos g ON g.id = d.pagamento_id JOIN convidados x ON x.id = g.de_id';
  const [d] = await q(`SELECT d.*, x.pessoa_id, p.nome FROM devolucoes d JOIN ${quem} JOIN pessoas p ON p.id = x.pessoa_id WHERE d.id = $1 AND d.${o.tipo}_id = $2`, [id, o.linha.id]) as [Linha?];
  if (!d) throw naoEncontrado('Devolução');
  if (feita === Boolean(d.feita_em)) return;
  await q(`UPDATE devolucoes SET feita_em = ${feita ? 'now()' : 'NULL'} WHERE id = $1`, [id]);
  const oQue = o.linha.modulo === 'vaquinha' ? 'a contribuição a mais' : reais(d.valor);
  await contar(q, o, autor, `${feita ? 'Devolveu' : 'Desmarcou a devolução:'} ${oQue} a ${nomePublico(d.nome)}`);
  if (feita) await avisar(q, [d.pessoa_id], { [o.tipo]: o.linha.id, chave: `devolvido:${id}:${Date.now()}`, titulo: o.linha.titulo, texto: `Quem organiza marcou que devolveu ${reais(d.valor)} a você.` }, menos);
}
