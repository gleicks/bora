import type { FastifyInstance } from 'fastify';
import { exigirLogin, exigirSenha } from './auth.ts';
import type { Banco } from './db.ts';
import { Aviso } from './erros.ts';
import { PIN_MAXIMO } from './sorteio.ts';

/** O que a pessoa pode levar e apagar sozinha, sem depender de quem administra. */
export async function rotasMinhaConta(app: FastifyInstance, { db, seguro }: { db: Banco; seguro: boolean }) {
  const preParsing = exigirLogin(db);

  /** Só o que é da própria pessoa. Os pagamentos dos outros e a vaquinha feita para ela ficam de fora. */
  app.get('/api/eu/dados', { preParsing, config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const u = req.usuario;
    const eu = [u.id];
    const [conta] = await db.q('SELECT nome, email, google_email AS "contaGoogle", criado_em AS "criadaEm", totp_ativo_em AS "duasEtapasDesde" FROM usuarios WHERE id = $1', eu);
    const turmas = await db.q(`SELECT t.nome AS turma, p.nome AS "meuNome", p.papel, p.telefone, p.email, p.nasc_dia AS "nascimentoDia", p.nasc_mes AS "nascimentoMes", p.nasc_ano AS "nascimentoAno", p.criado_em AS "desde"
      FROM pessoas p JOIN turmas t ON t.id = p.turma_id WHERE p.usuario_id = $1 ORDER BY t.nome`, eu);
    const boloes = await db.q(`SELECT t.nome AS turma, b.titulo, b.loteria, b.concurso, b.sorteio_em AS sorteio, x.cotas, x.cotas * b.valor_cota AS "valorEmCentavos", x.pagamento, x.pago_em AS "pagoEm"
      FROM participacoes x JOIN boloes b ON b.id = x.bolao_id JOIN turmas t ON t.id = b.turma_id JOIN pessoas p ON p.id = x.pessoa_id WHERE p.usuario_id = $1 ORDER BY b.sorteio_em`, eu);
    const eventos = await db.q(`SELECT t.nome AS turma, e.modulo AS tipo, e.titulo, e.em AS data, c.resposta, c.adultos, c.criancas, c.restricao AS "restricaoAlimentar", c.desejos, c.cartao AS "mensagemNoCartao", c.pix_chave AS "meuPix"
      FROM convidados c JOIN eventos e ON e.id = c.evento_id JOIN turmas t ON t.id = e.turma_id JOIN pessoas p ON p.id = c.pessoa_id WHERE p.usuario_id = $1 ORDER BY e.em`, eu);
    const pagamentos = await db.q(`SELECT e.titulo AS evento, CASE WHEN p.usuario_id = $1 THEN 'paguei' ELSE 'recebi' END AS direcao, g.valor AS "valorEmCentavos", g.situacao, g.pago_em AS "pagoEm"
      FROM pagamentos g JOIN eventos e ON e.id = g.evento_id JOIN convidados d ON d.id = g.de_id JOIN pessoas p ON p.id = d.pessoa_id
        LEFT JOIN convidados r ON r.id = g.para_id LEFT JOIN pessoas o ON o.id = r.pessoa_id WHERE p.usuario_id = $1 OR o.usuario_id = $1 ORDER BY e.em`, eu);
    const cotasAMais = await db.q(`SELECT coalesce(b.titulo, e.titulo) AS titulo, d.cotas, d.valor AS "valorEmCentavos", d.situacao, d.criado_em AS "pedidoEm" FROM pedidos_cota d
      LEFT JOIN boloes b ON b.id = d.bolao_id LEFT JOIN participacoes x ON x.id = d.participacao_id LEFT JOIN eventos e ON e.id = d.evento_id LEFT JOIN pagamentos g ON g.id = d.pagamento_id LEFT JOIN convidados c ON c.id = g.de_id
      JOIN pessoas p ON p.id = coalesce(x.pessoa_id, c.pessoa_id) WHERE p.usuario_id = $1 ORDER BY d.criado_em`, eu);
    const devolucoes = await db.q(`SELECT coalesce(b.titulo, e.titulo) AS titulo, d.cotas, d.valor AS "valorEmCentavos", d.criado_em AS "pedidaEm", d.feita_em AS "devolvidaEm" FROM devolucoes d
      LEFT JOIN boloes b ON b.id = d.bolao_id LEFT JOIN participacoes x ON x.id = d.participacao_id LEFT JOIN eventos e ON e.id = d.evento_id LEFT JOIN pagamentos g ON g.id = d.pagamento_id LEFT JOIN convidados c ON c.id = g.de_id
      JOIN pessoas p ON p.id = coalesce(x.pessoa_id, c.pessoa_id) WHERE p.usuario_id = $1 ORDER BY d.criado_em`, eu);
    const jogos = await db.q(`SELECT t.nome AS turma, k.nome AS jogo, j.personagem FROM campanha_jogadores j JOIN campanhas k ON k.id = j.campanha_id JOIN turmas t ON t.id = k.turma_id JOIN pessoas p ON p.id = j.pessoa_id WHERE p.usuario_id = $1 ORDER BY k.nome`, eu);
    const enquetes = await db.q(`SELECT x.titulo AS enquete, d.em AS data, y.voto FROM enquete_votos y JOIN enquete_votantes v ON v.id = y.votante_id JOIN enquete_datas d ON d.id = y.data_id JOIN enquetes x ON x.id = y.enquete_id
      JOIN pessoas p ON p.id = v.pessoa_id WHERE p.usuario_id = $1 ORDER BY x.criado_em, d.em`, eu);
    reply.header('Content-Disposition', 'attachment; filename="meus-dados-bora.json"');
    return { geradoEm: new Date().toISOString(), conta, turmas, boloes, eventos, pagamentos, cotasAMais, devolucoes, jogos, enquetes };
  });

  /** O nome continua no histórico das turmas. Contato, aniversário, restrição alimentar e desejos somem. */
  app.post<{ Body: { senha?: string; email?: string } }>('/api/eu/apagar', {
    preParsing,
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
    schema: { body: { type: 'object', additionalProperties: false, properties: { senha: { type: 'string', maxLength: 200 }, email: { type: 'string', maxLength: 200 } } } },
  }, async (req, reply) => {
    const u = req.usuario;
    if (u.dono_servidor) throw new Aviso('A conta do dono do servidor não pode ser apagada, porque ninguém mais aprovaria contas nem criaria turmas.', 409);
    if (u.tem_senha) await exigirSenha(app, db, u.id, req.body.senha ?? '');
    // Quem entra só pelo Google não tem senha para repetir.
    else if (req.body.email?.trim().toLowerCase() !== u.email) throw new Aviso('O e-mail digitado não é o desta conta.');
    await db.tx(async (q) => {
      const minhas = `(t.criador_id = $1 OR EXISTS (SELECT 1 FROM pessoas p WHERE p.turma_id = t.id AND p.usuario_id = $1 AND p.papel = 'admin'))`;
      await q(`SELECT 1 FROM turmas t WHERE ${minhas} FOR UPDATE`, [u.id]);
      const outro = `FROM pessoas o WHERE o.turma_id = t.id AND o.papel = 'admin' AND o.usuario_id <> $1`;
      const presas = await q(`SELECT t.nome FROM turmas t WHERE ${minhas} AND NOT EXISTS (SELECT 1 ${outro}) ORDER BY lower(t.nome)`, [u.id]);
      if (presas.length) throw new Aviso(`Só você administra: ${presas.map((t) => t.nome).join(', ')}. Antes, escolha outro administrador ou exclua a turma.`, 409);
      await q(`UPDATE turmas t SET criador_id = (SELECT o.usuario_id ${outro} ORDER BY o.criado_em LIMIT 1) WHERE t.criador_id = $1`, [u.id]);
      const meus = 'pessoa_id IN (SELECT id FROM pessoas WHERE usuario_id = $1)';
      await q(`UPDATE convidados SET restricao = '', restricao_em = NULL, desejos = '' WHERE ${meus}`, [u.id]);
      // Sem isto, bastaria criar um PIN no lugar de quem saiu para ver o par do amigo secreto.
      await q(`UPDATE convidados SET pin_hash = coalesce(pin_hash, '-'), pin_erros = ${PIN_MAXIMO} WHERE tirou IS NOT NULL AND ${meus}`, [u.id]);
      // A chave Pix fica só onde alguém ainda precisa dela para pagar.
      await q(`UPDATE convidados c SET pix_tipo = NULL, pix_chave = NULL, pix_titular = '', pix_cidade = '' WHERE ${meus} AND NOT EXISTS (SELECT 1 FROM pagamentos g WHERE g.para_id = c.id
        AND (g.situacao <> 'pago' OR EXISTS (SELECT 1 FROM pedidos_cota d WHERE d.pagamento_id = g.id AND d.situacao = 'aberto')))`, [u.id]);
      await q(`UPDATE pessoas SET usuario_id = NULL, papel = 'membro', ativo = false, telefone = '', email = '', observacao = '', nasc_dia = NULL, nasc_mes = NULL, nasc_ano = NULL WHERE usuario_id = $1`, [u.id]);
      await q('DELETE FROM usuarios WHERE id = $1', [u.id]);
    });
    reply.clearCookie(app.cookieSessao, { path: '/', secure: seguro });
    return { ok: true };
  });
}
