import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Banco } from './db.ts';

/** Chave criada na primeira vez. Evita que o conteúdo apareça por acidente em uma consulta ou tela; não protege de quem tem o banco inteiro. */
export async function chaveDe(db: Banco, nome: 'sorteio' | 'totp' | 'aparelho' | 'push'): Promise<Buffer> {
  await db.q('INSERT INTO segredos (nome, valor) VALUES ($1, $2) ON CONFLICT DO NOTHING', [nome, randomBytes(32).toString('base64')]);
  return Buffer.from((await db.q('SELECT valor FROM segredos WHERE nome = $1', [nome]))[0]!.valor, 'base64');
}

export function cifrar(chave: Buffer, dono: string, texto: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave, iv).setAAD(Buffer.from(dono));
  const corpo = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), corpo]).toString('base64');
}
/** O dono faz parte da conferência: um conteúdo copiado para outra pessoa não abre. */
export function decifrar(chave: Buffer, dono: string, cifrado: string): string {
  const b = Buffer.from(cifrado, 'base64');
  const d = createDecipheriv('aes-256-gcm', chave, b.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(dono)).setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
