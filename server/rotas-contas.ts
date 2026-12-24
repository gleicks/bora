import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Modo } from './acesso.ts';
import { abrirSessao, derrubar, exigirDono, exigirLogin, exigirSenha, gerarHash, lerSessao, novoToken } from './auth.ts';
import { avisarDono } from './avisos.ts';
import type { Banco, Linha } from './db.ts';
import { concluirEntrada } from './duas-etapas.ts';
import { Aviso } from './erros.ts';
import { enderecoGoogle, identificar, type ConfigGoogle } from './google.ts';
import { entrarNaTurma } from './rotas-convites.ts';
import { idUuid, nomeLimpo } from './rotas-turmas.ts';

/** Pedidos aguardando resposta. Acima disso, um robô não enche o banco. */
const MAX_PENDENTES = 50;
const texto = (max: number, minLength = 1) => ({ type: 'string', minLength, maxLength: max });

export async function exigirEspaco(db: Banco) {
  const [n] = await db.q('SELECT count(*) AS n FROM usuarios WHERE NOT aprovado');
  if (n!.n >= MAX_PENDENTES) throw new Aviso('Há muitos pedidos de conta esperando resposta. Tente de novo outro dia.', 429);
}

/** Cadastro pela tela de entrada, aprovação pelo dono e entrada com o Google. */
export async function rotasContas(app: FastifyInstance, { db, modo, seguro, google }: { db: Banco; modo: Modo; seguro: boolean; google: ConfigGoogle | null }) {
  const preParsing = exigirLogin(db);
  const exigirPrivado = () => { if (modo !== 'privado') throw new Aviso('O cadastro não está aberto neste servidor.', 403); };

  app.get('/api/publico/entrada', async () => ({ google: Boolean(google), cadastro: modo === 'privado' }));

  /** A resposta é a mesma quando o e-mail já tem conta, para não revelar quem usa o servidor. */
  app.post<{ Body: { nome: string; email: string; senha: string } }>('/api/publico/conta', {
    config: { rateLimit: { max: 5, timeWindow: '1 hour' } },
    schema: {
      body: {
        type: 'object', required: ['nome', 'email', 'senha'], additionalProperties: false,
        properties: { nome: texto(100), email: { ...texto(200), pattern: '^\\s*[^\\s@]+@[^\\s@]+\\.[^\\s@]+\\s*$' }, senha: texto(200, 10) },
      },
    },
  }, async (req) => {
    exigirPrivado();
    const nome = nomeLimpo(req.body.nome);
    await exigirEspaco(db);
    const [u] = await db.q('INSERT INTO usuarios (nome, email, senha_hash, aprovado) VALUES ($1, $2, $3, false) ON CONFLICT (email) DO NOTHING RETURNING id', [nome, req.body.email.trim().toLowerCase(), await gerarHash(req.body.senha)]);
    if (u) await avisarDono(db.q, u.id, nome);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/contas/:id/aprovar', { preParsing, schema: { params: idUuid } }, async (req) => {
    exigirDono(req.usuario, modo);
    if (!(await db.q('UPDATE usuarios SET aprovado = true WHERE id = $1 AND NOT aprovado RETURNING id', [req.params.id])).length) throw new Aviso('Este pedido já foi respondido.', 404);
    return { ok: true };
  });
  /** Só recusa pedidos. Uma conta aprovada tem histórico e não some por aqui. */
  app.delete<{ Params: { id: string } }>('/api/contas/:id', { preParsing, schema: { params: idUuid } }, async (req) => {
    exigirDono(req.usuario, modo);
    if (!(await db.q('DELETE FROM usuarios WHERE id = $1 AND NOT aprovado RETURNING id', [req.params.id])).length) throw new Aviso('Este pedido já foi respondido.', 404);
    return { ok: true };
  });

  /** Fecha a entrada de uma conta sem apagar nada: turmas, eventos e pagamentos continuam. Os links pessoais seguem valendo, como os de quem não tem conta. */
  app.post<{ Params: { id: string }; Body: { bloquear: boolean } }>('/api/contas/:id/bloqueio', {
    preParsing, schema: { params: idUuid, body: { type: 'object', required: ['bloquear'], additionalProperties: false, properties: { bloquear: { type: 'boolean' } } } },
  }, async (req) => {
    exigirDono(req.usuario, modo);
    if (req.params.id === req.usuario.id) throw new Aviso('Você não pode bloquear a sua própria conta.', 409);
    await db.tx(async (q) => {
      const r = await q('UPDATE usuarios SET bloqueado_em = CASE WHEN $2::boolean THEN coalesce(bloqueado_em, now()) END WHERE id = $1 AND aprovado AND NOT dono_servidor RETURNING 1', [req.params.id, req.body.bloquear]);
      if (!r.length) throw new Aviso('Conta não encontrada.', 404);
      if (req.body.bloquear) await derrubar(q, req.params.id);
    });
    return { ok: true };
  });

  if (!google) return;

  // Google

  const COOKIE = seguro ? '__Host-google' : 'google';
  interface Tentativa { estado: string; nonce: string; convite?: string; ligar?: string }

  /** Guarda a tentativa neste navegador e devolve o endereço do Google. O retorno só vale se vier do mesmo. */
  function partir(reply: FastifyReply, extra: Pick<Tentativa, 'convite' | 'ligar'>) {
    const t: Tentativa = { estado: novoToken(), nonce: novoToken(), ...extra };
    reply.setCookie(COOKIE, Buffer.from(JSON.stringify(t)).toString('base64url'), { path: '/', httpOnly: true, sameSite: 'lax', secure: seguro, maxAge: 600 });
    return enderecoGoogle(google!, t.estado, t.nonce);
  }
  function retomar(req: FastifyRequest, estado = ''): Tentativa | null {
    try {
      const t = JSON.parse(Buffer.from(req.cookies[COOKIE] ?? '', 'base64url').toString()) as Tentativa;
      const [a, b] = [Buffer.from(t.estado), Buffer.from(estado)];
      return a.length === b.length && timingSafeEqual(a, b) ? t : null;
    } catch {
      return null;
    }
  }

  app.get<{ Querystring: { convite?: string } }>('/api/publico/google', {
    config: { rateLimit: { max: 30, timeWindow: '10 minutes' } },
    schema: { querystring: { type: 'object', properties: { convite: { type: 'string', pattern: '^[A-Za-z0-9_-]{24}$' } } } },
  }, async (req, reply) => reply.redirect(partir(reply, req.query.convite ? { convite: req.query.convite } : {})));

  /**
   * Liga o Google a uma conta que já existe. Só com ela aberta e com a senha: ter o mesmo e-mail não basta,
   * e quem achasse um aparelho aberto deixaria a própria conta Google como porta de entrada.
   */
  app.post<{ Body: { senha: string } }>('/api/google/ligar', {
    preParsing, config: { rateLimit: { max: 20, timeWindow: '10 minutes' } },
    schema: { body: { type: 'object', required: ['senha'], additionalProperties: false, properties: { senha: { type: 'string', maxLength: 200 } } } },
  }, async (req, reply) => {
    await exigirSenha(app, db, req.usuario.id, req.body.senha);
    return { endereco: partir(reply, { ligar: req.usuario.id }) };
  });
  app.delete('/api/google', { preParsing }, async (req) => {
    const r = await db.q('UPDATE usuarios SET google_sub = NULL, google_email = NULL WHERE id = $1 AND senha_hash IS NOT NULL RETURNING id', [req.usuario.id]);
    if (!r.length) throw new Aviso('Sua conta não tem senha. Sem o Google, você não conseguiria entrar.', 409);
    return { ok: true };
  });

  app.get<{ Querystring: { code?: string; state?: string } }>('/api/publico/google/retorno', {
    config: { rateLimit: { max: 30, timeWindow: '10 minutes' } },
    schema: { querystring: { type: 'object', properties: { code: { type: 'string', maxLength: 2000 }, state: { type: 'string', maxLength: 200 } } } },
  }, async (req, reply) => {
    const t = retomar(req, req.query.state);
    reply.clearCookie(COOKIE, { path: '/', secure: seguro });
    const volta = t?.ligar ? '/conta' : t?.convite ? `/convite/${t.convite}` : '/';
    const avisar = (motivo: string) => reply.redirect(`${volta}?google=${motivo}`);
    if (!t || !req.query.code) return avisar('falhou');
    let g;
    try {
      g = await identificar(google, req.query.code, t.nonce);
    } catch (e) {
      console.error('Entrada com o Google falhou:', (e as Error).message);
      return avisar('falhou');
    }

    if (t.ligar) {
      if ((await lerSessao(db, req))?.id !== t.ligar) return avisar('falhou');
      const [outra] = await db.q('SELECT 1 FROM usuarios WHERE google_sub = $1 AND id <> $2', [g.sub, t.ligar]);
      if (outra) return avisar('outra');
      await db.q('UPDATE usuarios SET google_sub = $2, google_email = $3 WHERE id = $1', [t.ligar, g.sub, g.email]);
      return avisar('ligado');
    }

    let [u]: Linha[] = await db.q('SELECT * FROM usuarios WHERE google_sub = $1', [g.sub]);
    if (!u) {
      const [mesmoEmail] = await db.q('SELECT aprovado FROM usuarios WHERE email = $1', [g.email]);
      if (mesmoEmail?.aprovado) return avisar('ligar');
    } else if (u.google_email !== g.email) await db.q('UPDATE usuarios SET google_email = $2 WHERE id = $1', [u.id, g.email]);
    if (u?.bloqueado_em) return avisar('bloqueada');
    if (!u?.aprovado && t.convite) {
      // O convite vale como aprovação: quem administra uma turma já respondeu pela pessoa.
      try {
        const { id, turmaId } = await db.tx(async (q) => {
          const novo = await gravar(q, g, true);
          return { id: novo.id as string, ...(await entrarNaTurma(q, modo, t.convite!, novo as any)) };
        });
        await abrirSessao(db, reply, seguro, id);
        return reply.redirect(`/turmas/${turmaId}`);
      } catch (e) {
        if (!(e instanceof Aviso)) throw e;
        return reply.redirect(volta);
      }
    }
    if (!u) {
      if (modo !== 'privado') return avisar('fechado');
      try { await exigirEspaco(db); } catch { return avisar('cheio'); }
      u = await gravar(db.q, g, false);
      await avisarDono(db.q, u.id, u.nome);
    }
    if (!u.aprovado) return avisar('pendente');
    // O Google prova quem é a pessoa, mas não dispensa o código de quem o ligou.
    return await concluirEntrada(db, reply, seguro, u) === 'codigo' ? avisar('codigo') : reply.redirect(volta);
  });

  /** O e-mail confirmado pelo Google vale mais que um pedido de conta ainda sem resposta, que qualquer um poderia ter feito. */
  async function gravar(q: Banco['q'], g: { sub: string; email: string; nome: string }, aprovado: boolean) {
    const [antigo] = await q('UPDATE usuarios SET aprovado = $2 WHERE google_sub = $1 AND NOT aprovado RETURNING *', [g.sub, aprovado]);
    if (antigo) return antigo;
    const [u] = await q(`INSERT INTO usuarios (nome, email, google_sub, google_email, aprovado) VALUES ($1, $2, $3, $2, $4)
      ON CONFLICT (email) DO UPDATE SET nome = excluded.nome, google_sub = excluded.google_sub, google_email = excluded.google_email, senha_hash = NULL, aprovado = excluded.aprovado WHERE NOT usuarios.aprovado RETURNING *`, [g.nome, g.email, g.sub, aprovado]);
    if (!u) throw new Aviso('Já existe uma conta com este e-mail.', 409);
    return u;
  }
}
