import type { FastifyInstance } from 'fastify';
import { exigirLogin, resumo } from './auth.ts';
import type { Banco, Consulta } from './db.ts';
import { Aviso } from './erros.ts';
import { servicoDePush } from './push.ts';

export interface NovoAviso {
  bolao?: string; evento?: string; enquete?: string;
  /** Abre a tela de quem organiza, e não a página pessoal. */
  gerir?: boolean;
  /** O mesmo aviso não se repete: a chave diz do que ele trata. */
  chave: string;
  titulo: string; texto: string;
}

/**
 * Avisa quem tem conta entre estes cadastros da turma. Os outros continuam recebendo pelo WhatsApp.
 * `menos` é a conta de quem fez a mudança. O aniversariante nunca recebe nada da vaquinha dele.
 */
export const avisar = (q: Consulta, pessoaIds: string[], { chave, texto, ...a }: NovoAviso, menos: string | null = null) => avisarCada(q, pessoaIds.map((pessoaId) => ({ pessoaId, chave, texto })), a, menos);
/** Como `avisar`, com um texto para cada pessoa, em uma ida só ao banco. */
export async function avisarCada(q: Consulta, lista: { pessoaId: string; chave: string; texto: string }[], a: Omit<NovoAviso, 'chave' | 'texto'>, menos: string | null = null) {
  if (!lista.length) return;
  await q(`INSERT INTO avisos (usuario_id, bolao_id, evento_id, enquete_id, gerir, titulo, chave, texto)
    SELECT p.usuario_id, $4, $5, $6, $7, $8, x.chave, x.texto FROM unnest($1::uuid[], $2::text[], $3::text[]) AS x(id, chave, texto) JOIN pessoas p ON p.id = x.id
    WHERE p.usuario_id IS NOT NULL AND p.usuario_id IS DISTINCT FROM $9::uuid
      AND NOT EXISTS (SELECT 1 FROM eventos e WHERE e.id = $5 AND e.modulo = 'vaquinha' AND e.homenageado_id = p.id) ON CONFLICT DO NOTHING`,
    [lista.map((l) => l.pessoaId), lista.map((l) => l.chave), lista.map((l) => l.texto.slice(0, 300)), a.bolao ?? null, a.evento ?? null, a.enquete ?? null, a.gerir ?? false, a.titulo.slice(0, 120), menos]);
}
/** Cadastro de quem organiza. Se essa pessoa saiu da turma, vale quem administra. */
export async function quemOrganiza(q: Consulta, organizadorId: string | null): Promise<string[]> {
  return (await q(`SELECT id FROM pessoas WHERE usuario_id = $1 OR (papel = 'admin' AND NOT EXISTS (SELECT 1 FROM pessoas WHERE usuario_id = $1))`, [organizadorId])).map((p) => p.id as string);
}
/** O dono do servidor sabe na hora que alguém espera resposta. */
export const avisarDono = (q: Consulta, contaId: string, nome: string) => q(`INSERT INTO avisos (usuario_id, turma_id, chave, titulo, texto)
  SELECT id, NULL, $1, 'Pedido de conta', $2 FROM usuarios WHERE dono_servidor ON CONFLICT DO NOTHING`, [`conta:${contaId}`, `${nome} pediu uma conta neste servidor e espera a sua resposta.`]);

/** Avisos que a conta $1 ainda pode ver. Quem saiu da turma perde os dela. O endereço é montado agora, porque um link pessoal pode ter sido trocado. Com as contas da partida fechadas, ele leva à página de pagar. */
const VISIVEIS = `FROM avisos a LEFT JOIN pessoas m ON m.turma_id = a.turma_id AND m.usuario_id = a.usuario_id
  LEFT JOIN boloes b ON b.id = a.bolao_id LEFT JOIN participacoes pa ON pa.bolao_id = b.id AND pa.pessoa_id = m.id
  LEFT JOIN eventos e ON e.id = a.evento_id LEFT JOIN convidados c ON c.evento_id = e.id AND c.pessoa_id = m.id
  LEFT JOIN campanhas k ON k.id = e.campanha_id LEFT JOIN campanha_jogadores j ON j.campanha_id = k.id AND j.pessoa_id = m.id
  LEFT JOIN enquetes x ON x.id = a.enquete_id
  WHERE a.usuario_id = $1 AND (a.turma_id IS NULL OR m.id IS NOT NULL) AND NOT coalesce(e.modulo = 'vaquinha' AND e.homenageado_id = m.id, false)`;
const COLUNAS = `a.id, a.titulo, a.texto, a.criado_em AS em, a.lido_em IS NOT NULL AS lido, CASE
  WHEN b.id IS NOT NULL THEN CASE WHEN a.gerir AND (m.papel = 'admin' OR b.organizador_id = $1) THEN '/boloes/' || b.id ELSE coalesce('/p/' || pa.token, '/b/' || b.token) END
  WHEN x.id IS NOT NULL THEN '/q/' || x.token
  WHEN e.id IS NOT NULL THEN CASE WHEN a.gerir AND (m.papel = 'admin' OR e.organizador_id = $1 OR k.mestre_id = m.id) THEN '/eventos/' || e.id ELSE coalesce(CASE WHEN e.contas_em IS NULL THEN '/m/' || j.token END, '/v/' || c.token, '/e/' || e.token, '/') END
  WHEN a.turma_id IS NOT NULL THEN '/turmas/' || a.turma_id ELSE '/conta' END AS para`;

