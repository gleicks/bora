import { randomInt } from 'node:crypto';
import { sortear } from '../shared/sorteio.ts';
import { chaveDe, cifrar } from './cofre.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { Aviso } from './erros.ts';
import { anotar } from './eventos.ts';

export const MINIMO_SORTEIO = 3;
/** Erros de PIN que bloqueiam o link até um novo sorteio. */
export const PIN_MAXIMO = 20;

export const chaveSorteio = (db: Banco) => chaveDe(db, 'sorteio');

/** Todo sorteio novo apaga os PINs: quem perdeu o seu, ou teve o link aberto por outro, recomeça junto com todos. */
const LIMPAR = 'tirou = NULL, visto_em = NULL, pin_hash = NULL, pin_erros = 0, pin_ate = NULL';

/** Sorteia entre quem respondeu "vou". Se não houver saída, explica e não grava nada. */
export async function sortearEvento(q: Consulta, chave: Buffer, evento: Linha, autor: string) {
  const vao = await q(`SELECT c.id, p.nome FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.evento_id = $1 AND c.resposta = 'vou'`, [evento.id]);
  if (vao.length < MINIMO_SORTEIO) throw new Aviso(`O sorteio precisa de pelo menos ${MINIMO_SORTEIO} pessoas confirmadas. Até agora são ${vao.length}.`, 409);
  const ids = new Set(vao.map((c) => c.id));
  const proibidos = (await q('SELECT de_id AS de, para_id AS para FROM restricoes_sorteio WHERE evento_id = $1', [evento.id])).filter((r) => ids.has(r.de) && ids.has(r.para));
  const r = sortear([...ids], proibidos as any, randomInt);
  if ('impossivel' in r) {
    const nomes = vao.filter((c) => r.impossivel.includes(c.id)).map((c) => c.nome).join(', ');
    throw new Aviso(`Com estas restrições, o sorteio é impossível. Não sobra opção para: ${nomes}. Remova alguma restrição e tente de novo.`, 409);
  }
  await q(`UPDATE convidados SET ${LIMPAR} WHERE evento_id = $1`, [evento.id]);
  for (const [de, para] of r.pares) await q('UPDATE convidados SET tirou = $2 WHERE id = $1', [de, cifrar(chave, de, para)]);
  await q('UPDATE eventos SET sorteio_em = now(), sorteio_num = sorteio_num + 1 WHERE id = $1', [evento.id]);
  await anotar(q, evento.id, autor, `${evento.sorteio_num ? 'Refez' : 'Fez'} o sorteio entre ${vao.length} pessoas.${evento.sorteio_num ? ' O anterior não vale mais.' : ''}`);
}

export async function desfazerSorteio(q: Consulta, eventoId: string, autor: string, texto: string) {
  await q(`UPDATE convidados SET ${LIMPAR} WHERE evento_id = $1`, [eventoId]);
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
