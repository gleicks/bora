import type { FastifyInstance } from 'fastify';
import { normalizarChave, type TipoPix } from '../shared/pix.ts';
import { acessar, exigirAdmin, LIMITES, type Modo } from './acesso.ts';
import { exigirLogin, podeCriarTurma } from './auth.ts';
import { registrar } from './boloes.ts';
import type { Banco, Consulta } from './db.ts';
import { Aviso, validar } from './erros.ts';

const texto = (max: number, minLength = 0) => ({ type: 'string', maxLength: max, minLength });
export const idUuid = { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } };

export const camposPix = {
  pixTipo: { enum: ['cpf', 'cnpj', 'celular', 'email', 'aleatoria', ''] },
  pixChave: texto(100), pixTitular: texto(80), pixCidade: texto(60),
};
export interface CorpoPix { pixTipo?: TipoPix | ''; pixChave?: string; pixTitular?: string; pixCidade?: string }

const camposTurma = {
  type: 'object', required: ['nome'], additionalProperties: false,
  properties: {
    nome: texto(80, 1), descricao: texto(300), ...camposPix,
  },
};
const camposPessoa = {
  type: 'object', required: ['nome'], additionalProperties: false,
  properties: { nome: texto(100, 1), telefone: texto(30), email: texto(200), observacao: texto(500), ativo: { type: 'boolean' } },
};

interface CorpoTurma extends CorpoPix { nome: string; descricao?: string }
interface CorpoPessoa { nome: string; telefone?: string; email?: string; observacao?: string; ativo?: boolean }

