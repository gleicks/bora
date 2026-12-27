import type { FastifyInstance } from 'fastify';
import { MAX_COTAS } from '../shared/entrada.ts';
import { enviarArquivo, gravarArquivo } from './arquivos.ts';
import { avisar, quemOrganiza } from './avisos.ts';
import { carregarBolao, nomePublico, registrar, visaoPublica } from './boloes.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { lerSessao } from './auth.ts';
import { podeMudar, verEntrada } from './entrada.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import { desistirDoPedido, enviarComprovanteDoPedido, impedeMaisCotas, impedeTirarCotas, pedirMais, tirarCotas, type Onde } from './pedidos.ts';

const params = { type: 'object', properties: { token: { type: 'string', pattern: '^[A-Za-z0-9_-]{24}$' }, arquivo: { type: 'string', format: 'uuid' }, id: { type: 'string', format: 'uuid' } } };
type T = { Params: { token: string } };
type TId = { Params: { token: string; id: string } };
const MAX_COMPROVANTES = 5;

export async function rotasPublicas(app: FastifyInstance, { db }: { db: Banco }) {
  app.get<T>('/api/publico/bolao/:token', { schema: { params } }, async (req) => {
    const [b] = await db.q('SELECT id, turma_id FROM boloes WHERE token = $1', [req.params.token]);
    if (!b) throw naoEncontrado('Bolão');
    const u = await lerSessao(db, req);
    return db.turma(b.turma_id, async (q) => ({ ...visaoPublica((await carregarBolao(q, b.id))!), entrada: await verEntrada(q, { tipo: 'bolao', id: b.id }, u?.id) }));
  });

  app.get<{ Params: { token: string; arquivo: string } }>('/api/publico/bolao/:token/bilhete/:arquivo', { schema: { params } }, async (req, reply) => {
    const [a] = await db.q(`SELECT a.mime, a.conteudo FROM arquivos a JOIN boloes b ON b.id = a.bolao_id
      WHERE a.id = $1 AND b.token = $2 AND a.participacao_id IS NULL`, [req.params.arquivo, req.params.token]);
    return enviarArquivo(reply, a as any);
  });

  /** Página pessoal: a visão pública mais os dados de pagamento de quem recebeu o link. */
  async function pagina(token: string) {
    const [p] = await db.q('SELECT id, bolao_id, turma_id FROM participacoes WHERE token = $1', [token]);
    if (!p) throw naoEncontrado('Participante');
    const b = (await db.turma(p.turma_id, (q) => carregarBolao(q, p.bolao_id)))!;
    const eu = b.participacoes.find((x) => x.id === p.id)!;
    return {
      ...visaoPublica(b),
      pix: b.pix,
      eu: {
        nome: eu.nome, cotas: eu.cotas, valor: eu.valor, pagamento: eu.pagamento, motivoRecusa: eu.motivoRecusa,
        premio: eu.premio, premioPagoEm: eu.premioPagoEm, comprovantes: eu.comprovantes, pedidos: eu.pedidos, devolucoes: eu.devolucoes,
        podeMudar: podeMudar(b, { pagamento: eu.pagamento, comprovantes: [...eu.comprovantes, ...eu.pedidos] }), podePedir: !impedeMaisCotas(b, eu), podeRemover: !impedeTirarCotas(b, eu),
      },
    };
  }
  app.get<T>('/api/publico/participacao/:token', { schema: { params } }, (req) => pagina(req.params.token));

  app.get<{ Params: { token: string; arquivo: string } }>('/api/publico/participacao/:token/comprovante/:arquivo', { schema: { params } }, async (req, reply) => {
    const [a] = await db.q(`SELECT a.mime, a.conteudo FROM arquivos a JOIN participacoes p ON p.id = a.participacao_id
      WHERE a.id = $1 AND p.token = $2`, [req.params.arquivo, req.params.token]);
    return enviarArquivo(reply, a as any);
  });

  app.post<T>('/api/publico/participacao/:token/comprovante', {
    schema: { params },
    config: { rateLimit: { max: 10, timeWindow: '10 minutes' } },
  }, async (req) => {
    const [ref] = await db.q('SELECT id, bolao_id, turma_id FROM participacoes WHERE token = $1', [req.params.token]);
    if (!ref) throw naoEncontrado('Participante');
    await db.turma(ref.turma_id, async (q) => {
      // Mesma ordem de travas das rotas do organizador: primeiro o bolão.
      const [b] = await q('SELECT status, titulo, organizador_id, sorteio_em <= now() AS sorteou FROM boloes WHERE id = $1 FOR UPDATE', [ref.bolao_id]);
      const [p] = await q(`SELECT pa.pagamento, pe.nome, (SELECT count(*) FROM arquivos a WHERE a.participacao_id = pa.id AND a.pedido_id IS NULL) AS enviados
        FROM participacoes pa JOIN pessoas pe ON pe.id = pa.pessoa_id WHERE pa.id = $1`, [ref.id]);
      if (!b || !p) throw naoEncontrado('Participante');
      if (b.status !== 'aberto') throw new Aviso('Este bolão não recebe mais comprovantes. Fale com o organizador.', 409);
      if (p.pagamento === 'pago') throw new Aviso('Seu pagamento já foi confirmado.', 409);
      if (p.enviados >= MAX_COMPROVANTES) throw new Aviso(`Você já enviou ${MAX_COMPROVANTES} comprovantes. Fale com o organizador.`, 409);
      await gravarArquivo(q, { bolaoId: ref.bolao_id, participacaoId: ref.id, corpo: req.body });
      await q(`UPDATE participacoes SET pagamento = 'em_analise', motivo_recusa = '' WHERE id = $1`, [ref.id]);
      await registrar(q, ref.bolao_id, nomePublico(p.nome), `Enviou o comprovante de pagamento${b.sorteou ? ', depois do horário do sorteio' : ''}.`);
      await avisar(q, await quemOrganiza(q, b.organizador_id), { bolao: ref.bolao_id, gerir: true, chave: `comprovante:${ref.id}:${p.enviados}`, titulo: b.titulo, texto: `${nomePublico(p.nome)} enviou um comprovante. Falta você conferir.` });
    });
    return pagina(req.params.token);
  });

  // Cotas a mais, depois do primeiro pagamento. O comprovante do valor novo pode ir junto, no corpo do pedido.

  async function noBolao(token: string, fn: (q: Consulta, onde: Onde, participacaoId: string) => Promise<unknown>) {
    const [ref] = await db.q('SELECT id, bolao_id, turma_id FROM participacoes WHERE token = $1', [token]);
    if (!ref) throw naoEncontrado('Participante');
    await db.turma(ref.turma_id, async (q) => {
      const [b] = await q('SELECT * FROM boloes WHERE id = $1 FOR UPDATE', [ref.bolao_id]) as [Linha];
      if (b.status !== 'aberto') throw new Aviso(`Este bolão está ${b.status} e as cotas não mudam mais.`, 409);
      await fn(q, { tipo: 'bolao', linha: b }, ref.id);
    });
    return pagina(token);
  }
  const envio = { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } };
  const cotas = { type: 'object', required: ['cotas'], additionalProperties: false, properties: { cotas: { enum: Array.from({ length: MAX_COTAS }, (_, i) => String(i + 1)) } } };
  app.post<T & { Querystring: { cotas: string } }>('/api/publico/participacao/:token/pedidos', { schema: { params, querystring: cotas }, ...envio }, (req) => noBolao(req.params.token, async (q, onde, id) => {
    const b = (await carregarBolao(q, onde.linha.id))!;
    const p = b.participacoes.find((x) => x.id === id)!;
    const impede = impedeMaisCotas(b, p);
    if (impede) throw new Aviso(impede, 409);
    const n = Number(req.query.cotas);
    await pedirMais(q, onde, { alvo: id, nome: nomePublico(p.nome), cotas: n, valor: n * b.valorCota, corpo: req.body });
  }));
  app.post<T & { Body: { cotas: number } }>('/api/publico/participacao/:token/remover', {
    schema: { params, body: { type: 'object', required: ['cotas'], additionalProperties: false, properties: { cotas: { type: 'integer', minimum: 1, maximum: 999 } } } }, ...envio,
  }, (req) => noBolao(req.params.token, async (q, onde, id) => {
    const b = (await carregarBolao(q, onde.linha.id))!;
    const p = b.participacoes.find((x) => x.id === id)!;
    const { cotas } = req.body;
    const impede = impedeTirarCotas(b, p, cotas);
    if (impede) throw new Aviso(impede, 409);
    await tirarCotas(q, onde, { alvo: id, nome: nomePublico(p.nome), cotas, valor: cotas * b.valorCota });
  }));
  app.post<TId>('/api/publico/participacao/:token/pedidos/:id/comprovante', { schema: { params }, ...envio },
    (req) => noBolao(req.params.token, (q, onde, dono) => enviarComprovanteDoPedido(q, onde, req.params.id, dono, req.body)));
  app.delete<TId>('/api/publico/participacao/:token/pedidos/:id', { schema: { params } },
    (req) => noBolao(req.params.token, (q, onde, dono) => desistirDoPedido(q, onde, req.params.id, dono)));
}
