import type { FastifyInstance, FastifyRequest } from 'fastify';
import { acessar, type Alvo } from './acesso.ts';
import { exigirLogin, lerSessao, novoToken } from './auth.ts';
import { avisar } from './avisos.ts';
import { nomePublico } from './boloes.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import { dataHora as escrever } from './eventos.ts';
import { dataHora, objeto, texto, uuid } from './rotas-eventos.ts';
import { idUuid, nomeLimpo } from './rotas-turmas.ts';

export type Voto = 'sim' | 'talvez' | 'nao';
const token = { type: 'string', pattern: '^[A-Za-z0-9_-]{24}$' };
type Id = { Params: { id: string } };
type T = { Params: { token: string } };
const MAX_ABERTAS = 20;
/** Um robô com o link não enche a enquete. */
const MAX_VOTANTES = 100;

/** Todo mundo com o link vê as datas e quem pode em cada uma. `gere` só vale para quem criou e para quem administra. */
async function verEnquete(q: Consulta, id: string, usuarioId?: string) {
  const [e] = await q('SELECT x.*, t.nome AS turma, o.nome AS organizador FROM enquetes x JOIN turmas t ON t.id = x.turma_id LEFT JOIN pessoas o ON o.turma_id = x.turma_id AND o.usuario_id = x.organizador_id WHERE x.id = $1', [id]);
  if (!e) throw naoEncontrado('Enquete');
  const datas = await q('SELECT id, em FROM enquete_datas WHERE enquete_id = $1 ORDER BY em', [id]);
  const votantes = await q(`SELECT v.id, v.nome, v.pessoa_id, (SELECT coalesce(json_object_agg(y.data_id, y.voto), '{}') FROM enquete_votos y WHERE y.votante_id = v.id) AS votos FROM enquete_votantes v WHERE v.enquete_id = $1 ORDER BY v.criado_em, v.id`, [id]);
  const [eu] = usuarioId ? await q('SELECT id, nome, papel FROM pessoas WHERE usuario_id = $1', [usuarioId]) : [];
  const gere = Boolean(eu && (eu.papel === 'admin' || e.organizador_id === usuarioId));
  return {
    titulo: e.titulo as string, turma: e.turma as string, organizador: e.organizador ? nomePublico(e.organizador) : null, encerradaEm: e.encerrada_em as Date | null, escolhida: e.escolhida as Date | null,
    /** Primeiro nome de quem está com a conta aberta e é da turma. */
    membro: eu ? (eu.nome as string).split(' ')[0]! : null,
    gestao: gere ? { id: e.id as string, turmaId: e.turma_id as string } : null,
    datas: datas.map((d) => ({ id: d.id as string, em: d.em as Date, passou: +new Date(d.em) < Date.now() })),
    votantes: votantes.map((v) => ({ id: v.id as string, nome: nomePublico(v.nome), eu: Boolean(eu && v.pessoa_id === eu.id), votos: v.votos as Record<string, Voto> })),
  };
}
export type Enquete = Awaited<ReturnType<typeof verEnquete>>;