export function nomeLimpo(nome: string): string {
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

export function pix(c: CorpoPix): [string | null, string | null, string, string] {
  const titular = c.pixTitular?.trim() ?? '';
  const cidade = c.pixCidade?.trim() ?? '';
  if (!c.pixTipo || !c.pixChave?.trim()) return [null, null, titular, cidade];
  if (!titular) throw new Aviso('Informe o nome do titular da chave Pix.');
  return [c.pixTipo, validar(() => normalizarChave(c.pixTipo as TipoPix, c.pixChave!)), titular, cidade];
}

/** No servidor público, cada turma tem um limite de pessoas. Quem está inativo e sem conta não ocupa vaga. */
export async function exigirVaga(q: Consulta, modo: Modo, turmaId: string, novas: number) {
  if (modo !== 'publico') return;
  await q('SELECT 1 FROM turmas WHERE id = $1 FOR UPDATE', [turmaId]);
  const [n] = await q('SELECT count(*) AS n FROM pessoas WHERE turma_id = $1 AND (ativo OR usuario_id IS NOT NULL)', [turmaId]);
  if (n!.n + novas > LIMITES.pessoas) throw new Aviso(`Cada turma pode ter até ${LIMITES.pessoas} pessoas. Esta já tem ${n!.n}.`, 409);
}

/** Uma turma nunca fica sem administrador. */
async function exigirOutroAdmin(q: Consulta, turmaId: string, pessoaId: string) {
  await q('SELECT 1 FROM turmas WHERE id = $1 FOR UPDATE', [turmaId]);
  const [p] = await q(`SELECT papel, (SELECT count(*) FROM pessoas o WHERE o.papel = 'admin' AND o.id <> p.id AND o.turma_id = p.turma_id) AS outros FROM pessoas p WHERE id = $1`, [pessoaId]);
  if (p?.papel === 'admin' && !p.outros) throw new Aviso('A turma precisa de pelo menos um administrador. Escolha outro antes.', 409);
}

/** Resumo dos bolões das turmas de uma conta ($1). Quem não gere recebe só o caminho para a página de participante. */
const SQL_BOLOES = `SELECT x.*, CASE WHEN x.gere THEN x.analise END AS "emAnalise" FROM (
  SELECT b.id, b.token, b.titulo, b.loteria, b.concurso, b.sorteio_em AS "sorteioEm", b.pagar_ate AS "pagarAte",
    b.valor_cota AS "valorCota", b.status, b.premio, t.id AS "turmaId", t.nome AS turma,
    coalesce(m.papel = 'admin' OR b.organizador_id = $1, false) AS gere, eu.token AS "meuToken", eu.pagamento AS "meuPagamento",
    (SELECT count(*) FROM participacoes p WHERE p.bolao_id = b.id) AS pessoas,
    (SELECT count(*) FROM participacoes p WHERE p.bolao_id = b.id AND p.pagamento = 'pago') AS pagos,
    (SELECT count(*) FROM participacoes p WHERE p.bolao_id = b.id AND p.pagamento = 'em_analise') AS analise,
    (SELECT coalesce(sum(p.cotas), 0) FROM participacoes p WHERE p.bolao_id = b.id AND p.pagamento = 'pago') AS "cotasPagas",
    (SELECT count(*) FROM jogos j WHERE j.bolao_id = b.id) AS jogos
  FROM boloes b JOIN turmas t ON t.id = b.turma_id JOIN pessoas m ON m.turma_id = t.id AND m.usuario_id = $1
  LEFT JOIN participacoes eu ON eu.bolao_id = b.id AND eu.pessoa_id = m.id) x`;

export async function rotasTurmas(app: FastifyInstance, { db, modo }: { db: Banco; modo: Modo }) {
  app.addHook('preHandler', exigirLogin(db));
  type Id = { Params: { id: string } };

  app.get('/api/inicio', async (req) => ({
    boloes: await db.q(`${SQL_BOLOES} ORDER BY "sorteioEm"`, [req.usuario.id]),
    turmas: await db.q(`SELECT t.id, t.nome, t.descricao, m.papel, t.pix_chave IS NOT NULL AS "temPix",
        (SELECT count(*) FROM pessoas p WHERE p.turma_id = t.id AND p.ativo) AS pessoas,
        (SELECT count(*) FROM boloes b WHERE b.turma_id = t.id) AS boloes
      FROM turmas t JOIN pessoas m ON m.turma_id = t.id AND m.usuario_id = $1 ORDER BY lower(t.nome)`, [req.usuario.id]),
  }));

  app.post<{ Body: CorpoTurma }>('/api/turmas', { schema: { body: camposTurma } }, async (req) => {
    const c = req.body;
    if (!podeCriarTurma(req.usuario, modo)) {
      throw new Aviso(modo === 'privado' ? 'Neste servidor, só o dono cria turmas.' : 'Inscreva-se como organizador para criar turmas.', 403);
    }
    return db.tx(async (q) => {
      await q('SELECT 1 FROM usuarios WHERE id = $1 FOR UPDATE', [req.usuario.id]);
      const [n] = await q('SELECT count(*) AS n FROM turmas WHERE criador_id = $1', [req.usuario.id]);
      if (modo === 'publico' && n!.n >= LIMITES.turmas) throw new Aviso(`Cada conta pode criar até ${LIMITES.turmas} turmas.`, 409);
      const [t] = await q(`INSERT INTO turmas (criador_id, nome, descricao, pix_tipo, pix_chave, pix_titular, pix_cidade)
        VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [req.usuario.id, nomeLimpo(c.nome), c.descricao?.trim() ?? '', ...pix(c)]);
      await q(`INSERT INTO pessoas (turma_id, nome, email, usuario_id, papel) VALUES ($1, $2, $3, $4, 'admin')`, [t!.id, req.usuario.nome, req.usuario.email, req.usuario.id]);
      return { id: t!.id };
    });
  });

  app.get<Id>('/api/turmas/:id', { schema: { params: idUuid } }, async (req) => {
    const a = await acessar(db, req.usuario.id, { turma: req.params.id });
    return db.turma(a.turmaId, async (q) => {
      const [t] = await q('SELECT * FROM turmas');
      // Telefone, e-mail, observação e Pix só vão para quem administra.
      const pessoas = await q(`SELECT p.id, p.nome, p.papel, p.ativo, p.usuario_id IS NOT NULL AS "temConta"
          ${a.admin ? ', p.telefone, p.email, p.observacao, (SELECT count(*) FROM participacoes x WHERE x.pessoa_id = p.id) AS boloes' : ''}
        FROM pessoas p ${a.admin ? '' : 'WHERE p.ativo OR p.usuario_id IS NOT NULL'} ORDER BY p.ativo DESC, lower(p.nome)`);
      return {
        id: t!.id, nome: t!.nome, descricao: t!.descricao, admin: a.admin, criador: t!.criador_id === req.usuario.id, minhaPessoaId: a.pessoaId,
        temPix: Boolean(t!.pix_chave),
        pix: a.admin ? { pixTipo: t!.pix_tipo ?? '', pixChave: t!.pix_chave ?? '', pixTitular: t!.pix_titular, pixCidade: t!.pix_cidade } : null,
        pessoas,
        boloes: await q(`${SQL_BOLOES} ORDER BY "sorteioEm" DESC`, [req.usuario.id]),
        convites: a.admin ? await q(`SELECT c.id, c.convidado_por AS "convidadoPor", c.expira_em AS "expiraEm", p.nome AS para
          FROM convites c LEFT JOIN pessoas p ON p.id = c.pessoa_id WHERE c.expira_em > now() ORDER BY c.criado_em DESC`) : [],
      };
    });
  });

  app.put<Id & { Body: CorpoTurma }>('/api/turmas/:id', { schema: { params: idUuid, body: camposTurma } }, async (req) => {
    const a = exigirAdmin(await acessar(db, req.usuario.id, { turma: req.params.id }));
    const c = req.body;
    await db.turma(a.turmaId, async (q) => {
      const [antes] = await q('SELECT pix_chave FROM turmas FOR UPDATE');
      const [tipo, chave, titular, cidade] = pix(c);
      await q('UPDATE turmas SET nome = $2, descricao = $3, pix_tipo = $4, pix_chave = $5, pix_titular = $6, pix_cidade = $7 WHERE id = $1',
        [a.turmaId, nomeLimpo(c.nome), c.descricao?.trim() ?? '', tipo, chave, titular, cidade]);
      if (chave === antes!.pix_chave) return;
      // Quem está pagando precisa saber que o destino mudou.
      for (const b of await q(`SELECT id FROM boloes WHERE status = 'aberto' AND pix_chave IS NULL`)) {
        await registrar(q, b.id, req.usuario.nome, chave ? 'Alterou a chave Pix da turma, que recebe os pagamentos.' : 'Removeu a chave Pix da turma.');
      }
    });
    return { ok: true };
  });

  app.delete<Id>('/api/turmas/:id', { schema: { params: idUuid } }, async (req) => {
    const a = exigirAdmin(await acessar(db, req.usuario.id, { turma: req.params.id }));
    await db.turma(a.turmaId, async (q) => {
      const [t] = await q('SELECT criador_id, EXISTS (SELECT 1 FROM pessoas p WHERE p.usuario_id = criador_id) AS presente FROM turmas FOR UPDATE');
      if (t!.criador_id !== req.usuario.id && t!.presente) throw new Aviso('Só quem criou a turma pode excluí-la.', 403);
      if ((await q('SELECT 1 FROM boloes LIMIT 1')).length) throw new Aviso('Esta turma tem bolões registrados e não pode ser excluída.', 409);
      await q('DELETE FROM turmas WHERE id = $1', [a.turmaId]);
    });
    return { ok: true };
  });

  // Pessoas

  app.post<Id & { Body: { pessoas: CorpoPessoa[] } }>('/api/turmas/:id/pessoas', {
    schema: {
      params: idUuid,
      body: { type: 'object', required: ['pessoas'], properties: { pessoas: { type: 'array', minItems: 1, maxItems: 300, items: camposPessoa } } },
    },
  }, async (req) => {
    const a = exigirAdmin(await acessar(db, req.usuario.id, { turma: req.params.id }));
    await db.turma(a.turmaId, async (q) => {
      await exigirVaga(q, modo, a.turmaId, req.body.pessoas.length);
      for (const p of req.body.pessoas) {
        await q('INSERT INTO pessoas (turma_id, nome, telefone, email, observacao) VALUES ($1, $2, $3, $4, $5)',
          [a.turmaId, nomeLimpo(p.nome), telefoneLimpo(p.telefone), p.email?.trim() ?? '', p.observacao?.trim() ?? '']);
      }
    });
    return { incluidas: req.body.pessoas.length };
  });

  app.put<Id & { Body: CorpoPessoa }>('/api/pessoas/:id', { schema: { params: idUuid, body: camposPessoa } }, async (req) => {
    const a = exigirAdmin(await acessar(db, req.usuario.id, { pessoa: req.params.id }));
    const p = req.body;
    await db.turma(a.turmaId, async (q) => {
      const [atual] = await q('SELECT ativo, usuario_id FROM pessoas WHERE id = $1 FOR UPDATE', [req.params.id]);
      const ativo = p.ativo ?? atual!.ativo;
      if (ativo && !atual!.ativo && !atual!.usuario_id) await exigirVaga(q, modo, a.turmaId, 1);
      await q('UPDATE pessoas SET nome = $2, telefone = $3, email = $4, observacao = $5, ativo = $6 WHERE id = $1',
        [req.params.id, nomeLimpo(p.nome), telefoneLimpo(p.telefone), p.email?.trim() ?? '', p.observacao?.trim() ?? '', ativo]);
    });
    return { ok: true };
  });

  app.delete<Id>('/api/pessoas/:id', { schema: { params: idUuid } }, async (req) => {
    const a = exigirAdmin(await acessar(db, req.usuario.id, { pessoa: req.params.id }));
    await db.turma(a.turmaId, async (q) => {
      await exigirOutroAdmin(q, a.turmaId, req.params.id);
      if ((await q('SELECT 1 FROM participacoes WHERE pessoa_id = $1 LIMIT 1', [req.params.id])).length) {
        throw new Aviso('Esta pessoa já participou de bolões. Desative o contato para manter o histórico.', 409);
      }
      await q('DELETE FROM pessoas WHERE id = $1', [req.params.id]);
    });
    return { ok: true };
  });

  app.put<Id & { Body: { papel: 'admin' | 'membro' } }>('/api/pessoas/:id/papel', {
    schema: { params: idUuid, body: { type: 'object', required: ['papel'], properties: { papel: { enum: ['admin', 'membro'] } } } },
  }, async (req) => {
    const a = exigirAdmin(await acessar(db, req.usuario.id, { pessoa: req.params.id }));
    await db.turma(a.turmaId, async (q) => {
      if (req.body.papel === 'membro') await exigirOutroAdmin(q, a.turmaId, req.params.id);
      const [p] = await q('UPDATE pessoas SET papel = $2 WHERE id = $1 AND usuario_id IS NOT NULL RETURNING id', [req.params.id, req.body.papel]);
      if (!p) throw new Aviso('Só quem tem conta pode administrar a turma. Envie um convite primeiro.', 409);
    });
    return { ok: true };
  });

  /** Tira o acesso da conta, por um administrador ou pela própria pessoa. O contato e o histórico ficam. */
  app.post<Id>('/api/pessoas/:id/desvincular', { schema: { params: idUuid } }, async (req) => {
    const a = await acessar(db, req.usuario.id, { pessoa: req.params.id });
    if (a.pessoaId !== req.params.id) exigirAdmin(a);
    await db.turma(a.turmaId, async (q) => {
      await exigirOutroAdmin(q, a.turmaId, req.params.id);
      await q(`UPDATE pessoas SET usuario_id = NULL, papel = 'membro', ativo = false WHERE id = $1`, [req.params.id]);
    });
    return { ok: true };
  });
}
