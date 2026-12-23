import type { FastifyInstance } from 'fastify';
import { normalizarChave, type TipoPix } from '../shared/pix.ts';
import { exigirLogin } from './auth.ts';
import type { Banco, Consulta } from './db.ts';
import { Aviso, naoEncontrado, validar } from './erros.ts';

const texto = (max: number, minLength = 0) => ({ type: 'string', maxLength: max, minLength });
export const idUuid = { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } };

const camposGrupo = {
  type: 'object', required: ['nome'], additionalProperties: false,
  properties: {
    nome: texto(80, 1), descricao: texto(300),
    pixTipo: { enum: ['cpf', 'cnpj', 'celular', 'email', 'aleatoria', ''] },
    pixChave: texto(100), pixTitular: texto(80), pixCidade: texto(60),
  },
};
const camposPessoa = {
  type: 'object', required: ['nome'], additionalProperties: false,
  properties: { nome: texto(100, 1), telefone: texto(30), email: texto(200), observacao: texto(500), ativo: { type: 'boolean' } },
};

interface CorpoGrupo { nome: string; descricao?: string; pixTipo?: TipoPix | ''; pixChave?: string; pixTitular?: string; pixCidade?: string }
interface CorpoPessoa { nome: string; telefone?: string; email?: string; observacao?: string; ativo?: boolean }

function nomeLimpo(nome: string): string {
  const n = nome.trim().replace(/\s+/g, ' ');
  if (!n) throw new Aviso('Informe o nome.');
  return n;
}

/** Guarda só dígitos, com o 55 do Brasil, no formato que o WhatsApp usa. */
export function telefoneLimpo(t = ''): string {
  // O zero da discagem interurbana (043...) não faz parte do número.
  const d = t.replace(/\D/g, '').replace(/^0+/, '');
  if (!d) return '';
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if (d.length >= 12 && d.length <= 15) return d;
  throw new Aviso(`O telefone ${t} parece incompleto. Informe com DDD, como 43 99999-0000.`);
}

function pix(c: CorpoGrupo): [string | null, string | null, string, string] {
  const titular = c.pixTitular?.trim() ?? '';
  const cidade = c.pixCidade?.trim() ?? '';
  if (!c.pixTipo || !c.pixChave?.trim()) return [null, null, titular, cidade];
  if (!titular) throw new Aviso('Informe o nome do titular da chave Pix.');
  return [c.pixTipo, validar(() => normalizarChave(c.pixTipo as TipoPix, c.pixChave!)), titular, cidade];
}

export async function grupoDoUsuario(q: Consulta, id: string, usuarioId: string) {
  const [g] = await q('SELECT * FROM grupos WHERE id = $1 AND dono_id = $2', [id, usuarioId]);
  if (!g) throw naoEncontrado('Grupo');
  return g;
}

/** Resumo dos bolões para as listas. */
export const SQL_RESUMO = `SELECT b.id, b.titulo, b.loteria, b.concurso, b.sorteio_em AS "sorteioEm", b.pagar_ate AS "pagarAte",
    b.valor_cota AS "valorCota", b.status, b.premio, g.id AS "grupoId", g.nome AS grupo,
    (SELECT count(*) FROM participacoes p WHERE p.bolao_id = b.id) AS pessoas,
    (SELECT count(*) FROM participacoes p WHERE p.bolao_id = b.id AND p.pagamento = 'pago') AS pagos,
    (SELECT count(*) FROM participacoes p WHERE p.bolao_id = b.id AND p.pagamento = 'em_analise') AS "emAnalise",
    (SELECT coalesce(sum(p.cotas), 0) FROM participacoes p WHERE p.bolao_id = b.id AND p.pagamento = 'pago') AS "cotasPagas",
    (SELECT count(*) FROM jogos j WHERE j.bolao_id = b.id) AS jogos
  FROM boloes b JOIN grupos g ON g.id = b.grupo_id`;

