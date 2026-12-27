import type { FastifyInstance, FastifyRequest } from 'fastify';
import { MAX_COTAS } from '../shared/entrada.ts';
import { termos } from '../shared/jogos.ts';
import { moduloDe, type Contem, type Modulo } from '../shared/modulos.ts';
import { enviarArquivo, gravarAnexo } from './arquivos.ts';
import { confere, gerarHash, lerSessao } from './auth.ts';
import { avisar, quemOrganiza } from './avisos.ts';
import { nomePublico } from './boloes.ts';
import { carregarCampanha, minhasDatas, visaoJogador } from './campanhas.ts';
import { cifrar, decifrar } from './cofre.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { acharEvento, verEntrada } from './entrada.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import { anotar, apagarNota, carregarEvento, COM_ITENS, guardarNota, incluirDespesa, mudarPagamento, paraMaisCotas, removerDespesa, travarEvento, visaoConvidado, visaoGeral } from './eventos.ts';
import { desistirDoPedido, enviarComprovanteDoPedido, pedirMais, retirarPedido } from './pedidos.ts';
import { responder, type CorpoPresenca } from './presenca.ts';
import {
  camposContem, camposDespesa, camposItem, camposPagamento, camposPixProprio, camposPresenca, dizerContem, enderecoWeb, incluirItens, incluirPresente, inteiro, objeto, retirarPresente, texto, trocarPix, uuid, VALOR_MAX,
  type CorpoItem, type CorpoPagamento,
} from './rotas-eventos.ts';
import type { CorpoPix } from './rotas-turmas.ts';
import { chaveSorteio, PIN_MAXIMO } from './sorteio.ts';

const params = { type: 'object', properties: { token: { type: 'string', pattern: '^[A-Za-z0-9_-]{24}$' }, id: uuid } };
type T = { Params: { token: string } };
type TId = { Params: { token: string; id: string } };
const MAX_COMPROVANTES = 5;
const PIN_ERROS = 5;
const MAX_RECADOS = 50;

