/** Entrada pelo Google (OpenID Connect, com código trocado de servidor para servidor). */
export interface ConfigGoogle {
  id: string;
  segredo: string;
  /** Endereço público desta instalação, sem barra no fim. */
  site: string;
  /** Só os testes trocam: devolve o id_token do código recebido. */
  trocar?: (codigo: string) => Promise<string>;
}
export interface PessoaGoogle { sub: string; email: string; nome: string }

export const RETORNO = '/api/publico/google/retorno';

/** Lê a configuração. Sem as variáveis, o botão do Google não aparece; pela metade, é engano e o servidor avisa. */
export function lerGoogle(env: Record<string, string | undefined>): ConfigGoogle | null {
  const id = env.GOOGLE_ID?.trim(), segredo = env.GOOGLE_SEGREDO?.trim(), site = env.SITE?.trim().replace(/\/+$/, '');
  if (!id && !segredo) return null;
  if (!id || !segredo || !site) throw new Error('Para entrar com o Google, preencha GOOGLE_ID, GOOGLE_SEGREDO e SITE.');
  const u = URL.parse(site);
  if (!u || u.origin !== site || (u.protocol !== 'https:' && u.hostname !== 'localhost')) throw new Error('SITE precisa ser só o endereço do BORA, como https://bora.exemplo.com.br.');
  return { id, segredo, site };
}

export function enderecoGoogle(c: ConfigGoogle, estado: string, nonce: string): string {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: c.id, redirect_uri: c.site + RETORNO, response_type: 'code', scope: 'openid email profile', state: estado, nonce, prompt: 'select_account',
  })}`;
}

async function trocarCodigo(c: ConfigGoogle, codigo: string): Promise<string> {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ code: codigo, client_id: c.id, client_secret: c.segredo, redirect_uri: c.site + RETORNO, grant_type: 'authorization_code' }),
  });
  const dados = await r.json().catch(() => null) as { id_token?: string; error?: string } | null;
  if (!r.ok || !dados?.id_token) throw new Error(`O Google recusou o código: ${r.status} ${dados?.error ?? ''}`);
  return dados.id_token;
}

/**
 * Descobre quem entrou. O id_token vem direto do Google por HTTPS, em resposta ao segredo desta instalação,
 * por isso a origem já está garantida. O conteúdo ainda é conferido.
 */
export async function identificar(c: ConfigGoogle, codigo: string, nonce: string): Promise<PessoaGoogle> {
  const token = await (c.trocar ?? ((x: string) => trocarCodigo(c, x)))(codigo);
  const d = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as Record<string, unknown>;
  if (d.iss !== 'https://accounts.google.com' && d.iss !== 'accounts.google.com') throw new Error('id_token de outro emissor.');
  if (d.aud !== c.id) throw new Error('id_token de outro aplicativo.');
  if (typeof d.exp !== 'number' || d.exp * 1000 < Date.now()) throw new Error('id_token vencido.');
  if (d.nonce !== nonce) throw new Error('id_token de outra tentativa.');
  if (typeof d.sub !== 'string' || !d.sub || typeof d.email !== 'string') throw new Error('id_token incompleto.');
  if (d.email_verified !== true && d.email_verified !== 'true') throw new Error('E-mail não confirmado no Google.');
  const email = d.email.trim().toLowerCase();
  return { sub: d.sub, email, nome: (typeof d.name === 'string' && d.name.trim().replace(/\s+/g, ' ').slice(0, 100)) || email.split('@')[0]! };
}