export async function rotasGrupos(app: FastifyInstance, { db }: { db: Banco }) {
  app.addHook('preHandler', exigirLogin(db));

  app.get('/api/painel', async (req) => {
    const boloes = await db.q(`${SQL_RESUMO} WHERE g.dono_id = $1 ORDER BY b.sorteio_em`, [req.usuario.id]);
    const grupos = await db.q(`SELECT g.id, g.nome, g.descricao, g.pix_chave IS NOT NULL AS "temPix",
        (SELECT count(*) FROM pessoas p WHERE p.grupo_id = g.id AND p.ativo) AS pessoas,
        (SELECT count(*) FROM boloes b WHERE b.grupo_id = g.id) AS boloes
      FROM grupos g WHERE g.dono_id = $1 ORDER BY lower(g.nome)`, [req.usuario.id]);
    return { boloes, grupos };
  });

  app.post<{ Body: CorpoGrupo }>('/api/grupos', { schema: { body: camposGrupo } }, async (req) => {
    const c = req.body;
    const [g] = await db.q(`INSERT INTO grupos (dono_id, nome, descricao, pix_tipo, pix_chave, pix_titular, pix_cidade)
      VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [req.usuario.id, nomeLimpo(c.nome), c.descricao?.trim() ?? '', ...pix(c)]);
    return g;
  });

  app.get<{ Params: { id: string } }>('/api/grupos/:id', { schema: { params: idUuid } }, async (req) => {
    const g = await grupoDoUsuario(db.q, req.params.id, req.usuario.id);
    return {
      id: g.id, nome: g.nome, descricao: g.descricao,
      pixTipo: g.pix_tipo ?? '', pixChave: g.pix_chave ?? '', pixTitular: g.pix_titular, pixCidade: g.pix_cidade,
      pessoas: await db.q(`SELECT p.id, p.nome, p.telefone, p.email, p.observacao, p.ativo,
          (SELECT count(*) FROM participacoes x WHERE x.pessoa_id = p.id) AS boloes
        FROM pessoas p WHERE p.grupo_id = $1 ORDER BY p.ativo DESC, lower(p.nome)`, [g.id]),
      boloes: await db.q(`${SQL_RESUMO} WHERE g.id = $1 ORDER BY b.sorteio_em DESC`, [g.id]),
    };
  });

  app.put<{ Params: { id: string }; Body: CorpoGrupo }>('/api/grupos/:id', { schema: { params: idUuid, body: camposGrupo } }, async (req) => {
    await grupoDoUsuario(db.q, req.params.id, req.usuario.id);
    const c = req.body;
    await db.q(`UPDATE grupos SET nome = $2, descricao = $3, pix_tipo = $4, pix_chave = $5, pix_titular = $6, pix_cidade = $7 WHERE id = $1`,
      [req.params.id, nomeLimpo(c.nome), c.descricao?.trim() ?? '', ...pix(c)]);
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/grupos/:id', { schema: { params: idUuid } }, async (req) => {
    await grupoDoUsuario(db.q, req.params.id, req.usuario.id);
    if ((await db.q('SELECT 1 FROM boloes WHERE grupo_id = $1 LIMIT 1', [req.params.id])).length) {
      throw new Aviso('Este grupo tem bolões registrados e não pode ser excluído.', 409);
    }
    await db.q('DELETE FROM grupos WHERE id = $1', [req.params.id]);
    return { ok: true };
  });

  app.post<{ Params: { id: string }; Body: { pessoas: CorpoPessoa[] } }>('/api/grupos/:id/pessoas', {
    schema: {
      params: idUuid,
      body: { type: 'object', required: ['pessoas'], properties: { pessoas: { type: 'array', minItems: 1, maxItems: 300, items: camposPessoa } } },
    },
  }, async (req) => {
    await grupoDoUsuario(db.q, req.params.id, req.usuario.id);
    await db.tx(async (q) => {
      for (const p of req.body.pessoas) {
        await q('INSERT INTO pessoas (grupo_id, nome, telefone, email, observacao) VALUES ($1, $2, $3, $4, $5)',
          [req.params.id, nomeLimpo(p.nome), telefoneLimpo(p.telefone), p.email?.trim() ?? '', p.observacao?.trim() ?? '']);
      }
    });
    return { incluidas: req.body.pessoas.length };
  });

  const pessoaDoUsuario = async (id: string, usuarioId: string) => {
    const [p] = await db.q('SELECT p.* FROM pessoas p JOIN grupos g ON g.id = p.grupo_id WHERE p.id = $1 AND g.dono_id = $2', [id, usuarioId]);
    if (!p) throw naoEncontrado('Contato');
    return p;
  };

  app.put<{ Params: { id: string }; Body: CorpoPessoa }>('/api/pessoas/:id', { schema: { params: idUuid, body: camposPessoa } }, async (req) => {
    const atual = await pessoaDoUsuario(req.params.id, req.usuario.id);
    const p = req.body;
    await db.q('UPDATE pessoas SET nome = $2, telefone = $3, email = $4, observacao = $5, ativo = $6 WHERE id = $1',
      [req.params.id, nomeLimpo(p.nome), telefoneLimpo(p.telefone), p.email?.trim() ?? '', p.observacao?.trim() ?? '', p.ativo ?? atual.ativo]);
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/pessoas/:id', { schema: { params: idUuid } }, async (req) => {
    await pessoaDoUsuario(req.params.id, req.usuario.id);
    if ((await db.q('SELECT 1 FROM participacoes WHERE pessoa_id = $1 LIMIT 1', [req.params.id])).length) {
      throw new Aviso('Esta pessoa já participou de bolões. Desative o contato para manter o histórico.', 409);
    }
    await db.q('DELETE FROM pessoas WHERE id = $1', [req.params.id]);
    return { ok: true };
  });
}
