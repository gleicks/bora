import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Banco } from './db.ts';
import { Aviso } from './erros.ts';

const CUSTO: ScryptOptions = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const DIAS = 30;
const COOKIE = 'sessao';

const scrypt = (senha: string, sal: Buffer) =>
  new Promise<Buffer>((ok, erro) => scryptCb(senha, sal, 32, CUSTO, (e, r) => (e ? erro(e) : ok(r))));
const resumo = (t: string) => createHash('sha256').update(t).digest('hex');
export const novoToken = () => randomBytes(18).toString('base64url');

export async function gerarHash(senha: string): Promise<string> {
  const sal = randomBytes(16);
  return `${sal.toString('base64')}:${(await scrypt(senha, sal)).toString('base64')}`;
}
async function confere(senha: string, hash: string): Promise<boolean> {
  const [sal, esperado] = hash.split(':').map((p) => Buffer.from(p, 'base64'));
  return timingSafeEqual(await scrypt(senha, sal!), esperado!);
}

export interface Usuario { id: string; nome: string; email: string }
declare module 'fastify' {
  interface FastifyRequest { usuario: Usuario }
}

/** Cria o organizador inicial. Só age quando ainda não existe nenhum usuário. */
export async function criarPrimeiroUsuario(db: Banco, d: { nome: string; email: string; senha: string }): Promise<boolean> {
  if ((await db.q('SELECT 1 FROM usuarios LIMIT 1')).length) return false;
  if (d.senha.length < 10) throw new Error('ADMIN_PASSWORD precisa ter pelo menos 10 caracteres.');
  await db.q('INSERT INTO usuarios (nome, email, senha_hash) VALUES ($1, $2, $3)', [d.nome, d.email.trim().toLowerCase(), await gerarHash(d.senha)]);
  return true;
}

export function exigirLogin(db: Banco) {
  return async (req: FastifyRequest) => {
    const token = req.cookies[COOKIE];
    const [u] = token
      ? await db.q<Usuario>(
          `SELECT u.id, u.nome, u.email FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
           WHERE s.token_hash = $1 AND s.expira_em > now()`, [resumo(token)])
      : [];
    if (!u) throw new Aviso('Entre com seu e-mail e senha.', 401);
    req.usuario = u;
  };
}

export async function rotasAuth(app: FastifyInstance, { db, seguro }: { db: Banco; seguro: boolean }) {
  const hashFalso = await gerarHash(randomBytes(12).toString('hex'));
  const texto = (max: number, minLength = 1) => ({ type: 'string', minLength, maxLength: max });

  async function abrirSessao(reply: FastifyReply, usuarioId: string) {
    const token = randomBytes(32).toString('base64url');
    await db.q('DELETE FROM sessoes WHERE expira_em < now()');
    await db.q(`INSERT INTO sessoes VALUES ($1, $2, now() + interval '${DIAS} days')`, [resumo(token), usuarioId]);
    reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: seguro, maxAge: DIAS * 86400 });
  }

  app.post<{ Body: { email: string; senha: string } }>('/api/login', {
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    schema: { body: { type: 'object', required: ['email', 'senha'], properties: { email: texto(200), senha: texto(200) } } },
  }, async (req, reply) => {
    const [u] = await db.q('SELECT * FROM usuarios WHERE email = $1', [req.body.email.trim().toLowerCase()]);
    // Confere sempre um hash, para o tempo de resposta não revelar quais e-mails existem.
    const ok = await confere(req.body.senha, u?.senha_hash ?? hashFalso);
    if (!u || !ok) throw new Aviso('E-mail ou senha incorretos.', 401);
    await abrirSessao(reply, u.id);
    return { id: u.id, nome: u.nome, email: u.email };
  });

  app.post('/api/logout', async (req, reply) => {
    if (req.cookies[COOKIE]) await db.q('DELETE FROM sessoes WHERE token_hash = $1', [resumo(req.cookies[COOKIE])]);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  const preHandler = exigirLogin(db);
  app.get('/api/eu', { preHandler }, async (req) => req.usuario);

  app.post<{ Body: { atual: string; nova: string } }>('/api/senha', {
    preHandler,
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    schema: { body: { type: 'object', required: ['atual', 'nova'], properties: { atual: texto(200), nova: texto(200, 10) } } },
  }, async (req, reply) => {
    const [u] = await db.q('SELECT senha_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
    if (!(await confere(req.body.atual, u!.senha_hash))) throw new Aviso('A senha atual não confere.');
    await db.q('UPDATE usuarios SET senha_hash = $2 WHERE id = $1', [req.usuario.id, await gerarHash(req.body.nova)]);
    await db.q('DELETE FROM sessoes WHERE usuario_id = $1', [req.usuario.id]);
    await abrirSessao(reply, req.usuario.id);
    return { ok: true };
  });
}
