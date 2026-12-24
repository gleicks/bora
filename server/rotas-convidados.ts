import type { FastifyInstance, FastifyRequest } from 'fastify';
import { termos } from '../shared/jogos.ts';
import { moduloDe, type Modulo } from '../shared/modulos.ts';
import { enviarArquivo, tipoReal } from './arquivos.ts';
import { confere, gerarHash, lerSessao } from './auth.ts';
import { nomePublico } from './boloes.ts';
import { carregarCampanha, visaoJogador } from './campanhas.ts';
import { decifrar } from './cofre.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { acharEvento, verEntrada } from './entrada.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import { anotar, carregarEvento, COM_ITENS, incluirDespesa, mudarPagamento, removerDespesa, travarEvento, visaoConvidado, visaoGeral } from './eventos.ts';
import { responder, type CorpoPresenca } from './presenca.ts';
import { camposDespesa, camposItem, camposPagamento, camposPixProprio, camposPresenca, enderecoWeb, incluirItens, incluirPresente, inteiro, objeto, retirarPresente, texto, trocarPix, uuid, type CorpoPagamento } from './rotas-eventos.ts';
import type { CorpoPix } from './rotas-turmas.ts';
import { chaveSorteio, PIN_MAXIMO } from './sorteio.ts';

const params = { type: 'object', properties: { token: { type: 'string', pattern: '^[A-Za-z0-9_-]{24}$' }, id: uuid } };
type T = { Params: { token: string } };
type TId = { Params: { token: string; id: string } };
const MAX_COMPROVANTES = 5;
const PIN_ERROS = 5;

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
    const [p] = await q('SELECT pin_hash IS NOT NULL AS pin FROM convidados WHERE id = $1', [c.id]);
    return {
      ...visaoConvidado(await carregarEvento(q, c.eventoId), c.id, !c.olhaHomenageado),
      /** Como esta pessoa abre o próprio par no amigo secreto. */
      abrirPar: p!.pin ? 'pin' as const : c.usuarioId ? (c.logado ? 'conta' as const : 'entrar' as const) : 'criar_pin' as const,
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
  app.post<T & { Body: { nome: string; quantidade?: string; categoria?: string } }>(`${url}/itens`, { schema: { params, body: objeto(camposItem, ['nome']) } }, (req) => alterar(req, MARCADO, async (q, e, c) => {
    if (!COM_ITENS.includes(e.modulo)) throw new Aviso('Este tipo de evento não tem lista de itens.', 409);
    const [eu] = await q('SELECT resposta FROM convidados WHERE id = $1', [c.id]);
    if (eu!.resposta === 'nao') throw new Aviso('Você respondeu que não vai. Mude a resposta para levar algo.', 409);
    await incluirItens(q, e, [req.body], c.id);
    await anotar(q, e.id, c.nome, `Vai levar "${req.body.nome.trim()}".`);
  }));
  app.post<TId & { Body: { assumir: boolean } }>(`${url}/itens/:id`, { schema: { params, body: objeto({ assumir: { type: 'boolean' } }, ['assumir']) } }, (req) => alterar(req, MARCADO, async (q, e, c) => {
    if (!req.body.assumir) return q('UPDATE itens SET responsavel_id = NULL WHERE id = $1 AND responsavel_id = $2', [req.params.id, c.id]);
    const [eu] = await q('SELECT resposta FROM convidados WHERE id = $1', [c.id]);
    if (eu!.resposta === 'nao') throw new Aviso('Você respondeu que não vai. Mude a resposta para levar algo.', 409);
    const [i] = await q('UPDATE itens SET responsavel_id = $2 WHERE id = $1 AND evento_id = $3 AND (responsavel_id IS NULL OR responsavel_id = $2) RETURNING id', [req.params.id, c.id, e.id]);
    if (!i) throw new Aviso('Outra pessoa já assumiu este item, ou ele saiu da lista.', 409);
  }));

  app.post<T & { Body: { descricao: string; valor: number } }>(`${url}/despesas`, { schema: { params, body: objeto(camposDespesa, ['descricao', 'valor']) } },
    (req) => alterar(req, VALENDO, (q, e, c) => incluirDespesa(q, e, c.id, req.body, c.nome)));
  app.delete<TId>(`${url}/despesas/:id`, { schema: { params } }, (req) => alterar(req, VALENDO, (q, e, c) => removerDespesa(q, e, req.params.id, c.nome, c.id)));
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
    const [p] = await q('SELECT situacao, (SELECT count(*) FROM anexos a WHERE a.pagamento_id = pagamentos.id) AS enviados FROM pagamentos WHERE id = $1 AND de_id = $2', [req.params.id, c.id]);
    if (!p) throw naoEncontrado('Pagamento');
    if (p.situacao === 'pago') throw new Aviso('Seu pagamento já foi confirmado.', 409);
    if (p.enviados >= MAX_COMPROVANTES) throw new Aviso(`Você já enviou ${MAX_COMPROVANTES} comprovantes. Fale com o organizador.`, 409);
    const corpo = req.body as unknown;
    const mime = Buffer.isBuffer(corpo) ? tipoReal(corpo) : null;
    if (!mime) throw new Aviso('Envie uma foto (JPG, PNG ou WebP) ou um PDF.');
    await q('INSERT INTO anexos (evento_id, pagamento_id, mime, tamanho, conteudo) VALUES ($1, $2, $3, $4, $5)', [e.id, req.params.id, mime, (corpo as Buffer).length, corpo]);
    await q(`UPDATE pagamentos SET situacao = 'em_analise', motivo_recusa = '' WHERE id = $1`, [req.params.id]);
    await anotar(q, e.id, c.nome, 'Enviou o comprovante de pagamento.');
  }));
  /** Quem recebe confere o próprio dinheiro, sem depender do organizador. */
  app.post<TId & { Body: CorpoPagamento }>(`${url}/pagamentos/:id`, { schema: { params, body: camposPagamento } },
    (req) => alterar(req, VALENDO, (q, e, c) => mudarPagamento(q, e, req.params.id, req.body.acao, req.body.motivo?.trim() ?? '', c.nome, c.id)));
  app.get<TId>(`${url}/anexos/:id`, { schema: { params } }, async (req, reply) => {
    const c = await quem(req);
    const [a] = await db.turma(c.turmaId, (q) => q('SELECT a.mime, a.conteudo FROM anexos a JOIN pagamentos p ON p.id = a.pagamento_id WHERE a.id = $1 AND (p.de_id = $2 OR p.para_id = $2)', [req.params.id, c.id]));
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
  app.post<TId & { Body: { reservar: boolean } }>(`${url}/presentes/:id`, { schema: { params, body: objeto({ reservar: { type: 'boolean' } }, ['reservar']) } }, (req) => alterar(req, MARCADO, async (q, e, c) => {
    if (c.homenageado || c.olhaHomenageado) throw new Aviso('A lista é sua: quem reserva são os convidados.', 403);
    if (!req.body.reservar) {
      await q('DELETE FROM presentes WHERE id = $1 AND reservado_id = $2 AND retirado', [req.params.id, c.id]);
      return q('UPDATE presentes SET reservado_id = NULL WHERE id = $1 AND reservado_id = $2', [req.params.id, c.id]);
    }
    const [p] = await q('UPDATE presentes SET reservado_id = $2 WHERE id = $1 AND evento_id = $3 AND NOT retirado AND (reservado_id IS NULL OR reservado_id = $2) RETURNING id', [req.params.id, c.id, e.id]);
    if (!p) throw new Aviso('Outra pessoa já reservou este presente, ou ele saiu da lista.', 409);
  }));

  /**
   * Mostra quem a pessoa tirou. Quem tem conta precisa estar nela. Quem não tem cria um PIN na primeira vez:
   * se o organizador abrir o link antes, a pessoa encontra um PIN que não criou e percebe.
   */
  app.post<T & { Body: { pin?: string; criar?: boolean } }>(`${url}/revelar`, {
    schema: { params, body: objeto({ pin: { type: 'string', pattern: '^[0-9]{4,8}$' }, criar: { type: 'boolean' } }) },
    config: { rateLimit: { max: 20, timeWindow: '10 minutes' } },
  }, async (req) => {
    const c = await quem(req);
    const { pin, criar } = req.body;
    // O erro de PIN precisa ficar gravado, então só vira aviso depois da transação.
    const r = await db.turma(c.turmaId, async (q): Promise<{ aviso: Aviso } | { nome: string; desejos: string }> => {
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
      const [par] = await q('SELECT p.nome, c.desejos FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.id = $1', [decifrar(chave, c.id, eu!.tirou)]);
      return { nome: par!.nome, desejos: par!.desejos };
    });
    if ('aviso' in r) throw r.aviso;
    return r;
  });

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
      return visaoJogador(await carregarCampanha(q, j.campanha_id), j.id);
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
