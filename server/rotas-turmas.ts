import type { FastifyInstance } from 'fastify';
import { IDS_EVENTOS, moduloDe, type Modulo } from '../shared/modulos.ts';
import { normalizarChave, type TipoPix } from '../shared/pix.ts';
import { proximoAniversario } from '../shared/sessoes.ts';
import { acessar, exigirAdmin, LIMITES, type Modo } from './acesso.ts';
import { exigirLogin, podeCriarTurma } from './auth.ts';
import { registrar } from './boloes.ts';
import type { Banco, Consulta } from './db.ts';
import { Aviso, validar } from './erros.ts';
import { listarEventos } from './eventos.ts';
import { temRegistros } from './presenca.ts';
import { PIN_MAXIMO } from './sorteio.ts';

/** Campo obrigatório precisa ter algo além de espaços. */
export const texto = (max: number, minLength = 0) => ({ type: 'string', maxLength: max, minLength, ...(minLength ? { pattern: '\\S' } : {}) });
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

/** Quem foi tirado da turma não volta por um convite que ainda tinha. Se administrava, conhecia todos eles. */
async function cancelarConvites(q: Consulta, pessoaId: string, administrava: boolean) {
  await q('DELETE FROM convites WHERE $2::boolean OR pessoa_id IS NULL OR pessoa_id = $1', [pessoaId, administrava]);
}

/** Vagos de propósito: dizer que o registro é um evento contaria ao aniversariante que existe uma vaquinha que ele não vê. */
const TEM_REGISTROS = 'Esta pessoa já tem registros na turma, como respostas, votos ou pagamentos. Desative o contato para manter o histórico.';
const TEM_REGISTROS_TURMA = 'Esta turma já tem registros e não pode ser excluída. Se não vai mais usá-la, saia dela.';

/** Uma turma nunca fica sem administrador. */
async function exigirOutroAdmin(q: Consulta, turmaId: string, pessoaId: string) {
  await q('SELECT 1 FROM turmas WHERE id = $1 FOR UPDATE', [turmaId]);
  const [p] = await q(`SELECT papel, (SELECT count(*) FROM pessoas o WHERE o.papel = 'admin' AND o.id <> p.id AND o.turma_id = p.turma_id) AS outros FROM pessoas p WHERE id = $1`, [pessoaId]);
  if (p?.papel === 'admin' && !p.outros) throw new Aviso('A turma precisa de pelo menos um administrador. Escolha outro antes.', 409);
}

/** Resumo dos bolões das turmas de uma conta ($1). Quem não gere recebe só o caminho para a página de participante. */
const SQL_BOLOES = `SELECT x.*, CASE WHEN x.gere THEN x.analise END AS "emAnalise", CASE WHEN x.gere THEN x.esperam END AS pedidos FROM (
  SELECT b.id, b.token, b.titulo, b.loteria, b.concurso, b.sorteio_em AS "sorteioEm", b.pagar_ate AS "pagarAte",
    b.valor_cota AS "valorCota", b.status, b.premio, (SELECT o.nome FROM pessoas o WHERE o.turma_id = b.turma_id AND o.usuario_id = b.organizador_id) AS organizador, t.id AS "turmaId", t.nome AS turma,
    coalesce(m.papel = 'admin' OR b.organizador_id = $1, false) AS gere, eu.token AS "meuToken", eu.pagamento AS "meuPagamento",
    (SELECT coalesce(sum(d.valor), 0) FROM pedidos_cota d WHERE d.participacao_id = eu.id AND d.situacao = 'aberto' AND b.status = 'aberto' AND NOT EXISTS (SELECT 1 FROM arquivos a WHERE a.pedido_id = d.id))::int AS extra,
    (SELECT count(*) FROM participacoes p WHERE p.bolao_id = b.id) AS pessoas,
    (SELECT count(*) FROM participacoes p WHERE p.bolao_id = b.id AND p.pagamento = 'pago') AS pagos,
    (SELECT count(*) FROM participacoes p WHERE p.bolao_id = b.id AND p.pagamento = 'em_analise') AS analise,
    (SELECT count(*) FROM pedidos_cota d WHERE d.bolao_id = b.id AND d.situacao = 'aberto' AND b.status = 'aberto') AS esperam,
    (SELECT coalesce(sum(p.cotas), 0) FROM participacoes p WHERE p.bolao_id = b.id AND p.pagamento = 'pago') AS "cotasPagas",
    (SELECT count(*) FROM jogos j WHERE j.bolao_id = b.id) AS jogos
  FROM boloes b JOIN turmas t ON t.id = b.turma_id JOIN pessoas m ON m.turma_id = t.id AND m.usuario_id = $1
  LEFT JOIN participacoes eu ON eu.bolao_id = b.id AND eu.pessoa_id = m.id) x`;

