import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Aviso } from './erros.ts';

const MAXIMO = 10;
const MINUTOS = 15;
/** Um robô que inventa e-mails não enche a memória. */
const GUARDADAS = 20_000;

/**
 * Senhas erradas por conta. O limite por endereço não segura quem troca de rede a cada tentativa.
 * Fica só na memória: reiniciar o servidor zera.
 */
export function criarTentativas(agora = Date.now) {
  const erros = new Map<string, { n: number; ate: number }>();
  return {
    /** Conta antes de conferir: pedidos simultâneos não ganham tentativas a mais. */
    tentar(chave: string) {
      let e = erros.get(chave);
      if (!e || e.ate <= agora()) {
        erros.delete(chave);
        e = { n: 0, ate: agora() + MINUTOS * 60_000 };
        if (erros.size >= GUARDADAS) {
          for (const [c, x] of erros) if (x.ate <= agora()) erros.delete(c);
          if (erros.size >= GUARDADAS) erros.delete(erros.keys().next().value!);
        }
        erros.set(chave, e);
      }
      if (e.n >= MAXIMO) throw new Aviso(`Foram muitas senhas erradas. Espere ${MINUTOS} minutos e tente de novo.`, 429);
      e.n++;
    },
    acertou: (chave: string) => { erros.delete(chave); },
  };
}
export type Tentativas = ReturnType<typeof criarTentativas>;

const nome = (seguro: boolean) => (seguro ? '__Host-aparelho' : 'aparelho');
const assinar = (chave: Buffer, texto: string) => createHmac('sha256', chave).update(texto).digest();

/**
 * Marca o navegador que já entrou nesta conta. Ele tem a própria contagem de erros:
 * sem isso, bastaria errar a senha de alguém dez vezes para deixar a pessoa de fora.
 */
export function lembrarAparelho(reply: FastifyReply, seguro: boolean, chave: Buffer, usuarioId: string) {
  const texto = `${usuarioId}.${randomBytes(9).toString('base64url')}`;
  reply.setCookie(nome(seguro), `${texto}.${assinar(chave, texto).toString('base64url')}`, { path: '/', httpOnly: true, sameSite: 'lax', secure: seguro, maxAge: 365 * 86400 });
}
/** Devolve a identificação deste navegador, se ele já entrou nesta conta. */
export function aparelhoConhecido(req: FastifyRequest, seguro: boolean, chave: Buffer, usuarioId: string | undefined): string | null {
  const [id, sorte, assinatura] = (req.cookies[nome(seguro)] ?? '').split('.');
  if (!usuarioId || id !== usuarioId || !sorte || !assinatura) return null;
  const certa = assinar(chave, `${id}.${sorte}`);
  const veio = Buffer.from(assinatura, 'base64url');
  return certa.length === veio.length && timingSafeEqual(certa, veio) ? `${id}.${sorte}` : null;
}
