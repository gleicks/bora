import { createECDH, createPrivateKey, sign } from 'node:crypto';
import { chaveDe } from './cofre.ts';
import type { Banco } from './db.ts';

/** Serviços de aviso dos navegadores. Sem esta lista, qualquer conta faria o servidor chamar um endereço escolhido por ela. */
const SERVICOS = [/^fcm\.googleapis\.com$/, /^(.+\.)?push\.services\.mozilla\.com$/, /^.+\.push\.apple\.com$/, /^.+\.notify\.windows\.com$/];
const CONTATO = 'https://github.com/gleicks/bora';
const url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/**
 * Aviso na tela, no padrão Web Push com VAPID (RFC 8030 e 8292). O envio vai vazio, só para acordar o navegador,
 * que busca os avisos aqui com a própria sessão. Assim, o serviço do navegador não vê conteúdo nenhum.
 */
export async function servicoDePush(db: Banco) {
  const segredo = await chaveDe(db, 'push');
  const par = createECDH('prime256v1');
  par.setPrivateKey(segredo);
  const publica = par.getPublicKey();
  const chave = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: url(segredo), x: url(publica.subarray(1, 33)), y: url(publica.subarray(33)) } });
  const passe = (origem: string) => {
    const corpo = `${url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${url(JSON.stringify({ aud: origem, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: CONTATO }))}`;
    return `${corpo}.${url(sign('sha256', Buffer.from(corpo), { key: chave, dsaEncoding: 'ieee-p1363' }))}`;
  };
  return {
    chave: url(publica),
    aceita: (endereco: string) => {
      const u = URL.parse(endereco);
      return Boolean(u && u.protocol === 'https:' && !u.port && !u.username && SERVICOS.some((s) => s.test(u.hostname)));
    },
    /** Devolve falso quando o navegador cancelou o cadastro e o endereço não serve mais. */
    acordar: async (endereco: string, buscar: typeof fetch = fetch): Promise<boolean> => {
      const r = await buscar(endereco, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { ttl: '86400', urgency: 'normal', authorization: `vapid t=${passe(new URL(endereco).origin)}, k=${url(publica)}` },
      });
      await r.body?.cancel();
      return r.status !== 404 && r.status !== 410;
    },
  };
}
export type Push = Awaited<ReturnType<typeof servicoDePush>>;

/** Leva à tela dos aparelhos os avisos que ainda não saíram. Um serviço fora do ar não segura os outros. */
export async function enviarAvisos(db: Banco, push: Push, buscar: typeof fetch = fetch) {
  const contas = [...new Set((await db.q('UPDATE avisos SET enviado_em = now() WHERE enviado_em IS NULL RETURNING usuario_id')).map((a) => a.usuario_id as string))];
  if (!contas.length) return;
  const aparelhos = await db.q(`SELECT a.endereco FROM aparelhos a JOIN sessoes s ON s.token_hash = a.sessao_hash JOIN usuarios u ON u.id = s.usuario_id
    WHERE u.id = ANY($1::uuid[]) AND s.expira_em > now() AND u.bloqueado_em IS NULL`, [contas]);
  const mortos: string[] = [];
  await Promise.all(aparelhos.map(async ({ endereco }) => {
    try {
      if (!(await push.acordar(endereco, buscar))) mortos.push(endereco);
    } catch (e) {
      console.warn(`Aviso não saiu para ${new URL(endereco).hostname}: ${(e as Error).message}`);
    }
  }));
  if (mortos.length) await db.q('DELETE FROM aparelhos WHERE endereco = ANY($1::text[])', [mortos]);
}