/** Páginas de quem participa, abertas por link secreto. Ninguém precisa de conta, mas a sessão conta quando existe. */
export async function rotasConvidados(app: FastifyInstance, { db, modulos }: { db: Banco; modulos: Modulo[] }) {
  const chave = await chaveSorteio(db);
  const ligado = (modulo: string) => modulos.includes(moduloDe(modulo as any));

  app.get<T>('/api/publico/evento/:token', { schema: { params } }, async (req) => {
    const e = await acharEvento(db.q, req.params.token);
    if (!e || !ligado(e.modulo)) throw naoEncontrado('Evento');
    const u = await lerSessao(db, req);
    return db.turma(e.turmaId, async (q) => ({ ...visaoGeral(await carregarEvento(q, e.id)), entrada: await verEntrada(q, e.onde, u?.id) }));
  });

  interface Quem { id: string; eventoId: string; turmaId: string; pessoaId: string; nome: string; usuarioId: string | null; homenageado: boolean; olhaHomenageado: boolean; logado: boolean }
  /** De quem é o link e, se houver sessão, quem está olhando. */
  async function quem(req: FastifyRequest<T>): Promise<Quem> {
    const u = await lerSessao(db, req);
    const [c] = await db.q(`SELECT c.id, c.evento_id, c.turma_id, c.pessoa_id, p.nome, p.usuario_id, e.modulo, e.homenageado_id, h.usuario_id AS homenageado_conta
      FROM convidados c JOIN eventos e ON e.id = c.evento_id JOIN pessoas p ON p.id = c.pessoa_id LEFT JOIN pessoas h ON h.id = e.homenageado_id WHERE c.token = $1`, [req.params.token]);
    if (!c || !ligado(c.modulo)) throw naoEncontrado('Convidado');
    const olhaHomenageado = Boolean(u && c.homenageado_conta === u.id);
    // A vaquinha não abre para o aniversariante nem com o link de outra pessoa.
    if (c.modulo === 'vaquinha' && olhaHomenageado) throw naoEncontrado('Convidado');
    return {
      id: c.id, eventoId: c.evento_id, turmaId: c.turma_id, pessoaId: c.pessoa_id, nome: nomePublico(c.nome), usuarioId: c.usuario_id,
      homenageado: c.pessoa_id === c.homenageado_id, olhaHomenageado, logado: Boolean(u && c.usuario_id === u.id),
    };
  }
  async function pagina(q: Consulta, c: Quem) {
    const [p] = await q('SELECT pin_hash IS NOT NULL AS pin, tirou FROM convidados WHERE id = $1', [c.id]);
    return {
      ...visaoConvidado(await carregarEvento(q, c.eventoId), c.id, !c.olhaHomenageado),
      /** Como esta pessoa abre o próprio par no amigo secreto. */
      abrirPar: p!.pin ? 'pin' as const : c.usuarioId ? (c.logado ? 'conta' as const : 'entrar' as const) : 'criar_pin' as const,
      /** Só para quem está na própria conta: a contagem mudando no link de cada um mostraria quem conversa com quem. */
      recadosNovos: c.logado && p!.tirou ? (await q(`SELECT count(*) AS n FROM recados_amigo WHERE lido_em IS NULL AND ${PARA_MIM}`, [c.id, decifrar(chave, c.id, p!.tirou)]))[0]!.n as number : 0,
    };
  }
  async function alterar(req: FastifyRequest<T>, estados: string[], fn: (q: Consulta, evento: Linha, c: Quem) => Promise<unknown>) {
    const c = await quem(req);
    return db.turma(c.turmaId, async (q) => {
      await fn(q, await travarEvento(q, c.eventoId, estados), c);
      return pagina(q, c);
    });
  }
  const MARCADO = ['marcado'];
  const VALENDO = ['marcado', 'encerrado'];
  const url = '/api/publico/convidado/:token';
  /** Recados escritos para o convidado $1, que tirou $2. */
  const PARA_MIM = '((convidado_id = $1 AND do_amigo) OR (convidado_id = $2 AND NOT do_amigo))';

  app.get<T>(url, { schema: { params } }, async (req) => {
    const c = await quem(req);
    return db.turma(c.turmaId, (q) => pagina(q, c));
  });

  app.post<T & { Body: CorpoPresenca }>(`${url}/presenca`, { schema: { params, body: camposPresenca } }, (req) => alterar(req, MARCADO, (q, e, c) => responder(q, chave, e, c.id, req.body, c.nome, true)));

  /** Dado sensível: sem o consentimento marcado, nada é gravado. Em branco, apaga. */
  app.post<T & { Body: { restricao: string; consentimento: boolean } }>(`${url}/restricao`, {
    schema: { params, body: objeto({ restricao: texto(300), consentimento: { type: 'boolean' } }, ['restricao', 'consentimento']) },
  }, (req) => alterar(req, MARCADO, async (q, e, c) => {
    if (e.modulo !== 'almoco') throw new Aviso('Este evento não pede restrições alimentares.', 409);
    const restricao = req.body.restricao.trim();
    if (restricao && !req.body.consentimento) throw new Aviso('Marque que você concorda em mostrar esta informação a quem organiza.');
    await q('UPDATE convidados SET restricao = $2, restricao_em = CASE WHEN $2 <> \'\' THEN now() END WHERE id = $1', [c.id, restricao]);
  }));

  app.post<T & { Body: { desejos: string } }>(`${url}/desejos`, { schema: { params, body: objeto({ desejos: texto(500) }, ['desejos']) } }, (req) => alterar(req, MARCADO, async (q, e, c) => {
    if (e.modulo !== 'amigo') throw new Aviso('Este evento não tem lista de desejos.', 409);
    await q('UPDATE convidados SET desejos = $2 WHERE id = $1', [c.id, req.body.desejos.trim()]);
  }));

  /** Quem vai pode oferecer algo que não estava na lista. */
  app.post<T & { Body: CorpoItem }>(`${url}/itens`, { schema: { params, body: objeto(camposItem, ['nome']) } }, (req) => alterar(req, MARCADO, async (q, e, c) => {
    if (!COM_ITENS.includes(e.modulo)) throw new Aviso('Este tipo de evento não tem lista de itens.', 409);
    const [eu] = await q('SELECT resposta FROM convidados WHERE id = $1', [c.id]);
    if (eu!.resposta === 'nao') throw new Aviso('Você respondeu que não vai. Mude a resposta para levar algo.', 409);
    await incluirItens(q, e, [req.body], c.id);
    await anotar(q, e.id, c.nome, `Vai levar "${req.body.nome.trim()}".`);
  }));
  /** Quem leva o prato é quem sabe o que ele contém. */
  app.post<TId & { Body: { assumir: boolean; contem?: Contem[] | null } }>(`${url}/itens/:id`, { schema: { params, body: objeto({ assumir: { type: 'boolean' }, contem: camposContem }, ['assumir']) } }, (req) => alterar(req, MARCADO, async (q, e, c) => {
    if (!req.body.assumir) return q('UPDATE itens SET responsavel_id = NULL, contem = NULL WHERE id = $1 AND responsavel_id = $2', [req.params.id, c.id]);
    const [eu] = await q('SELECT resposta FROM convidados WHERE id = $1', [c.id]);
    if (eu!.resposta === 'nao') throw new Aviso('Você respondeu que não vai. Mude a resposta para levar algo.', 409);
    const [i] = await q('UPDATE itens SET responsavel_id = $2 WHERE id = $1 AND evento_id = $3 AND (responsavel_id IS NULL OR responsavel_id = $2) RETURNING id', [req.params.id, c.id, e.id]);
    if (!i) throw new Aviso('Outra pessoa já assumiu este item, ou ele saiu da lista.', 409);
    if (req.body.contem !== undefined) await dizerContem(q, e, req.params.id, req.body.contem);
  }));

  app.post<T & { Body: { descricao: string; valor: number } }>(`${url}/despesas`, { schema: { params, body: objeto(camposDespesa, ['descricao', 'valor']) } },
    (req) => alterar(req, VALENDO, (q, e, c) => incluirDespesa(q, e, c.id, req.body, c.nome)));
  app.delete<TId>(`${url}/despesas/:id`, { schema: { params } }, (req) => alterar(req, VALENDO, (q, e, c) => removerDespesa(q, e, req.params.id, c.nome, c.id)));
  app.post<TId>(`${url}/despesas/:id/nota`, { schema: { params }, config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, (req) => alterar(req, VALENDO, (q, e, c) => guardarNota(q, e, req.params.id, req.body, c.nome, c.id)));
  app.delete<TId>(`${url}/anexos/:id`, { schema: { params } }, (req) => alterar(req, VALENDO, (q, e, c) => apagarNota(q, e, req.params.id, c.nome, c.id)));
  app.post<T & { Body: CorpoPix }>(`${url}/pix`, { schema: { params, body: camposPixProprio } }, (req) => alterar(req, VALENDO, (q, e, c) => trocarPix(q, e, c.id, req.body, c.nome)));

  app.post<T & { Body: { valor: number } }>(`${url}/contribuicao`, { schema: { params, body: objeto({ valor: inteiro(0, 10_000_000) }, ['valor']) } }, (req) => alterar(req, MARCADO, async (q, e, c) => {
    if (e.modulo !== 'vaquinha') throw new Aviso('Este evento não é uma vaquinha.', 409);
    const [p] = await q('SELECT id, situacao FROM pagamentos WHERE de_id = $1 AND para_id IS NULL', [c.id]);
    if (p && p.situacao !== 'pendente') throw new Aviso('Sua contribuição já foi enviada. Para mudar o valor, fale com quem organiza.', 409);
    if (!req.body.valor) return q('DELETE FROM pagamentos WHERE id = $1', [p?.id ?? null]);
    if (p) return q('UPDATE pagamentos SET valor = $2 WHERE id = $1', [p.id, req.body.valor]);
    return q('INSERT INTO pagamentos (evento_id, de_id, valor) VALUES ($1, $2, $3)', [e.id, c.id, req.body.valor]);
  }));

  app.post<TId>(`${url}/pagamentos/:id/comprovante`, { schema: { params }, config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, (req) => alterar(req, VALENDO, async (q, e, c) => {
    const [p] = await q(`SELECT g.situacao, g.valor, (SELECT count(*) FROM anexos a WHERE a.pagamento_id = g.id AND a.pedido_id IS NULL) AS enviados, r.id AS recebe, r.usuario_id IS NOT NULL AS confere
      FROM pagamentos g LEFT JOIN convidados x ON x.id = g.para_id LEFT JOIN pessoas r ON r.id = x.pessoa_id WHERE g.id = $1 AND g.de_id = $2`, [req.params.id, c.id]);
    if (!p) throw naoEncontrado('Pagamento');
    if (p.situacao === 'pago') throw new Aviso('Seu pagamento já foi confirmado.', 409);
    if (p.enviados >= MAX_COMPROVANTES) throw new Aviso(`Você já enviou ${MAX_COMPROVANTES} comprovantes. Fale com o organizador.`, 409);
    await gravarAnexo(q, { eventoId: e.id, pagamentoId: req.params.id, corpo: req.body });
    await q(`UPDATE pagamentos SET situacao = 'em_analise', motivo_recusa = '' WHERE id = $1`, [req.params.id]);
    await anotar(q, e.id, c.nome, 'Enviou o comprovante de pagamento.');
    // Quem recebe confere. Sem conta, essa pessoa não é avisada, e quem organiza confere no lugar dela.
    await avisar(q, p.confere ? [p.recebe] : await quemOrganiza(q, e.organizador_id), { evento: e.id, gerir: !p.confere, chave: `comprovante:${req.params.id}:${p.enviados}`, titulo: e.titulo, texto: `${c.nome} enviou um comprovante. Falta você conferir.` });
  }));
  // Cotas a mais, depois do acerto pago. O comprovante do valor novo pode ir junto, no corpo do pedido. Só quem organiza aprova.
  const envio = { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } };
  const quanto = objeto({ cotas: { enum: Array.from({ length: MAX_COTAS }, (_, i) => String(i + 1)) }, valor: { type: 'string', pattern: '^[1-9][0-9]{0,7}$' } });
  app.post<T & { Querystring: { cotas?: string; valor?: string } }>(`${url}/pedidos`, { schema: { params, querystring: quanto }, ...envio }, (req) => alterar(req, VALENDO, async (q, e, c) => {
    // Na vaquinha o valor é livre. No resto, uma cota é a parte de um adulto.
    const livre = e.modulo === 'vaquinha';
    const { cotas, valor } = req.query;
    if (livre ? !valor || cotas : !cotas || valor) throw new Aviso(livre ? 'Escreva quanto você quer dar a mais.' : 'Escolha quantas cotas você quer a mais.');
    const evento = await carregarEvento(q, e.id);
    const alvo = paraMaisCotas(evento, c.id);
    if (typeof alvo === 'string') throw new Aviso(alvo, 409);
    const total = livre ? Number(valor) : Number(cotas) * evento.contas.porAdulto;
    if (total > VALOR_MAX) throw new Aviso('O valor deste pedido passa do limite. Fale com quem organiza.');
    await pedirMais(q, { tipo: 'evento', linha: e }, { alvo: alvo.id, nome: c.nome, cotas: livre ? null : Number(cotas), valor: total, corpo: req.body });
  }));
  app.post<TId>(`${url}/pedidos/:id/comprovante`, { schema: { params }, ...envio }, (req) => alterar(req, VALENDO, (q, e, c) => enviarComprovanteDoPedido(q, { tipo: 'evento', linha: e }, req.params.id, c.id, req.body)));
  /** Tira cotas a mais que já foram pagas e aprovadas. */
  app.post<TId>(`${url}/pedidos/:id/retirar`, { schema: { params }, ...envio }, (req) => alterar(req, VALENDO, (q, e, c) => retirarPedido(q, { tipo: 'evento', linha: e }, req.params.id, c.id)));
  app.delete<TId>(`${url}/pedidos/:id`, { schema: { params } }, (req) => alterar(req, VALENDO, (q, e, c) => desistirDoPedido(q, { tipo: 'evento', linha: e }, req.params.id, c.id)));
  /** Quem recebe confere o próprio dinheiro, sem depender do organizador. */
  app.post<TId & { Body: CorpoPagamento }>(`${url}/pagamentos/:id`, { schema: { params, body: camposPagamento } },
    (req) => alterar(req, VALENDO, (q, e, c) => mudarPagamento(q, e, req.params.id, req.body.acao, req.body.motivo?.trim() ?? '', c.nome, c.usuarioId, c.id)));
  app.get<TId>(`${url}/anexos/:id`, { schema: { params } }, async (req, reply) => {
    const c = await quem(req);
    // O comprovante é de quem paga e de quem recebe. A nota de um gasto, de todo mundo que divide.
    const [a] = await db.turma(c.turmaId, (q) => q('SELECT a.mime, a.conteudo FROM anexos a LEFT JOIN pagamentos p ON p.id = a.pagamento_id WHERE a.id = $1 AND a.evento_id = $3 AND (a.despesa_id IS NOT NULL OR p.de_id = $2 OR p.para_id = $2)', [req.params.id, c.id, c.eventoId]));
    return enviarArquivo(reply, a as any);
  });

  // Presentes: o aniversariante monta a lista, e os outros reservam sem que ele saiba.

  app.post<T & { Body: { nome: string; link?: string } }>(`${url}/presentes`, { schema: { params, body: objeto({ nome: texto(100, 1), link: enderecoWeb }, ['nome']) } }, (req) => alterar(req, MARCADO, (q, e, c) => {
    if (!c.homenageado) throw new Aviso('Só o aniversariante e quem organiza montam a lista.', 403);
    return incluirPresente(q, e, req.body);
  }));
  app.delete<TId>(`${url}/presentes/:id`, { schema: { params } }, (req) => alterar(req, MARCADO, async (q, e, c) => {
    if (!c.homenageado) throw new Aviso('Só o aniversariante e quem organiza montam a lista.', 403);
    if (!(await q('SELECT 1 FROM presentes WHERE id = $1 AND evento_id = $2', [req.params.id, e.id])).length) throw naoEncontrado('Presente');
    await retirarPresente(q, req.params.id, true);
  }));
  /** Com `dividir`, outras pessoas podem entrar no mesmo presente. Quem reservou primeiro é quem escolhe. */
  app.post<TId & { Body: { reservar: boolean; dividir?: boolean } }>(`${url}/presentes/:id`, { schema: { params, body: objeto({ reservar: { type: 'boolean' }, dividir: { type: 'boolean' } }, ['reservar']) } }, (req) => alterar(req, MARCADO, async (q, e, c) => {
    if (c.homenageado || c.olhaHomenageado) throw new Aviso('A lista é sua: quem reserva são os convidados.', 403);
    const { id } = req.params;
    const [p] = await q('SELECT nome, retirado, dividir FROM presentes WHERE id = $1 AND evento_id = $2', [id, e.id]);
    const quem = p ? (await q('SELECT r.convidado_id AS id, c.pessoa_id FROM reservas r JOIN convidados c ON c.id = r.convidado_id WHERE r.presente_id = $1', [id])) : [];
    const outros = quem.filter((r) => r.id !== c.id);
    if (!req.body.reservar) {
      if (outros.length === quem.length) return;
      await q('DELETE FROM reservas WHERE presente_id = $1 AND convidado_id = $2', [id, c.id]);
      if (outros.length) return;
      // O aniversariante já tinha tirado da lista: sem ninguém para dar, o presente some de vez.
      return p!.retirado ? q('DELETE FROM presentes WHERE id = $1', [id]) : q('UPDATE presentes SET dividir = false WHERE id = $1', [id]);
    }
    if (!p || (p.retirado && outros.length === quem.length)) throw new Aviso('Este presente saiu da lista.', 409);
    if (outros.length && !p.dividir) throw new Aviso('Outra pessoa já reservou este presente.', 409);
    if (!outros.length) await q('UPDATE presentes SET dividir = $2 WHERE id = $1', [id, req.body.dividir ?? false]);
    if (outros.length === quem.length) {
      await q('INSERT INTO reservas (evento_id, presente_id, convidado_id) VALUES ($1, $2, $3)', [e.id, id, c.id]);
      await avisar(q, outros.map((r) => r.pessoa_id), { evento: e.id, chave: `dividir:${id}:${c.id}:${Date.now()}`, titulo: e.titulo, texto: `${c.nome} vai dividir com você: ${p.nome}.` });
    }
  }));

  // Vaquinha: o cartão que todos assinam. O aniversariante só vê quando recebe o link.

  app.put<T & { Body: { texto: string } }>(`${url}/cartao`, { schema: { params, body: objeto({ texto: texto(300) }, ['texto']) } }, (req) => alterar(req, VALENDO, (q, e, c) => {
    if (e.modulo !== 'vaquinha') throw new Aviso('Só a vaquinha tem cartão.', 409);
    return q('UPDATE convidados SET cartao = $2 WHERE id = $1', [c.id, req.body.texto.trim()]);
  }));
  /** O aniversariante abre este endereço, então nada daqui fala de dinheiro nem leva ao resto da vaquinha. */
  app.get<T>('/api/publico/cartao/:token', { schema: { params } }, async (req) => {
    const [e] = await db.q('SELECT e.id, e.turma_id, e.modulo, e.status, h.nome AS para, t.nome AS turma FROM eventos e JOIN pessoas h ON h.id = e.homenageado_id JOIN turmas t ON t.id = e.turma_id WHERE e.cartao_token = $1', [req.params.token]);
    if (!e || e.status === 'cancelado' || !ligado(e.modulo)) throw naoEncontrado('Cartão');
    const mensagens = await db.turma(e.turma_id, (q) => q(`SELECT p.nome, c.cartao AS texto FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.evento_id = $1 AND c.cartao <> '' ORDER BY lower(p.nome)`, [e.id]));
    return { para: e.para as string, turma: e.turma as string, mensagens: mensagens.map((m) => ({ nome: nomePublico(m.nome), texto: m.texto as string })) };
  });

  const camposPin = { pin: { type: 'string', pattern: '^[0-9]{4,8}$' }, criar: { type: 'boolean' } };
  const limitePin = { rateLimit: { max: 20, timeWindow: '10 minutes' } };
  /**
   * Abre o que só a pessoa pode ver no amigo secreto. Quem tem conta precisa estar nela. Quem não tem cria um PIN na primeira vez:
   * se o organizador abrir o link antes, a pessoa encontra um PIN que não criou e percebe.
   */
  async function abrir<R>(req: FastifyRequest<T & { Body: { pin?: string; criar?: boolean } }>, fn: (q: Consulta, evento: Linha, c: Quem, tirou: string) => Promise<R>): Promise<R> {
    const c = await quem(req);
    const { pin, criar } = req.body;
    // O erro de PIN precisa ficar gravado, então só vira aviso depois da transação.
    const r = await db.turma(c.turmaId, async (q): Promise<{ aviso: Aviso } | { certo: R }> => {
      const e = await travarEvento(q, c.eventoId, VALENDO);
      const [eu] = await q('SELECT tirou, pin_hash, pin_erros, pin_ate FROM convidados WHERE id = $1 FOR UPDATE', [c.id]);
      if (!e.sorteio_em || !eu!.tirou) return { aviso: new Aviso(e.sorteio_em ? 'Você não está neste sorteio. Fale com o organizador.' : 'O sorteio ainda não foi feito.', 409) };
      if (eu!.pin_hash) {
        if (criar) return { aviso: new Aviso('Já existe um PIN para este link. Se não foi você que criou, peça um novo sorteio.', 409) };
        if (eu!.pin_erros >= PIN_MAXIMO) return { aviso: new Aviso('Este link foi bloqueado por excesso de tentativas. Peça um novo sorteio.', 429) };
        if (eu!.pin_ate && new Date(eu!.pin_ate) > new Date()) return { aviso: new Aviso('Muitas tentativas erradas. Aguarde 15 minutos e tente de novo.', 429) };
        if (!pin || !(await confere(pin, eu!.pin_hash))) {
          await q(`UPDATE convidados SET pin_erros = pin_erros + 1, pin_ate = CASE WHEN (pin_erros + 1) % ${PIN_ERROS} = 0 THEN now() + interval '15 minutes' END WHERE id = $1`, [c.id]);
          return { aviso: new Aviso('PIN incorreto. Se não foi você que criou, peça um novo sorteio.', 403) };
        }
      } else if (c.usuarioId) {
        if (!c.logado) return { aviso: new Aviso('Entre com a sua conta para ver quem você tirou.', 403) };
      } else {
        if (!pin || !criar) return { aviso: new Aviso('Crie um PIN de 4 a 8 números para ver quem você tirou.', 403) };
        await q('UPDATE convidados SET pin_hash = $2 WHERE id = $1', [c.id, await gerarHash(pin)]);
      }
      await q('UPDATE convidados SET pin_erros = 0, pin_ate = NULL, visto_em = coalesce(visto_em, now()) WHERE id = $1', [c.id]);
      return { certo: await fn(q, e, c, decifrar(chave, c.id, eu!.tirou)) };
    });
    if ('aviso' in r) throw r.aviso;
    return r.certo;
  }

  app.post<T & { Body: { pin?: string; criar?: boolean } }>(`${url}/revelar`, { schema: { params, body: objeto(camposPin) }, config: limitePin }, (req) => abrir(req, async (q, _e, _c, tirou) => {
    const [par] = await q('SELECT p.nome, c.desejos FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.id = $1', [tirou]);
    return { nome: par!.nome as string, desejos: par!.desejos as string };
  }));

  /**
   * As duas conversas do amigo secreto: com quem eu tirei, que não sabe quem escreve, e com quem me tirou, que eu não sei quem é.
   * Sem `texto`, só lê. Nada aqui diz de quem veio, nem para quem organiza.
   */
  app.post<T & { Body: { pin?: string; para?: 'tirei' | 'meTirou'; texto?: string } }>(`${url}/recados`, {
    schema: { params, body: objeto({ pin: camposPin.pin, para: { enum: ['tirei', 'meTirou'] }, texto: texto(300, 1) }) }, config: limitePin,
  }, (req) => abrir(req, async (q, e, c, tirou) => {
    const { para, texto: escrito } = req.body;
    const doAmigo = para === 'tirei';
    const recado = escrito?.trim();
    if (para && recado) {
      if (e.status !== 'marcado') throw new Aviso('O evento já foi encerrado, e os recados também.', 409);
      const dono = doAmigo ? tirou : c.id;
      if ((await q('SELECT count(*) AS n FROM recados_amigo WHERE convidado_id = $1', [dono]))[0]!.n >= MAX_RECADOS) throw new Aviso(`Esta conversa chegou a ${MAX_RECADOS} recados, que é o limite.`, 409);
      await q('INSERT INTO recados_amigo (evento_id, convidado_id, do_amigo, texto) VALUES ($1, $2, $3, $4)', [e.id, dono, doAmigo, cifrar(chave, dono, recado)]);
      const outro = (await q('SELECT id, pessoa_id, tirou FROM convidados WHERE evento_id = $1 AND tirou IS NOT NULL', [e.id])).find((x) => (doAmigo ? x.id === tirou : decifrar(chave, x.id, x.tirou) === c.id));
      if (outro) await avisar(q, [outro.pessoa_id], { evento: e.id, chave: `recado:${e.id}:${Date.now()}`, titulo: e.titulo, texto: doAmigo ? 'Quem tirou você deixou um recado, sem dizer o nome.' : 'Quem você tirou escreveu para você.' });
    }
    await q(`UPDATE recados_amigo SET lido_em = now() WHERE lido_em IS NULL AND ${PARA_MIM}`, [c.id, tirou]);
    const conversa = async (dono: string, meus: boolean) => (await q('SELECT do_amigo, texto, em FROM recados_amigo WHERE convidado_id = $1 ORDER BY id', [dono])).map((r) => ({ meu: r.do_amigo === meus, texto: decifrar(chave, dono, r.texto), em: r.em as Date }));
    const [par] = await q('SELECT p.nome FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.id = $1', [tirou]);
    return { nome: par!.nome as string, tirei: await conversa(tirou, true), meTirou: await conversa(c.id, false) };
  }));

  // Games: um link por grupo ou campanha

  const mesa = '/api/publico/jogador/:token';
  async function jogador(token: string) {
    const [j] = await db.q('SELECT j.id, j.turma_id, j.campanha_id, j.pessoa_id, p.nome, k.jogo, k.mestre_id = j.pessoa_id AS mestre FROM campanha_jogadores j JOIN pessoas p ON p.id = j.pessoa_id JOIN campanhas k ON k.id = j.campanha_id WHERE j.token = $1', [token]);
    if (!j || !ligado('jogo')) throw naoEncontrado('Jogador');
    return j;
  }
  async function naMesa(token: string, fn: (q: Consulta, j: Linha) => Promise<unknown>) {
    const j = await jogador(token);
    return db.turma(j.turma_id, async (q) => {
      await fn(q, j);
      return visaoJogador(await carregarCampanha(q, j.campanha_id), j.id, await minhasDatas(q, j.campanha_id, j.pessoa_id));
    });
  }
  async function sessao(q: Consulta, j: Linha, id: string, estados: string[]) {
    const e = await travarEvento(q, id, estados);
    if (e.campanha_id !== j.campanha_id) throw naoEncontrado('Evento');
    return e;
  }
  app.get<T>(mesa, { schema: { params } }, (req) => naMesa(req.params.token, async () => {}));
  app.post<T & { Body: { personagem: string } }>(`${mesa}/personagem`, { schema: { params, body: objeto({ personagem: texto(60) }, ['personagem']) } },
    (req) => naMesa(req.params.token, (q, j) => q('UPDATE campanha_jogadores SET personagem = $2 WHERE id = $1', [j.id, req.body.personagem.trim()])));
  app.post<TId & { Body: CorpoPresenca }>(`${mesa}/sessoes/:id/presenca`, { schema: { params, body: camposPresenca } }, (req) => naMesa(req.params.token, async (q, j) => {
    const e = await sessao(q, j, req.params.id, MARCADO);
    const [c] = await q('SELECT id FROM convidados WHERE evento_id = $1 AND pessoa_id = $2', [e.id, j.pessoa_id]);
    if (!c) throw naoEncontrado('Convidado');
    await responder(q, chave, e, c.id, req.body, nomePublico(j.nome), true);
  }));
  app.post<TId & { Body: { resumo: string } }>(`${mesa}/sessoes/:id/resumo`, { schema: { params, body: objeto({ resumo: texto(5000) }, ['resumo']) } }, (req) => naMesa(req.params.token, async (q, j) => {
    if (!j.mestre) throw new Aviso(`Só o ${termos(j.jogo).mestre} escreve o resumo.`, 403);
    const e = await sessao(q, j, req.params.id, VALENDO);
    await q('UPDATE eventos SET resumo = $2 WHERE id = $1', [e.id, req.body.resumo.trim()]);
  }));
}
