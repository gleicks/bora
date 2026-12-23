import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Modo } from './acesso.ts';
import type { Banco, Linha } from './db.ts';
import { Aviso } from './erros.ts';

const CUSTO: ScryptOptions = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const DIAS = 30;
const COOKIE = 'sessao';

const scrypt = (senha: string, sal: Buffer) =>
  new Promise<Buffer>((ok, erro) => scryptCb(senha, sal, 32, CUSTO, (e, r) => (e ? erro(e) : ok(r))));
export const resumo = (t: string) => createHash('sha256').update(t).digest('hex');
export const novoToken = () => randomBytes(18).toString('base64url');

export async function gerarHash(senha: string): Promise<string> {
  const sal = randomBytes(16);
  return `${sal.toString('base64')}:${(await scrypt(senha, sal)).toString('base64')}`;
}
async function confere(senha: string, hash: string): Promise<boolean> {
  const [sal, esperado] = hash.split(':').map((p) => Buffer.from(p, 'base64'));
  return timingSafeEqual(await scrypt(senha, sal!), esperado!);
}

export interface Usuario { id: string; nome: string; email: string; dono_servidor: boolean; organizador: boolean }

/** No privado, só o dono do servidor cria turmas. No público, quem se inscreveu como organizador. */
export const podeCriarTurma = (u: Pick<Usuario, 'dono_servidor' | 'organizador'>, modo: Modo) => (modo === 'privado' ? u.dono_servidor : u.organizador);

/** O que a própria pessoa vê da conta dela. */
export const verConta = (u: Linha, modo: Modo) => ({
  id: u.id as string, nome: u.nome as string, email: u.email as string, modo,
  donoServidor: u.dono_servidor as boolean, podeCriarTurma: podeCriarTurma(u as Usuario, modo),
});
declare module 'fastify' {
  interface FastifyRequest { usuario: Usuario }
}

/** Cria a conta do dono do servidor. Só age quando ainda não existe nenhum usuário. */
export async function criarPrimeiroUsuario(db: Banco, d: { nome: string; email: string; senha: string }): Promise<boolean> {
  if ((await db.q('SELECT 1 FROM usuarios LIMIT 1')).length) return false;
  if (d.senha.length < 10) throw new Error('ADMIN_PASSWORD precisa ter pelo menos 10 caracteres.');
  await db.q('INSERT INTO usuarios (nome, email, senha_hash, dono_servidor, organizador) VALUES ($1, $2, $3, true, true)', [d.nome, d.email.trim().toLowerCase(), await gerarHash(d.senha)]);
  return true;
}

export function exigirLogin(db: Banco) {
  return async (req: FastifyRequest) => {
    const token = req.cookies[COOKIE];
    const [u] = token
      ? await db.q<Usuario>(
          `SELECT u.id, u.nome, u.email, u.dono_servidor, u.organizador FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
           WHERE s.token_hash = $1 AND s.expira_em > now()`, [resumo(token)])
      : [];
    if (!u) throw new Aviso('Entre com seu e-mail e senha.', 401);
    req.usuario = u;
  };
}

export async function abrirSessao(db: Banco, reply: FastifyReply, seguro: boolean, usuarioId: string) {
  const token = randomBytes(32).toString('base64url');
  await db.q('DELETE FROM sessoes WHERE expira_em < now()');
  await db.q(`INSERT INTO sessoes VALUES ($1, $2, now() + interval '${DIAS} days')`, [resumo(token), usuarioId]);
  reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: seguro, maxAge: DIAS * 86400 });
}

