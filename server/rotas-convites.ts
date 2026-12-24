import type { FastifyInstance } from 'fastify';
import type { Modulo } from '../shared/modulos.ts';
import { acessar, exigirAdmin, type Modo } from './acesso.ts';
import { abrirSessao, confere, exigirLogin, gerarHash, novoToken, resumo, verConta } from './auth.ts';
import { nomePublico } from './boloes.ts';
import type { Banco, Consulta } from './db.ts';
import { Aviso } from './erros.ts';
import { exigirVaga, idUuid, nomeLimpo } from './rotas-turmas.ts';

const texto = (max: number, minLength = 1) => ({ type: 'string', minLength, maxLength: max });
const params = { type: 'object', properties: { token: { type: 'string', pattern: '^[A-Za-z0-9_-]{24}$' } } };
const config = { rateLimit: { max: 20, timeWindow: '10 minutes' } };
type T = { Params: { token: string } };

/** Convite válido. Vencido, cancelado e inexistente dão a mesma resposta. */
async function ler(q: Consulta, token: string, travar = '') {
  const [c] = await q(`SELECT c.*, t.nome AS turma, p.nome AS para FROM convites c JOIN turmas t ON t.id = c.turma_id
    LEFT JOIN pessoas p ON p.id = c.pessoa_id WHERE c.token_hash = $1 AND c.expira_em > now() ${travar}`, [resumo(token)]);
  if (!c) throw new Aviso('Este convite venceu ou foi cancelado. Peça outro a quem convidou você.', 404);
  return c;
}

/** Liga a conta a um cadastro que já existe na turma, com o histórico dele. */
export const ligarConta = (q: Consulta, pessoaId: string, u: { id: string; email: string }) =>
  q("UPDATE pessoas SET usuario_id = $2, ativo = true, pelo_link = false, pediu_id = NULL, email = CASE email WHEN '' THEN $3 ELSE email END WHERE id = $1 AND usuario_id IS NULL RETURNING id", [pessoaId, u.id, u.email]);

/** Põe a conta na turma do convite. */
export async function entrarNaTurma(q: Consulta, modo: Modo, token: string, u: { id: string; nome: string; email: string }) {
  const c = await ler(q, token, 'FOR UPDATE OF c');
  // A trava na turma faz dois convites simultâneos entrarem um de cada vez.
  await q('SELECT 1 FROM turmas WHERE id = $1 FOR UPDATE', [c.turma_id]);
  if ((await q('SELECT 1 FROM pessoas WHERE turma_id = $1 AND usuario_id = $2', [c.turma_id, u.id])).length) return { turmaId: c.turma_id };
  if (c.pessoa_id) {
    const [p] = await ligarConta(q, c.pessoa_id, u);
    if (!p) throw new Aviso('Este convite já foi usado. Peça outro a quem convidou você.', 409);
    await q('DELETE FROM convites WHERE pessoa_id = $1', [c.pessoa_id]);
  } else {
    await exigirVaga(q, modo, c.turma_id, 1);
    // Quem já tinha pedido para entrar continua com o cadastro que fez pelo link de um evento.
    const [pediu] = await q('SELECT id FROM pessoas WHERE turma_id = $1 AND pediu_id = $2', [c.turma_id, u.id]);
    if (pediu) {
      await ligarConta(q, pediu.id, u);
      return { turmaId: c.turma_id };
    }
    // Um contato com o mesmo e-mail não é ligado sozinho: só o administrador sabe se é a mesma pessoa.
    await q('INSERT INTO pessoas (turma_id, nome, email, usuario_id) VALUES ($1, $2, $3, $4)', [c.turma_id, u.nome, u.email, u.id]);
  }
  return { turmaId: c.turma_id };
}

