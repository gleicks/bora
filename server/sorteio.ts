import { randomInt } from 'node:crypto';
import { sortear, type Proibido } from '../shared/sorteio.ts';
import { avisar } from './avisos.ts';
import { chaveDe, cifrar, decifrar } from './cofre.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { Aviso } from './erros.ts';
import { anotar } from './eventos.ts';

export const MINIMO_SORTEIO = 3;
/** Com menos gente, tirar também os pares do último sorteio deixaria o resultado fácil de adivinhar. */
const MINIMO_SEM_REPETIR = 5;
/** Erros de PIN que bloqueiam o link até um novo sorteio. */
export const PIN_MAXIMO = 20;

export const chaveSorteio = (db: Banco) => chaveDe(db, 'sorteio');

/** Todo sorteio novo apaga os PINs: quem perdeu o seu, ou teve o link aberto por outro, recomeça junto com todos. */
const LIMPAR = 'tirou = NULL, visto_em = NULL, pin_hash = NULL, pin_erros = 0, pin_ate = NULL';

/** Apaga o sorteio anterior. A conversa sem nome era com outro par, então vai junto. */
async function limpar(q: Consulta, eventoId: string) {
  await q(`UPDATE convidados SET ${LIMPAR} WHERE evento_id = $1`, [eventoId]);
  await q('DELETE FROM recados_amigo WHERE evento_id = $1', [eventoId]);
}

/** Pares do sorteio que este evento repete, já com os convidados de agora. Só o servidor vê. */
async function paresDoUltimo(q: Consulta, chave: Buffer, evento: Linha): Promise<Proibido[]> {
  if (!evento.repete_id) return [];
  const antes = await q('SELECT id, pessoa_id, tirou FROM convidados WHERE evento_id = $1 AND tirou IS NOT NULL', [evento.repete_id]);
  const agora = new Map((await q('SELECT id, pessoa_id FROM convidados WHERE evento_id = $1', [evento.id])).map((c) => [c.pessoa_id as string, c.id as string]));
  const pessoa = new Map(antes.map((c) => [c.id as string, c.pessoa_id as string]));
  return antes.flatMap((c) => {
    const de = agora.get(c.pessoa_id);
    const para = agora.get(pessoa.get(decifrar(chave, c.id, c.tirou)) ?? '');
    return de && para ? [{ de, para }] : [];
  });
}

/** Sorteia entre quem respondeu "vou". Se não houver saída, explica e não grava nada. */
export async function sortearEvento(q: Consulta, chave: Buffer, evento: Linha, autor: string) {
  const vao = await q(`SELECT c.id, c.pessoa_id, p.nome FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.evento_id = $1 AND c.resposta = 'vou'`, [evento.id]);
  if (vao.length < MINIMO_SORTEIO) throw new Aviso(`O sorteio precisa de pelo menos ${MINIMO_SORTEIO} pessoas confirmadas. Até agora são ${vao.length}.`, 409);
  const ids = new Set(vao.map((c) => c.id));
  const valem = (l: Proibido[]) => l.filter((r) => ids.has(r.de) && ids.has(r.para));
  const proibidos = valem(await q('SELECT de_id AS de, para_id AS para FROM restricoes_sorteio WHERE evento_id = $1', [evento.id]) as unknown as Proibido[]);
  const repetidos = vao.length < MINIMO_SEM_REPETIR ? [] : valem(await paresDoUltimo(q, chave, evento));
  let r = sortear([...ids], [...proibidos, ...repetidos], randomInt);
  // Não repetir é um desejo, e não uma regra: se travar o sorteio, vale o que quem organiza pediu.
  const semRepetir = repetidos.length > 0 && 'pares' in r;
  if (repetidos.length && !semRepetir) r = sortear([...ids], proibidos, randomInt);
  if ('impossivel' in r) {
    const nomes = vao.filter((c) => r.impossivel.includes(c.id)).map((c) => c.nome).join(', ');
    throw new Aviso(`Com estas restrições, o sorteio é impossível. Não sobra opção para: ${nomes}. Remova alguma restrição e tente de novo.`, 409);
  }
  await limpar(q, evento.id);
  const pares = [...r.pares];
  await q('UPDATE convidados c SET tirou = x.tirou FROM unnest($1::uuid[], $2::text[]) AS x(id, tirou) WHERE c.id = x.id', [pares.map(([de]) => de), pares.map(([de, para]) => cifrar(chave, de, para))]);
  await q('UPDATE eventos SET sorteio_em = now(), sorteio_num = sorteio_num + 1 WHERE id = $1', [evento.id]);
  await anotar(q, evento.id, autor, `${evento.sorteio_num ? 'Refez' : 'Fez'} o sorteio entre ${vao.length} pessoas.${semRepetir ? ' Ninguém tirou a mesma pessoa do último.' : ''}${evento.sorteio_num ? ' O anterior não vale mais.' : ''}`);
  await avisar(q, vao.map((c) => c.pessoa_id), { evento: evento.id, chave: `sorteio:${evento.id}:${evento.sorteio_num + 1}`, titulo: evento.titulo, texto: evento.sorteio_num ? 'O sorteio foi refeito, e o anterior não vale mais. Veja quem você tirou agora.' : 'O sorteio foi feito. Veja quem você tirou.' });
}

export async function desfazerSorteio(q: Consulta, eventoId: string, autor: string, texto: string) {
  await limpar(q, eventoId);
  await q('UPDATE eventos SET sorteio_em = NULL WHERE id = $1', [eventoId]);
  await anotar(q, eventoId, autor, texto);
}

/** Alguém saiu depois do sorteio: sorteia de novo ou, se não der, desfaz e deixa registrado o porquê. */
export async function refazerSorteio(q: Consulta, chave: Buffer, evento: Linha, autor: string) {
  try {
    await sortearEvento(q, chave, evento, autor);
  } catch (e) {
    if (!(e instanceof Aviso)) throw e;
    await desfazerSorteio(q, evento.id, autor, 'O sorteio foi desfeito, porque alguém saiu e não foi possível sortear de novo.');
  }
}