export async function rotasAuth(app: FastifyInstance, { db, modo, seguro }: { db: Banco; modo: Modo; seguro: boolean }) {
  const hashFalso = await gerarHash(randomBytes(12).toString('hex'));
  const texto = (max: number, minLength = 1) => ({ type: 'string', minLength, maxLength: max });

  app.post<{ Body: { email: string; senha: string } }>('/api/login', {
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    schema: { body: { type: 'object', required: ['email', 'senha'], properties: { email: texto(200), senha: texto(200) } } },
  }, async (req, reply) => {
    const [u] = await db.q('SELECT * FROM usuarios WHERE email = $1', [req.body.email.trim().toLowerCase()]);
    // Confere sempre um hash, para o tempo de resposta não revelar quais e-mails existem.
    const ok = await confere(req.body.senha, u?.senha_hash ?? hashFalso);
    if (!u || !ok) throw new Aviso('E-mail ou senha incorretos.', 401);
    await abrirSessao(db, reply, seguro, u.id);
    return verConta(u, modo);
  });

  app.post('/api/logout', async (req, reply) => {
    if (req.cookies[COOKIE]) await db.q('DELETE FROM sessoes WHERE token_hash = $1', [resumo(req.cookies[COOKIE])]);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  const preHandler = exigirLogin(db);
  app.get('/api/eu', { preHandler }, async (req) => verConta(req.usuario, modo));

  app.post<{ Body: { atual: string; nova: string } }>('/api/senha', {
    preHandler,
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    schema: { body: { type: 'object', required: ['atual', 'nova'], properties: { atual: texto(200), nova: texto(200, 10) } } },
  }, async (req, reply) => {
    const [u] = await db.q('SELECT senha_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
    if (!(await confere(req.body.atual, u!.senha_hash))) throw new Aviso('A senha atual não confere.');
    await db.q('UPDATE usuarios SET senha_hash = $2 WHERE id = $1', [req.usuario.id, await gerarHash(req.body.nova)]);
    await db.q('DELETE FROM sessoes WHERE usuario_id = $1', [req.usuario.id]);
    await abrirSessao(db, reply, seguro, req.usuario.id);
    return { ok: true };
  });

  app.post('/api/organizador', { preHandler }, async (req) => {
    if (modo !== 'publico') throw new Aviso('Neste servidor, só o dono cria turmas.', 403);
    const [u] = await db.q('UPDATE usuarios SET organizador = true WHERE id = $1 RETURNING *', [req.usuario.id]);
    return verConta(u!, modo);
  });

  // Sem e-mail no modo privado, quem esquece a senha pede um link ao dono do servidor.
  const exigirDono = (u: Usuario) => {
    if (modo !== 'privado' || !u.dono_servidor) throw new Aviso('Só o dono do servidor pode fazer isso.', 403);
  };
  app.get('/api/contas', { preHandler }, async (req) => {
    exigirDono(req.usuario);
    return db.q(`SELECT u.id, u.nome, u.email, (SELECT count(*) FROM pessoas p WHERE p.usuario_id = u.id) AS turmas FROM usuarios u ORDER BY lower(u.nome)`);
  });
  app.post<{ Params: { id: string } }>('/api/contas/:id/link-senha', {
    preHandler, schema: { params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } } },
  }, async (req) => {
    exigirDono(req.usuario);
    const token = novoToken();
    await db.tx(async (q) => {
      if (!(await q('SELECT 1 FROM usuarios WHERE id = $1 FOR UPDATE', [req.params.id])).length) throw new Aviso('Conta não encontrada.', 404);
      await q('DELETE FROM links_senha WHERE usuario_id = $1 OR expira_em < now()', [req.params.id]);
      await q(`INSERT INTO links_senha VALUES ($1, $2, now() + interval '24 hours')`, [resumo(token), req.params.id]);
    });
    return { token };
  });
  app.post<{ Body: { token: string; nova: string } }>('/api/publico/senha', {
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    schema: { body: { type: 'object', required: ['token', 'nova'], properties: { token: texto(60), nova: texto(200, 10) } } },
  }, async (req) => {
    const senha = await gerarHash(req.body.nova);
    await db.tx(async (q) => {
      const [l] = await q('DELETE FROM links_senha WHERE token_hash = $1 AND expira_em > now() RETURNING usuario_id', [resumo(req.body.token)]);
      if (!l) throw new Aviso('Este link venceu ou já foi usado. Peça outro ao dono do servidor.', 404);
      await q('UPDATE usuarios SET senha_hash = $2 WHERE id = $1', [l.usuario_id, senha]);
      await q('DELETE FROM sessoes WHERE usuario_id = $1', [l.usuario_id]);
    });
    return { ok: true };
  });
}