export async function rotasConvites(app: FastifyInstance, { db, modo, modulos, seguro }: { db: Banco; modo: Modo; modulos: Modulo[]; seguro: boolean }) {
  const preParsing = exigirLogin(db);

  app.post<{ Params: { id: string }; Body: { pessoaId?: string } }>('/api/turmas/:id/convites', {
    preParsing,
    schema: { params: idUuid, body: { type: 'object', additionalProperties: false, properties: { pessoaId: { type: 'string', format: 'uuid' } } } },
  }, async (req) => {
    const a = exigirAdmin(await acessar(db, req.usuario.id, { turma: req.params.id }));
    const token = novoToken();
    return db.turma(a.turmaId, async (q) => {
      const { pessoaId } = req.body;
      if (pessoaId) {
        const [p] = await q('SELECT usuario_id FROM pessoas WHERE id = $1', [pessoaId]);
        if (!p) throw new Aviso('Pessoa não encontrada.', 404);
        if (p.usuario_id) throw new Aviso('Esta pessoa já tem conta na turma.', 409);
        await q('DELETE FROM convites WHERE pessoa_id = $1', [pessoaId]);
      }
      const [c] = await q(`INSERT INTO convites (pessoa_id, token_hash, convidado_por, expira_em) VALUES ($1, $2, $3, now() + interval '7 days')
        RETURNING id, expira_em AS "expiraEm"`, [pessoaId ?? null, resumo(token), req.usuario.nome]);
      return { ...c, token };
    });
  });

  app.delete<{ Params: { id: string } }>('/api/convites/:id', { preParsing, schema: { params: idUuid } }, async (req) => {
    const a = exigirAdmin(await acessar(db, req.usuario.id, { convite: req.params.id }));
    await db.turma(a.turmaId, (q) => q('DELETE FROM convites WHERE id = $1', [req.params.id]));
    return { ok: true };
  });

  app.post<T>('/api/convites/:token/aceitar', { preParsing, config, schema: { params } }, (req) => db.tx((q) => entrarNaTurma(q, modo, req.params.token, req.usuario)));

  app.get<T>('/api/publico/convite/:token', { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } }, schema: { params } }, async (req) => {
    const c = await ler(db.q, req.params.token);
    return { turma: c.turma, convidadoPor: nomePublico(c.convidado_por), para: c.para ? nomePublico(c.para) : null };
  });

  app.post<T & { Body: { nome: string; email: string; senha: string } }>('/api/publico/convite/:token/conta', {
    config,
    schema: {
      params,
      body: {
        type: 'object', required: ['nome', 'email', 'senha'], additionalProperties: false,
        properties: { nome: texto(100), email: { ...texto(200), pattern: '^\\s*[^\\s@]+@[^\\s@]+\\.[^\\s@]+\\s*$' }, senha: texto(200, 10) },
      },
    },
  }, async (req, reply) => {
    // Confere o convite antes do cálculo da senha, que é caro.
    await ler(db.q, req.params.token);
    const email = req.body.email.trim().toLowerCase();
    const senha = await gerarHash(req.body.senha);
    const [pedido] = await db.q('SELECT senha_hash FROM usuarios WHERE email = $1 AND NOT aprovado', [email]);
    if (pedido && !pedido.senha_hash) throw new Aviso('Já existe um pedido de conta com este e-mail, feito pelo Google. Entre com o Google para aceitar o convite.', 409);
    const provada: string | null = pedido && await confere(req.body.senha, pedido.senha_hash) ? pedido.senha_hash : null;
    const { u, turmaId } = await db.tx(async (q) => {
      // Um pedido de conta sem resposta dá lugar à conta criada com o convite. Ninguém confirmou aquele e-mail:
      // sem a mesma senha, pode ser de outra pessoa, e a entrada que ela pediu em outra turma não passa para esta conta.
      await q('DELETE FROM usuarios WHERE email = $1 AND NOT aprovado AND senha_hash IS DISTINCT FROM $2', [email, provada]);
      const [novo] = await q('INSERT INTO usuarios (nome, email, senha_hash) VALUES ($1, $2, $3) ON CONFLICT (email) DO UPDATE SET nome = excluded.nome, senha_hash = excluded.senha_hash, aprovado = true WHERE NOT usuarios.aprovado AND usuarios.google_sub IS NULL RETURNING *', [nomeLimpo(req.body.nome), email, senha]);
      if (!novo) throw new Aviso('Já existe uma conta com este e-mail. Entre com ela para aceitar o convite.', 409);
      return { u: novo, ...(await entrarNaTurma(q, modo, req.params.token, novo as any)) };
    });
    await abrirSessao(db, reply, seguro, u.id);
    return { turmaId, conta: verConta(u, modo, modulos) };
  });
}