/** Enquete de data: a turma vota antes de o evento existir. */
export async function rotasEnquetes(app: FastifyInstance, { db }: { db: Banco }) {
  const preParsing = exigirLogin(db);

  app.post<Id & { Body: { titulo: string; datas: string[] } }>('/api/turmas/:id/enquetes', {
    preParsing, schema: { params: idUuid, body: objeto({ titulo: texto(80, 1), datas: { type: 'array', minItems: 2, maxItems: 10, uniqueItems: true, items: dataHora } }, ['titulo', 'datas']) },
  }, async (req) => {
    const a = await acessar(db, req.usuario.id, { turma: req.params.id });
    const titulo = req.body.titulo.trim();
    const datas = [...new Set(req.body.datas.map((d) => +new Date(d)))].map((d) => new Date(d));
    if (datas.length < 2) throw new Aviso('Escolha pelo menos duas datas diferentes.');
    if (datas.some((d) => +d < Date.now())) throw new Aviso('Uma das datas já passou. Escolha datas daqui para a frente.');
    return db.turma(a.turmaId, async (q) => {
      if ((await q('SELECT count(*) AS n FROM enquetes WHERE encerrada_em IS NULL'))[0]!.n >= MAX_ABERTAS) throw new Aviso(`A turma já tem ${MAX_ABERTAS} enquetes abertas. Encerre alguma antes.`, 409);
      const t = novoToken();
      const [e] = await q('INSERT INTO enquetes (token, titulo, organizador_id) VALUES ($1, $2, $3) RETURNING id', [t, titulo, req.usuario.id]);
      await q('INSERT INTO enquete_datas (enquete_id, em) SELECT $1, * FROM unnest($2::timestamptz[])', [e!.id, datas]);
      await avisar(q, (await q('SELECT id FROM pessoas WHERE usuario_id IS NOT NULL')).map((p) => p.id), { enquete: e!.id, chave: `enquete:${e!.id}`, titulo, texto: `${nomePublico(req.usuario.nome)} quer saber em que dia você pode. Vote nas datas.` }, req.usuario.id);
      return { token: t };
    });
  });

  /** Confere quem pede, trava a enquete, altera e devolve a tela atualizada. */
  async function alterar(req: FastifyRequest<Id>, fn: (q: Consulta, e: Linha) => Promise<unknown>) {
    const alvo: Alvo = { enquete: req.params.id };
    const a = await acessar(db, req.usuario.id, alvo);
    if (!a.gere) throw new Aviso('Só quem criou a enquete ou administra a turma pode fazer isso.', 403);
    return db.turma(a.turmaId, async (q) => {
      const [e] = await q('SELECT * FROM enquetes WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!e) throw naoEncontrado('Enquete');
      return fn(q, e);
    });
  }
  /** Encerra com uma data escolhida, encerra sem nenhuma ou reabre. */
  app.post<Id & { Body: { aberta: boolean; dataId?: string | null } }>('/api/enquetes/:id/situacao', {
    preParsing, schema: { params: idUuid, body: objeto({ aberta: { type: 'boolean' }, dataId: { ...uuid, nullable: true } }, ['aberta']) },
  }, (req) => alterar(req, async (q, e) => {
    const { aberta, dataId } = req.body;
    const [d] = !aberta && dataId ? await q('SELECT em FROM enquete_datas WHERE id = $1 AND enquete_id = $2', [dataId, e.id]) : [];
    if (!aberta && dataId && !d) throw naoEncontrado('Data');
    await q('UPDATE enquetes SET encerrada_em = CASE WHEN $2 THEN NULL ELSE now() END, escolhida = $3 WHERE id = $1', [e.id, aberta, d?.em ?? null]);
    if (d) await avisar(q, (await q('SELECT id FROM pessoas WHERE usuario_id IS NOT NULL')).map((p) => p.id), { enquete: e.id, chave: `escolhida:${e.id}:${+new Date(d.em)}`, titulo: e.titulo, texto: `A data escolhida foi ${escrever(d.em)}.` }, req.usuario.id);
    return verEnquete(q, e.id, req.usuario.id);
  }));
  app.delete<Id>('/api/enquetes/:id', { preParsing, schema: { params: idUuid } }, (req) => alterar(req, async (q, e) => {
    await q('DELETE FROM enquetes WHERE id = $1', [e.id]);
    return { ok: true };
  }));

  // Página da enquete, aberta por link secreto

  const params = { type: 'object', properties: { token } };
  async function achar(t: string) {
    const [e] = await db.q('SELECT id, turma_id FROM enquetes WHERE token = $1', [t]);
    if (!e) throw naoEncontrado('Enquete');
    return { id: e.id as string, turmaId: e.turma_id as string };
  }
  app.get<T>('/api/publico/enquete/:token', { schema: { params } }, async (req) => {
    const e = await achar(req.params.token);
    const u = await lerSessao(db, req);
    return db.turma(e.turmaId, (q) => verEnquete(q, e.id, u?.id));
  });

  /** Quem tem conta vota como a pessoa que é na turma. Quem não tem digita o nome e guarda um código, que serve para mudar o voto depois. */
  app.post<T & { Body: { nome?: string; codigo?: string; votos: { data: string; voto: Voto }[] } }>('/api/publico/enquete/:token/votos', {
    schema: {
      params, body: objeto({ nome: texto(60), codigo: token, votos: { type: 'array', minItems: 1, maxItems: 10, items: objeto({ data: uuid, voto: { enum: ['sim', 'talvez', 'nao'] } }, ['data', 'voto']) } }, ['votos']),
    },
    config: { rateLimit: { max: 30, timeWindow: '10 minutes' } },
  }, async (req) => {
    const e = await achar(req.params.token);
    const u = await lerSessao(db, req);
    const { nome, codigo, votos } = req.body;
    return db.turma(e.turmaId, async (q) => {
      const [x] = await q('SELECT encerrada_em FROM enquetes WHERE id = $1 FOR UPDATE', [e.id]);
      if (!x) throw naoEncontrado('Enquete');
      if (x.encerrada_em) throw new Aviso('Esta enquete já foi encerrada.', 409);
      const [eu] = u ? await q('SELECT id, nome FROM pessoas WHERE usuario_id = $1', [u.id]) : [];
      let [v] = eu ? await q('SELECT id, token FROM enquete_votantes WHERE enquete_id = $1 AND pessoa_id = $2', [e.id, eu.id])
        : codigo ? await q('SELECT id, token FROM enquete_votantes WHERE enquete_id = $1 AND token = $2 AND pessoa_id IS NULL', [e.id, codigo]) : [];
      if (!v) {
        if ((await q('SELECT count(*) AS n FROM enquete_votantes WHERE enquete_id = $1', [e.id]))[0]!.n >= MAX_VOTANTES) throw new Aviso(`Esta enquete já tem ${MAX_VOTANTES} votos, que é o limite.`, 409);
        [v] = await q('INSERT INTO enquete_votantes (enquete_id, pessoa_id, nome, token) VALUES ($1, $2, $3, $4) RETURNING id, token', [e.id, eu?.id ?? null, eu?.nome ?? nomeLimpo(nome ?? ''), novoToken()]);
      }
      await q(`INSERT INTO enquete_votos (enquete_id, votante_id, data_id, voto) SELECT $1, $2, d.id, y.voto FROM unnest($3::uuid[], $4::text[]) AS y(data, voto) JOIN enquete_datas d ON d.id = y.data AND d.enquete_id = $1
        ON CONFLICT (votante_id, data_id) DO UPDATE SET voto = excluded.voto`, [e.id, v!.id, votos.map((y) => y.data), votos.map((y) => y.voto)]);
      return { enquete: await verEnquete(q, e.id, u?.id), votanteId: v!.id as string, codigo: eu ? null : v!.token as string };
    });
  });
}