export interface AvisoVisto { id: number; titulo: string; texto: string; em: string; lido: boolean; para: string }
export const contarAvisos = async (q: Consulta, usuarioId: string): Promise<number> => (await q(`SELECT count(*) AS n ${VISIVEIS} AND a.lido_em IS NULL`, [usuarioId]))[0]!.n;

/** O próximo compromisso da conta, para o widget do aplicativo. A vaquinha não tem hora marcada para ninguém. */
async function proximo(q: Consulta, usuarioId: string) {
  const [e] = await q(`SELECT * FROM (
      SELECT e.titulo, e.em, e.local, coalesce('/m/' || j.token, '/v/' || c.token) AS para FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id JOIN eventos e ON e.id = c.evento_id
        LEFT JOIN campanha_jogadores j ON j.campanha_id = e.campanha_id AND j.pessoa_id = c.pessoa_id
        WHERE p.usuario_id = $1 AND e.status = 'marcado' AND e.modulo <> 'vaquinha' AND e.em > now() AND c.resposta IS DISTINCT FROM 'nao'
      UNION ALL SELECT b.titulo, b.sorteio_em, 'Sorteio', '/p/' || x.token FROM participacoes x JOIN pessoas p ON p.id = x.pessoa_id JOIN boloes b ON b.id = x.bolao_id
        WHERE p.usuario_id = $1 AND b.status IN ('aberto', 'fechado') AND b.sorteio_em > now()) t ORDER BY em LIMIT 1`, [usuarioId]);
  return (e ?? null) as unknown as { titulo: string; em: string; local: string; para: string } | null;
}

export async function rotasAvisos(app: FastifyInstance, { db }: { db: Banco }) {
  app.addHook('preParsing', exigirLogin(db));
  const push = await servicoDePush(db);

  app.get('/api/avisos', async (req) => ({ avisos: (await db.q(`SELECT ${COLUNAS} ${VISIVEIS} ORDER BY a.id DESC LIMIT 60`, [req.usuario.id])) as unknown as AvisoVisto[], chavePush: push.chave }));

  /** Até o último que apareceu na tela: um aviso que chegou depois continua novo. */
  app.post<{ Body: { ate: number } }>('/api/avisos/lidos', {
    schema: { body: { type: 'object', required: ['ate'], additionalProperties: false, properties: { ate: { type: 'integer', minimum: 0 } } } },
  }, async (req) => {
    await db.q('UPDATE avisos SET lido_em = now() WHERE usuario_id = $1 AND id <= $2 AND lido_em IS NULL', [req.usuario.id, req.body.ate]);
    return { avisos: await contarAvisos(db.q, req.usuario.id) };
  });

  /**
   * O que o navegador e o aplicativo mostram na tela do aparelho. `depois` é o último que ele já mostrou.
   * Um número que o banco ainda não alcançou veio de antes de uma cópia de segurança voltar. Respeitar esse número calaria o aparelho por semanas.
   */
  app.get<{ Querystring: { depois?: string } }>('/api/avisos/novos', { schema: { querystring: { type: 'object', properties: { depois: { type: 'string', pattern: '^[0-9]{1,15}$' } } } } }, async (req) => ({
    avisos: (await db.q(`SELECT ${COLUNAS} ${VISIVEIS} AND a.lido_em IS NULL AND a.id > CASE WHEN $2::bigint <= (SELECT last_value FROM avisos_id_seq) THEN $2::bigint ELSE 0 END AND a.criado_em > now() - interval '2 days' ORDER BY a.id DESC LIMIT 5`, [req.usuario.id, Number(req.query.depois ?? 0)])) as unknown as AvisoVisto[],
    proximo: await proximo(db.q, req.usuario.id),
  }));

  /** Liga ou desliga os avisos na tela deste navegador. O cadastro pertence à sessão: sair da conta também desliga. */
  app.post<{ Body: { endereco: string; ligar: boolean } }>('/api/aparelhos', {
    schema: { body: { type: 'object', required: ['endereco', 'ligar'], additionalProperties: false, properties: { endereco: { type: 'string', maxLength: 1000 }, ligar: { type: 'boolean' } } } },
  }, async (req) => {
    const { endereco, ligar } = req.body;
    if (!ligar) {
      await db.q('DELETE FROM aparelhos USING sessoes s WHERE endereco = $1 AND s.token_hash = sessao_hash AND s.usuario_id = $2', [endereco, req.usuario.id]);
      return { ok: true };
    }
    if (!push.aceita(endereco)) throw new Aviso('Este navegador usa um serviço de avisos que o BORA não conhece.');
    // Uma sessão é um navegador: o endereço que ele tinha antes não serve mais.
    await db.q('DELETE FROM aparelhos WHERE sessao_hash = $1', [resumo(req.cookies[app.cookieSessao]!)]);
    await db.q('INSERT INTO aparelhos (endereco, sessao_hash) VALUES ($1, $2) ON CONFLICT (endereco) DO UPDATE SET sessao_hash = excluded.sessao_hash', [endereco, resumo(req.cookies[app.cookieSessao]!)]);
    return { ok: true };
  });
}
