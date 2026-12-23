import type { FastifyReply } from 'fastify';
import type { Consulta } from './db.ts';
import { Aviso, naoEncontrado } from './erros.ts';

export const LIMITE_ARQUIVO = 6 * 1024 * 1024;
export const TIPOS_ARQUIVO = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/** Identifica o tipo pelo conteúdo. O que o navegador declara não é confiável. */
export function tipoReal(b: Buffer): string | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

export async function gravarArquivo(q: Consulta, d: { bolaoId: string; participacaoId?: string; corpo: unknown; aposSorteio?: boolean }) {
  const mime = Buffer.isBuffer(d.corpo) ? tipoReal(d.corpo) : null;
  if (!mime) throw new Aviso('Envie uma foto (JPG, PNG ou WebP) ou um PDF.');
  const corpo = d.corpo as Buffer;
  await q('INSERT INTO arquivos (bolao_id, participacao_id, mime, tamanho, conteudo, apos_sorteio) VALUES ($1, $2, $3, $4, $5, $6)',
    [d.bolaoId, d.participacaoId ?? null, mime, corpo.length, corpo, d.aposSorteio ?? false]);
}

export function enviarArquivo(reply: FastifyReply, arquivo: { mime: string; conteudo: Uint8Array } | undefined) {
  if (!arquivo) throw naoEncontrado('Arquivo');
  return reply
    .type(arquivo.mime)
    .header('Cache-Control', 'private, max-age=300')
    .header('Content-Disposition', 'inline')
    .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox")
    .send(Buffer.from(arquivo.conteudo));
}