/** Por onde um membro entra no jogo: o link geral dele ou o da próxima data. */
const LINK_DO_JOGO = `coalesce(k.token, (SELECT e.token FROM eventos e WHERE e.campanha_id = k.id AND e.status = 'marcado' AND e.em > now() ORDER BY e.em LIMIT 1)) AS token`;

export async function rotasTurmas(app: FastifyInstance, { db, modo, modulos }: { db: Banco; modo: Modo; modulos: Modulo[] }) {
  app.addHook('preParsing', exigirLogin(db));
  type Id = { Params: { id: string } };
  const comBoloes = modulos.includes('boloes');
  const tipos = IDS_EVENTOS.filter((t) => modulos.includes(moduloDe(t)));

  /** Aniversários dos próximos 30 dias nas turmas da conta, menos o dela mesma. */
  async function aniversarios(usuarioId: string) {
    if (!modulos.includes('aniversario')) return [];
    const ps = await db.q(`SELECT p.id, p.nome, p.nasc_dia, p.nasc_mes, t.id AS turma_id, t.nome AS turma FROM pessoas p JOIN turmas t ON t.id = p.turma_id
      JOIN pessoas m ON m.turma_id = t.id AND m.usuario_id = $1 WHERE p.id <> m.id AND p.nasc_dia IS NOT NULL AND (p.ativo OR p.usuario_id IS NOT NULL)`, [usuarioId]);
    return ps.map((p) => ({ pessoaId: p.id as string, nome: p.nome as string, turmaId: p.turma_id as string, turma: p.turma as string, ...proximoAniversario(p.nasc_dia, p.nasc_mes) }))
      .filter((p) => p.faltam <= 30).sort((a, b) => a.faltam - b.faltam);
  }

  app.get('/api/inicio', async (req) => ({
    boloes: comBoloes ? await db.q(`${SQL_BOLOES} ORDER BY "sorteioEm"`, [req.usuario.id]) : [],
    eventos: await listarEventos(db.q, req.usuario.id, tipos),
    campanhas: modulos.includes('games') ? await db.q(`SELECT k.id, k.nome, k.jogo, k.sistema, k.status, ${LINK_DO_JOGO}, (SELECT me.nome FROM pessoas me WHERE me.id = k.mestre_id) AS mestre, t.nome AS turma, j.token AS "meuToken",
        (m.papel = 'admin' OR k.organizador_id = $1 OR k.mestre_id = m.id) AS gere,
        (SELECT count(*) FROM campanha_jogadores x WHERE x.campanha_id = k.id) AS jogadores
      FROM campanhas k JOIN turmas t ON t.id = k.turma_id JOIN pessoas m ON m.turma_id = t.id AND m.usuario_id = $1
        LEFT JOIN campanha_jogadores j ON j.campanha_id = k.id AND j.pessoa_id = m.id ORDER BY k.status, lower(k.nome)`, [req.usuario.id]) : [],
    aniversarios: await aniversarios(req.usuario.id),
    turmas: await db.q(`SELECT t.id, t.nome, t.descricao, m.papel, t.pix_chave IS NOT NULL AS "temPix",
        (SELECT count(*) FROM pessoas p WHERE p.turma_id = t.id AND p.ativo) AS pessoas,
        CASE WHEN m.papel = 'admin' THEN (SELECT count(*) FROM pessoas p WHERE p.turma_id = t.id AND p.pediu_id IS NOT NULL) ELSE 0 END AS pedidos,
        ${comBoloes ? '(SELECT count(*) FROM boloes b WHERE b.turma_id = t.id)' : '0'} AS boloes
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
    // Lido por fora, porque dentro da turma o banco não mostra as contas.
    const pedidos = a.admin ? await db.q(`SELECT p.id AS "pessoaId", p.nome, p.telefone, u.nome AS conta, u.email FROM pessoas p JOIN usuarios u ON u.id = p.pediu_id WHERE p.turma_id = $1 ORDER BY lower(p.nome)`, [a.turmaId]) : [];
    return db.turma(a.turmaId, async (q) => {
      const [t] = await q('SELECT * FROM turmas');
      // Telefone, e-mail, observação e Pix só vão para quem administra.
      const pessoas = await q(`SELECT p.id, p.nome, p.papel, p.ativo, p.usuario_id IS NOT NULL AS "temConta", p.nasc_dia AS "nascDia", p.nasc_mes AS "nascMes",
            CASE WHEN $1::boolean OR p.id = $2 THEN p.nasc_ano END AS "nascAno"
          ${a.admin ? `, p.telefone, p.email, p.observacao, p.pelo_link AS "peloLink", (SELECT count(*) FROM participacoes x WHERE x.pessoa_id = p.id) AS boloes,
            (SELECT count(*) FROM convidados c JOIN eventos e ON e.id = c.evento_id WHERE c.pessoa_id = p.id AND e.campanha_id IS NULL AND (e.modulo <> 'vaquinha' OR e.homenageado_id <> $2)) + (SELECT count(*) FROM campanha_jogadores j WHERE j.pessoa_id = p.id) AS eventos` : ''}
        FROM pessoas p ${a.admin ? '' : 'WHERE p.ativo OR p.usuario_id IS NOT NULL'} ORDER BY p.ativo DESC, lower(p.nome)`, [a.admin, a.pessoaId]);
      return {
        id: t!.id, nome: t!.nome, descricao: t!.descricao, admin: a.admin, criador: t!.criador_id === req.usuario.id, minhaPessoaId: a.pessoaId,
        temPix: Boolean(t!.pix_chave),
        pix: a.admin ? { pixTipo: t!.pix_tipo ?? '', pixChave: t!.pix_chave ?? '', pixTitular: t!.pix_titular, pixCidade: t!.pix_cidade } : null,
        pessoas, pedidos,
        boloes: comBoloes ? await q(`${SQL_BOLOES} ORDER BY "sorteioEm" DESC`, [req.usuario.id]) : [],
        eventos: await listarEventos(q, req.usuario.id, tipos),
        campanhas: modulos.includes('games') ? await q(`SELECT k.id, k.nome, k.jogo, k.sistema, k.status, ${LINK_DO_JOGO}, (SELECT me.nome FROM pessoas me WHERE me.id = k.mestre_id) AS mestre, j.token AS "meuToken", ($1::boolean OR k.organizador_id = $2 OR k.mestre_id = $3) AS gere,
            (SELECT count(*) FROM campanha_jogadores x WHERE x.campanha_id = k.id) AS jogadores
          FROM campanhas k LEFT JOIN campanha_jogadores j ON j.campanha_id = k.id AND j.pessoa_id = $3 ORDER BY k.status, lower(k.nome)`, [a.admin, req.usuario.id, a.pessoaId]) : [],
        /** As abertas e as que terminaram há pouco tempo. */
        enquetes: await q(`SELECT x.token, x.titulo, x.encerrada_em IS NOT NULL AS encerrada, x.escolhida, (SELECT count(*) FROM enquete_votantes v WHERE v.enquete_id = x.id) AS votos,
            EXISTS (SELECT 1 FROM enquete_votantes v WHERE v.enquete_id = x.id AND v.pessoa_id = $1) AS votei
          FROM enquetes x WHERE x.encerrada_em IS NULL OR x.encerrada_em > now() - interval '30 days' ORDER BY x.encerrada_em IS NOT NULL, x.criado_em DESC`, [a.pessoaId]),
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
      if ((await q('SELECT 1 FROM boloes UNION ALL SELECT 1 FROM eventos UNION ALL SELECT 1 FROM campanhas LIMIT 1')).length) throw new Aviso(TEM_REGISTROS_TURMA, 409);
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
      const ps = req.body.pessoas;
      await q('INSERT INTO pessoas (turma_id, nome, telefone, email, observacao) SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[])',
        [a.turmaId, ps.map((p) => nomeLimpo(p.nome)), ps.map((p) => telefoneLimpo(p.telefone)), ps.map((p) => p.email?.trim() ?? ''), ps.map((p) => p.observacao?.trim() ?? '')]);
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
      await q('UPDATE pessoas SET nome = $2, telefone = $3, email = $4, observacao = $5, ativo = $6, pelo_link = pelo_link AND NOT $6 WHERE id = $1',
        [req.params.id, nomeLimpo(p.nome), telefoneLimpo(p.telefone), p.email?.trim() ?? '', p.observacao?.trim() ?? '', ativo]);
    });
    return { ok: true };
  });

  app.delete<Id>('/api/pessoas/:id', { schema: { params: idUuid } }, async (req) => {
    const a = exigirAdmin(await acessar(db, req.usuario.id, { pessoa: req.params.id }));
    await db.turma(a.turmaId, async (q) => {
      await exigirOutroAdmin(q, a.turmaId, req.params.id);
      // Vale para todos, e não só para o aniversariante: uma recusa que só ele recebesse entregaria a vaquinha surpresa.
      if (a.pessoaId === req.params.id) throw new Aviso('O seu próprio contato não pode ser excluído. Para deixar a turma, use Sair da turma.', 409);
      if (await temRegistros(q, req.params.id)) throw new Aviso(TEM_REGISTROS, 409);
      const [p] = await q('DELETE FROM pessoas WHERE id = $1 RETURNING papel, usuario_id', [req.params.id]);
      if (p?.usuario_id) await cancelarConvites(q, req.params.id, p.papel === 'admin');
    });
    return { ok: true };
  });

  /** Dia e mês aparecem para a turma. Só quem administra ou a própria pessoa pode mudar. */
  app.put<Id & { Body: { dia: number | null; mes: number | null; ano: number | null } }>('/api/pessoas/:id/aniversario', {
    schema: {
      params: idUuid,
      body: { type: 'object', required: ['dia', 'mes', 'ano'], additionalProperties: false, properties: { dia: { type: 'integer', minimum: 1, maximum: 31, nullable: true }, mes: { type: 'integer', minimum: 1, maximum: 12, nullable: true }, ano: { type: 'integer', minimum: 1900, maximum: 2100, nullable: true } } },
    },
  }, async (req) => {
    const a = await acessar(db, req.usuario.id, { pessoa: req.params.id });
    if (a.pessoaId !== req.params.id) exigirAdmin(a);
    const { dia, mes, ano } = req.body;
    if ((dia === null) !== (mes === null)) throw new Aviso('Informe o dia e o mês, ou deixe os dois em branco.');
    // 2000 foi bissexto, então aceita 29/02 quando o ano não é informado.
    if (dia && mes && new Date(Date.UTC(ano ?? 2000, mes - 1, dia)).getUTCDate() !== dia) throw new Aviso('Esta data não existe. Confira o dia e o mês.');
    await db.turma(a.turmaId, (q) => q('UPDATE pessoas SET nasc_dia = $2, nasc_mes = $3, nasc_ano = $4 WHERE id = $1', [req.params.id, dia, mes, dia ? ano : null]));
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
      const [antes] = await q('SELECT papel, usuario_id FROM pessoas WHERE id = $1 FOR UPDATE', [req.params.id]);
      await q(`UPDATE pessoas SET usuario_id = NULL, papel = 'membro', ativo = false WHERE id = $1`, [req.params.id]);
      // Sem isto, bastaria tirar a conta de alguém para criar um PIN no lugar dela e ver o par do amigo secreto.
      if (antes!.usuario_id) await q(`UPDATE convidados SET pin_hash = coalesce(pin_hash, '-'), pin_erros = ${PIN_MAXIMO} WHERE pessoa_id = $1 AND tirou IS NOT NULL`, [req.params.id]);
      if (a.pessoaId !== req.params.id) await cancelarConvites(q, req.params.id, antes!.papel === 'admin');
    });
    return { ok: true };
  });
}
