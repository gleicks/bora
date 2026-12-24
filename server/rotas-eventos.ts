import type { FastifyInstance, FastifyRequest } from 'fastify';
import { CATEGORIAS, moduloDe, type Modulo, type TipoEvento } from '../shared/modulos.ts';
import { acessar, exigirGestao, type Acesso, type Alvo } from './acesso.ts';
import { enviarArquivo } from './arquivos.ts';
import { exigirLogin, novoToken } from './auth.ts';
import { nomePublico } from './boloes.ts';
import { completarSessoes } from './campanhas.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import { anotar, carregarEvento, COM_ITENS, fecharContas, incluirDespesa, mudarPagamento, reabrirContas, removerDespesa, travarEvento, visaoGestao, type DadosEvento } from './eventos.ts';
import { convidarPessoas, removerConvidado, responder, type CorpoPresenca } from './presenca.ts';
import { limparDeFora } from './pelo-link.ts';
import { camposPix, idUuid, pix, texto, type CorpoPix } from './rotas-turmas.ts';
import { chaveSorteio, desfazerSorteio, sortearEvento } from './sorteio.ts';

export { texto };
export const inteiro = (minimum: number, maximum: number) => ({ type: 'integer', minimum, maximum });
export const uuid = { type: 'string', format: 'uuid' };
export const dataHora = { type: 'string', format: 'date-time' };
/** Só endereços da web: um "javascript:" viraria código na tela de quem clicasse. */
export const enderecoWeb = { type: 'string', maxLength: 500, pattern: '^(https?://\\S+)?$' };
export const objeto = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', required, additionalProperties: false, properties });
const VALOR_MAX = 10_000_000;
export const camposPresenca = objeto({ resposta: { enum: ['vou', 'talvez', 'nao'] }, adultos: inteiro(0, 20), criancas: inteiro(0, 20), semCarne: inteiro(0, 41), semAlcool: inteiro(0, 21) }, ['resposta']);
export const camposDespesa = { descricao: texto(80, 1), valor: inteiro(1, VALOR_MAX) };
export const camposPagamento = objeto({ acao: { enum: ['confirmar', 'recusar', 'desfazer'] }, motivo: texto(200) }, ['acao']);
export const camposItem = { nome: texto(80, 1), quantidade: texto(40), categoria: { enum: Object.keys(CATEGORIAS) } };
export type CorpoPagamento = { acao: 'confirmar' | 'recusar' | 'desfazer'; motivo?: string };
export const camposPixProprio = objeto(camposPix);

const quantidade = inteiro(0, 20_000);
const camposEvento = {
  titulo: texto(80, 1), em: dataHora, local: texto(200), mapa: enderecoWeb, recado: texto(1000), responderAte: { ...dataHora, nullable: true },
  regraCrianca: { enum: ['inteira', 'meia', 'nada'] }, precoMin: inteiro(0, VALOR_MAX), precoMax: inteiro(0, VALOR_MAX), meta: inteiro(0, VALOR_MAX), sugerido: inteiro(0, VALOR_MAX),
  porPessoa: objeto({ carne: quantidade, carneCrianca: quantidade, semCarne: quantidade, cerveja: quantidade, refrigerante: quantidade, agua: quantidade, gelo: quantidade, carvao: quantidade },
    ['carne', 'carneCrianca', 'semCarne', 'cerveja', 'refrigerante', 'agua', 'gelo', 'carvao']),
  ...camposPix,
};
interface CorpoEvento extends CorpoPix, DadosEvento { titulo: string; em: string; local?: string; mapa?: string; recado?: string; responderAte?: string | null }
type Id = { Params: { id: string } };

const quando = (d: Date | string) => new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

/** Guarda só as opções que o módulo usa. */
function dadosDe(modulo: TipoEvento, c: CorpoEvento): DadosEvento {
  if (modulo === 'amigo') {
    if (c.precoMin && c.precoMax && c.precoMin > c.precoMax) throw new Aviso('O preço mínimo está maior que o máximo.');
    return { precoMin: c.precoMin ?? 0, precoMax: c.precoMax ?? 0 };
  }
  if (modulo === 'vaquinha') return { meta: c.meta ?? 0, sugerido: c.sugerido ?? 0 };
  if (!COM_ITENS.includes(modulo)) return {};
  return { regraCrianca: c.regraCrianca ?? 'meia', ...(modulo === 'churrasco' && c.porPessoa ? { porPessoa: c.porPessoa } : {}) };
}
function pixDaVaquinha(c: CorpoEvento) {
  const p = pix(c);
  // O Pix da turma pode ser do próprio aniversariante, então ele nunca é usado aqui.
  if (!p[1]) throw new Aviso('Informe a chave Pix que vai receber a vaquinha.');
  return p;
}
function exigirPrazo(c: CorpoEvento) {
  if (c.responderAte && new Date(c.responderAte) > new Date(c.em)) throw new Aviso('O prazo para responder precisa terminar antes do evento.');
}

export async function rotasEventos(app: FastifyInstance, { db, modulos }: { db: Banco; modulos: Modulo[] }) {
  app.addHook('preParsing', exigirLogin(db));
  const chave = await chaveSorteio(db);

  async function entrar(req: FastifyRequest, alvo: Alvo): Promise<Acesso> {
    const a = await acessar(db, req.usuario.id, alvo);
    if (a.modulo && !modulos.includes(moduloDe(a.modulo))) throw naoEncontrado('Evento');
    return exigirGestao(a);
  }
  const visao = async (q: Consulta, a: Acesso, usuarioId: string) => visaoGestao(await carregarEvento(q, a.eventoId!), { pessoaId: a.pessoaId, usuarioId });
  /** Confere quem pede, trava o evento, altera e devolve a tela atualizada. */
  async function alterar(req: FastifyRequest, alvo: Alvo, estados: string[], fn: (q: Consulta, evento: Linha, a: Acesso) => Promise<unknown>) {
    const a = await entrar(req, alvo);
    return db.turma(a.turmaId, async (q) => {
      await fn(q, await travarEvento(q, a.eventoId!, estados), a);
      return visao(q, a, req.usuario.id);
    });
  }
  const MARCADO = ['marcado'];
  // O acerto costuma acontecer depois do evento, então encerrar não trava o dinheiro.
  const VALENDO = ['marcado', 'encerrado'];
  const TODOS = [...VALENDO, 'cancelado'];

  app.post<Id & { Body: CorpoEvento & { modulo: Exclude<TipoEvento, 'jogo'>; homenageadoId?: string; incluirTodos?: boolean } }>('/api/turmas/:id/eventos', {
    schema: { params: idUuid, body: objeto({ modulo: { enum: ['churrasco', 'almoco', 'amigo', 'festa', 'vaquinha'] }, homenageadoId: uuid, incluirTodos: { type: 'boolean' }, ...camposEvento }, ['modulo', 'titulo', 'em']) },
  }, async (req) => {
    const c = req.body;
    const a = await acessar(db, req.usuario.id, { turma: req.params.id });
    if (!modulos.includes(moduloDe(c.modulo))) throw new Aviso('Este módulo está desligado neste servidor.', 403);
    exigirPrazo(c);
    const aniversario = c.modulo === 'festa' || c.modulo === 'vaquinha';
    if (aniversario && !c.homenageadoId) throw new Aviso('Escolha de quem é o aniversário.');
    if (c.modulo === 'vaquinha' && c.homenageadoId === a.pessoaId) throw new Aviso('A vaquinha é surpresa: outra pessoa precisa criar a sua.');
    const chavePix = c.modulo === 'vaquinha' ? pixDaVaquinha(c) : [null, null, '', ''];
    return db.turma(a.turmaId, async (q) => {
      if (aniversario && !(await q('SELECT 1 FROM pessoas WHERE id = $1', [c.homenageadoId])).length) throw naoEncontrado('Pessoa');
      const [e] = await q(`INSERT INTO eventos (modulo, token, titulo, em, local, mapa, recado, responder_ate, organizador_id, homenageado_id, dados, pix_tipo, pix_chave, pix_titular, pix_cidade)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *`,
        [c.modulo, c.modulo === 'vaquinha' ? null : novoToken(), c.titulo.trim(), c.em, c.local?.trim() ?? '', c.mapa ?? '', c.recado?.trim() ?? '', c.responderAte ?? null, req.usuario.id, aniversario ? c.homenageadoId : null, JSON.stringify(dadosDe(c.modulo, c)), ...chavePix]);
      await anotar(q, e!.id, req.usuario.nome, 'Criou o evento.');
      if (c.incluirTodos) await convidarPessoas(q, e!, 'ativas', req.usuario.nome);
      return { id: e!.id as string };
    });
  });

  app.get<Id>('/api/eventos/:id', { schema: { params: idUuid } }, async (req) => {
    const a = await entrar(req, { evento: req.params.id });
    return db.turma(a.turmaId, (q) => visao(q, a, req.usuario.id));
  });

  app.put<Id & { Body: CorpoEvento }>('/api/eventos/:id', { schema: { params: idUuid, body: objeto(camposEvento, ['titulo', 'em']) } }, async (req) => {
    const c = req.body;
    exigirPrazo(c);
    return alterar(req, { evento: req.params.id }, MARCADO, async (q, e) => {
      const dados = dadosDe(e.modulo, c);
      if (e.contas_em && dados.regraCrianca !== e.dados.regraCrianca) throw new Aviso('As contas já estão fechadas. Reabra antes de mudar como as crianças entram na divisão.', 409);
      const mudancas: string[] = [];
      const titulo = c.titulo.trim();
      if (titulo !== e.titulo) mudancas.push(`nome para "${titulo}"`);
      if (+new Date(c.em) !== +new Date(e.em)) mudancas.push(`data de ${quando(e.em)} para ${quando(c.em)}`);
      const local = c.local?.trim() ?? '';
      if (local !== e.local) mudancas.push(local ? `local para "${local}"` : 'local, que foi apagado');
      const recado = c.recado?.trim() ?? '';
      if (recado !== e.recado) mudancas.push('recado');
      const [tipo, chavePix, titular, cidade] = e.modulo === 'vaquinha' ? pixDaVaquinha(c) : [null, null, '', ''];
      if (chavePix !== e.pix_chave) mudancas.push('a chave Pix que recebe os pagamentos');
      await q(`UPDATE eventos SET titulo = $2, em = $3, local = $4, mapa = $5, recado = $6, responder_ate = $7, dados = $8, pix_tipo = $9, pix_chave = $10, pix_titular = $11, pix_cidade = $12 WHERE id = $1`,
        [e.id, titulo, c.em, local, c.mapa ?? '', recado, c.responderAte ?? null, JSON.stringify(dados), tipo, chavePix, titular, cidade]);
      if (mudancas.length) await anotar(q, e.id, req.usuario.nome, `Alterou ${mudancas.join('; ')}.`);
    });
  });

  app.delete<Id>('/api/eventos/:id', { schema: { params: idUuid } }, async (req) => {
    const a = await entrar(req, { evento: req.params.id });
    await db.turma(a.turmaId, async (q) => {
      const e = await travarEvento(q, a.eventoId!);
      if (e.campanha_id) throw new Aviso('Cancele a data em vez de excluir, para os jogadores verem o aviso.', 409);
      const [uso] = await q(`SELECT 1 FROM despesas WHERE evento_id = $1 UNION ALL SELECT 1 FROM pagamentos WHERE evento_id = $1 LIMIT 1`, [e.id]);
      if (uso || e.sorteio_num) throw new Aviso('Este evento já tem gastos, pagamentos ou sorteio. Cancele em vez de excluir, para o registro continuar disponível.', 409);
      await q('DELETE FROM eventos WHERE id = $1', [e.id]);
      await limparDeFora(q);
    });
    return { ok: true };
  });

  app.post<Id & { Body: { status: 'marcado' | 'encerrado' | 'cancelado'; motivo?: string } }>('/api/eventos/:id/situacao', {
    schema: { params: idUuid, body: objeto({ status: { enum: ['marcado', 'encerrado', 'cancelado'] }, motivo: texto(200) }, ['status']) },
  }, (req) => {
    const { status } = req.body;
    const motivo = req.body.motivo?.trim() ?? '';
    if (status === 'cancelado' && motivo.length < 3) throw new Aviso('Escreva o motivo, para as pessoas entenderem.');
    return alterar(req, { evento: req.params.id }, status === 'marcado' ? ['encerrado', 'cancelado'] : MARCADO, async (q, e) => {
      // A campanha já pode ter criado outra sessão no lugar da cancelada.
      if (e.campanha_id && e.status === 'cancelado') throw new Aviso('Uma data cancelada não volta. Marque uma data extra na página do jogo.', 409);
      await q('UPDATE eventos SET status = $2 WHERE id = $1', [e.id, status]);
      await anotar(q, e.id, req.usuario.nome, status === 'cancelado' ? `Cancelou o evento. Motivo: ${motivo}` : status === 'encerrado' ? 'Encerrou o evento.' : 'Reabriu o evento.');
      if (e.campanha_id && status === 'cancelado') await completarSessoes(q, e.campanha_id, req.usuario.nome);
    });
  });

  /** Cria outro evento igual, com as mesmas pessoas e a mesma lista. Respostas, gastos e restrições alimentares não passam. */
  app.post<Id & { Body: { titulo: string; em: string } }>('/api/eventos/:id/repetir', { schema: { params: idUuid, body: objeto({ titulo: texto(80, 1), em: dataHora }, ['titulo', 'em']) } }, async (req) => {
    const a = await entrar(req, { evento: req.params.id });
    if (new Date(req.body.em) < new Date()) throw new Aviso('Escolha uma data que ainda não passou.');
    return db.turma(a.turmaId, async (q) => {
      const antigo = await travarEvento(q, a.eventoId!, TODOS);
      if (antigo.campanha_id) throw new Aviso('Para repetir, marque uma data extra na página do jogo.', 409);
      const [e] = await q(`INSERT INTO eventos (modulo, token, titulo, em, local, mapa, recado, organizador_id, homenageado_id, dados, pix_tipo, pix_chave, pix_titular, pix_cidade)
        SELECT modulo, $2, $3, $4, local, mapa, recado, $5, homenageado_id, dados, pix_tipo, pix_chave, pix_titular, pix_cidade FROM eventos WHERE id = $1 RETURNING *`,
        [antigo.id, antigo.token && novoToken(), req.body.titulo.trim(), req.body.em, req.usuario.id]);
      await anotar(q, e!.id, req.usuario.nome, `Criou o evento a partir de "${antigo.titulo}".`);
      const pessoas = await q('SELECT p.id FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.evento_id = $1 AND (p.ativo OR p.usuario_id IS NOT NULL)', [antigo.id]);
      if (pessoas.length) await convidarPessoas(q, e!, pessoas.map((p) => p.id), req.usuario.nome);
      await q('INSERT INTO itens (evento_id, nome, quantidade, categoria) SELECT $2, nome, quantidade, categoria FROM itens WHERE evento_id = $1 ORDER BY ordem', [antigo.id, e!.id]);
      await q(`INSERT INTO restricoes_sorteio (evento_id, de_id, para_id) SELECT $2, nd.id, np.id FROM restricoes_sorteio r
        JOIN convidados d ON d.id = r.de_id JOIN convidados p ON p.id = r.para_id
        JOIN convidados nd ON nd.evento_id = $2 AND nd.pessoa_id = d.pessoa_id JOIN convidados np ON np.evento_id = $2 AND np.pessoa_id = p.pessoa_id WHERE r.evento_id = $1`, [antigo.id, e!.id]);
      return { id: e!.id as string };
    });
  });

  // Links secretos: trocar é o único jeito de fechar um que vazou.

  app.post<Id>('/api/eventos/:id/novo-link', { schema: { params: idUuid } }, (req) => alterar(req, { evento: req.params.id }, TODOS, async (q, e) => {
    if (!e.token) throw new Aviso('A vaquinha não tem link geral.', 409);
    await q('UPDATE eventos SET token = $2 WHERE id = $1', [e.id, novoToken()]);
    await anotar(q, e.id, req.usuario.nome, 'Trocou o link geral. O anterior deixou de valer.');
  }));
  app.post<Id>('/api/convidados/:id/novo-link', { schema: { params: idUuid } }, (req) => alterar(req, { convidado: req.params.id }, TODOS, async (q, e) => {
    if (e.campanha_id) throw new Aviso('Nos jogos, o link vale para todas as datas. Troque na página do jogo.', 409);
    await q('UPDATE convidados SET token = $2 WHERE id = $1', [req.params.id, novoToken()]);
    await anotar(q, e.id, req.usuario.nome, `Trocou o link pessoal de ${await nomeConvidado(q, req.params.id)}. O anterior deixou de valer.`);
  }));

  // Convidados

  app.post<Id & { Body: { pessoaIds: string[] } }>('/api/eventos/:id/convidados', {
    schema: { params: idUuid, body: objeto({ pessoaIds: { type: 'array', minItems: 1, maxItems: 300, uniqueItems: true, items: uuid } }, ['pessoaIds']) },
  }, (req) => alterar(req, { evento: req.params.id }, MARCADO, async (q, e) => {
    if (e.campanha_id) throw new Aviso('Inclua a pessoa na página do jogo, para ela entrar em todas as datas.', 409);
    if (e.contas_em) throw new Aviso('As contas já estão fechadas. Reabra antes de convidar mais gente.', 409);
    if (!(await convidarPessoas(q, e, req.body.pessoaIds, req.usuario.nome))) throw new Aviso('Estas pessoas já estão no evento.', 409);
  }));

  app.put<Id & { Body: CorpoPresenca }>('/api/convidados/:id/presenca', { schema: { params: idUuid, body: camposPresenca } },
    (req) => alterar(req, { convidado: req.params.id }, MARCADO, (q, e) => responder(q, chave, e, req.params.id, req.body, req.usuario.nome, false)));

  app.put<Id & { Body: { divide: boolean } }>('/api/convidados/:id/divide', { schema: { params: idUuid, body: objeto({ divide: { type: 'boolean' } }, ['divide']) } },
    (req) => alterar(req, { convidado: req.params.id }, VALENDO, async (q, e) => {
      if (e.contas_em) throw new Aviso('As contas já estão fechadas. Reabra antes de mudar quem divide.', 409);
      await q('UPDATE convidados SET divide = $2 WHERE id = $1', [req.params.id, req.body.divide]);
      await anotar(q, e.id, req.usuario.nome, `${req.body.divide ? 'Incluiu' : 'Tirou'} ${await nomeConvidado(q, req.params.id)} ${req.body.divide ? 'na' : 'da'} divisão dos gastos.`);
    }));

  app.put<Id & { Body: CorpoPix }>('/api/convidados/:id/pix', { schema: { params: idUuid, body: camposPixProprio } },
    (req) => alterar(req, { convidado: req.params.id }, VALENDO, (q, e) => trocarPix(q, e, req.params.id, req.body, req.usuario.nome)));

  app.delete<Id>('/api/convidados/:id', { schema: { params: idUuid } }, (req) => alterar(req, { convidado: req.params.id }, MARCADO, async (q, e) => {
    if (e.campanha_id) throw new Aviso('Remova a pessoa na página do jogo ou marque que ela não vai nesta data.', 409);
    if (e.contas_em) throw new Aviso('As contas já estão fechadas. Reabra antes de remover alguém.', 409);
    await removerConvidado(q, chave, e, req.params.id, req.usuario.nome);
  }));

  // Itens

  app.post<Id & { Body: { itens: { nome: string; quantidade?: string; categoria?: string }[] } }>('/api/eventos/:id/itens', {
    schema: { params: idUuid, body: objeto({ itens: { type: 'array', minItems: 1, maxItems: 50, items: objeto(camposItem, ['nome']) } }, ['itens']) },
  }, (req) => alterar(req, { evento: req.params.id }, MARCADO, (q, e) => incluirItens(q, e, req.body.itens)));
  app.put<Id & { Body: { responsavelId: string | null } }>('/api/itens/:id', {
    schema: { params: idUuid, body: objeto({ responsavelId: { ...uuid, nullable: true } }, ['responsavelId']) },
  }, (req) => alterar(req, { item: req.params.id }, MARCADO, async (q, e) => {
    const { responsavelId } = req.body;
    if (responsavelId) {
      const [c] = await q('SELECT resposta FROM convidados WHERE id = $1 AND evento_id = $2', [responsavelId, e.id]);
      if (!c) throw naoEncontrado('Convidado');
      if (c.resposta === 'nao') throw new Aviso('Esta pessoa respondeu que não vai. Escolha outra.', 409);
    }
    await q('UPDATE itens SET responsavel_id = $2 WHERE id = $1', [req.params.id, responsavelId]);
  }));
  app.delete<Id>('/api/itens/:id', { schema: { params: idUuid } }, (req) => alterar(req, { item: req.params.id }, MARCADO, async (q, e) => {
    const [i] = await q('DELETE FROM itens WHERE id = $1 RETURNING nome', [req.params.id]);
    await anotar(q, e.id, req.usuario.nome, `Tirou "${i!.nome}" da lista.`);
  }));

  // Dinheiro

  app.post<Id & { Body: { convidadoId: string; descricao: string; valor: number } }>('/api/eventos/:id/despesas', {
    schema: { params: idUuid, body: objeto({ convidadoId: uuid, ...camposDespesa }, ['convidadoId', 'descricao', 'valor']) },
  }, (req) => alterar(req, { evento: req.params.id }, VALENDO, (q, e) => incluirDespesa(q, e, req.body.convidadoId, req.body, req.usuario.nome)));
  app.delete<Id>('/api/despesas/:id', { schema: { params: idUuid } }, (req) => alterar(req, { despesa: req.params.id }, VALENDO, (q, e) => removerDespesa(q, e, req.params.id, req.usuario.nome)));
  app.post<Id & { Body: { fechar: boolean } }>('/api/eventos/:id/contas', { schema: { params: idUuid, body: objeto({ fechar: { type: 'boolean' } }, ['fechar']) } },
    (req) => alterar(req, { evento: req.params.id }, VALENDO, (q, e) => (req.body.fechar ? fecharContas : reabrirContas)(q, e, req.usuario.nome)));
  app.post<Id & { Body: CorpoPagamento }>('/api/pagamentos/:id', { schema: { params: idUuid, body: camposPagamento } },
    (req) => alterar(req, { pagamento: req.params.id }, VALENDO, (q, e) => mudarPagamento(q, e, req.params.id, req.body.acao, req.body.motivo?.trim() ?? '', req.usuario.nome)));
  app.get<Id>('/api/anexos/:id', { schema: { params: idUuid } }, async (req, reply) => {
    const a = await entrar(req, { anexo: req.params.id });
    const [arquivo] = await db.turma(a.turmaId, (q) => q('SELECT mime, conteudo FROM anexos WHERE id = $1', [req.params.id]));
    return enviarArquivo(reply, arquivo as any);
  });

  // Amigo secreto

  const exigirSemSorteio = (e: Linha) => {
    if (e.modulo !== 'amigo') throw new Aviso('Só o amigo secreto tem sorteio.', 409);
    if (e.sorteio_em) throw new Aviso('O sorteio já foi feito. Desfaça antes de mudar as restrições.', 409);
  };
  app.post<Id & { Body: { deId: string; paraId: string; ambos?: boolean } }>('/api/eventos/:id/restricoes', {
    schema: { params: idUuid, body: objeto({ deId: uuid, paraId: uuid, ambos: { type: 'boolean' } }, ['deId', 'paraId']) },
  }, (req) => alterar(req, { evento: req.params.id }, MARCADO, async (q, e) => {
    exigirSemSorteio(e);
    const { deId, paraId, ambos } = req.body;
    if (deId === paraId) throw new Aviso('Ninguém tira a si mesmo. Escolha duas pessoas diferentes.');
    if ((await q('SELECT 1 FROM convidados WHERE evento_id = $1 AND id = ANY($2::uuid[])', [e.id, [deId, paraId]])).length < 2) throw naoEncontrado('Convidado');
    for (const [de, para] of ambos ? [[deId, paraId], [paraId, deId]] : [[deId, paraId]]) await q('INSERT INTO restricoes_sorteio (evento_id, de_id, para_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [e.id, de, para]);
  }));
  app.delete<Id>('/api/restricoes/:id', { schema: { params: idUuid } }, (req) => alterar(req, { restricao: req.params.id }, MARCADO, async (q, e) => {
    exigirSemSorteio(e);
    await q('DELETE FROM restricoes_sorteio WHERE id = $1', [req.params.id]);
  }));
  app.post<Id>('/api/eventos/:id/sorteio', { schema: { params: idUuid } }, (req) => alterar(req, { evento: req.params.id }, MARCADO, (q, e) => {
    if (e.modulo !== 'amigo') throw new Aviso('Só o amigo secreto tem sorteio.', 409);
    return sortearEvento(q, chave, e, req.usuario.nome);
  }));
  app.delete<Id>('/api/eventos/:id/sorteio', { schema: { params: idUuid } }, (req) => alterar(req, { evento: req.params.id }, MARCADO, async (q, e) => {
    if (!e.sorteio_em) throw new Aviso('Ainda não houve sorteio.', 409);
    await desfazerSorteio(q, e.id, req.usuario.nome, 'Desfez o sorteio. Quem já viu o par deve esperar o próximo.');
  }));

  // Presentes da festa

  app.post<Id & { Body: { nome: string; link?: string } }>('/api/eventos/:id/presentes', { schema: { params: idUuid, body: objeto({ nome: texto(100, 1), link: enderecoWeb }, ['nome']) } },
    (req) => alterar(req, { evento: req.params.id }, MARCADO, (q, e) => incluirPresente(q, e, req.body)));
  app.delete<Id>('/api/presentes/:id', { schema: { params: idUuid } }, (req) => alterar(req, { presente: req.params.id }, MARCADO, (q, e, a) => retirarPresente(q, req.params.id, a.pessoaId === e.homenageado_id)));

  app.put<Id & { Body: { resumo: string } }>('/api/eventos/:id/resumo', { schema: { params: idUuid, body: objeto({ resumo: texto(5000) }, ['resumo']) } },
    (req) => alterar(req, { evento: req.params.id }, VALENDO, (q, e) => {
      if (!e.campanha_id) throw new Aviso('Só os jogos têm resumo.', 409);
      return q('UPDATE eventos SET resumo = $2 WHERE id = $1', [e.id, req.body.resumo.trim()]);
    }));
}

export async function nomeConvidado(q: Consulta, id: string): Promise<string> {
  return nomePublico((await q('SELECT p.nome FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.id = $1', [id]))[0]!.nome);
}

/** Pix de quem vai receber no acerto. A troca aparece no histórico, sem a chave. */
export async function trocarPix(q: Consulta, evento: Linha, id: string, c: CorpoPix, autor: string) {
  const [antes] = await q('SELECT pix_chave FROM convidados WHERE id = $1', [id]);
  const [tipo, chave, titular, cidade] = pix(c);
  await q('UPDATE convidados SET pix_tipo = $2, pix_chave = $3, pix_titular = $4, pix_cidade = $5 WHERE id = $1', [id, tipo, chave, titular, cidade]);
  if (chave !== antes!.pix_chave) await anotar(q, evento.id, autor, `${chave ? 'Informou a chave Pix' : 'Removeu a chave Pix'} de ${await nomeConvidado(q, id)}.`);
}

export async function incluirItens(q: Consulta, e: Linha, itens: { nome: string; quantidade?: string; categoria?: string }[], responsavelId: string | null = null) {
  if (!COM_ITENS.includes(e.modulo)) throw new Aviso('Este tipo de evento não tem lista de itens.', 409);
  const [n] = await q('SELECT count(*) AS n FROM itens WHERE evento_id = $1', [e.id]);
  if (n!.n + itens.length > 100) throw new Aviso('A lista vai até 100 itens.', 409);
  for (const i of itens) await q('INSERT INTO itens (evento_id, nome, quantidade, categoria, responsavel_id) VALUES ($1, $2, $3, $4, $5)',
    [e.id, i.nome.trim(), i.quantidade?.trim() ?? '', e.modulo === 'almoco' ? i.categoria ?? 'prato' : 'item', responsavelId]);
}

export async function incluirPresente(q: Consulta, e: Linha, c: { nome: string; link?: string }) {
  if (e.modulo !== 'festa') throw new Aviso('Só a festa de aniversário tem lista de presentes.', 409);
  if (!c.nome.trim()) throw new Aviso('Diga qual é o presente.');
  const [n] = await q('SELECT count(*) AS n FROM presentes WHERE evento_id = $1 AND NOT retirado', [e.id]);
  if (n!.n >= 100) throw new Aviso('A lista vai até 100 presentes.', 409);
  await q('INSERT INTO presentes (evento_id, nome, link) VALUES ($1, $2, $3)', [e.id, c.nome.trim(), c.link ?? '']);
}
/** Quando é o aniversariante que tira, a resposta é sempre a mesma, para não revelar que o item estava reservado. */
export async function retirarPresente(q: Consulta, id: string, doAniversariante: boolean) {
  const [p] = await q('SELECT reservado_id, retirado FROM presentes WHERE id = $1', [id]);
  if (!p || (doAniversariante && p.retirado)) throw naoEncontrado('Presente');
  if (p.reservado_id && !doAniversariante && !p.retirado) throw new Aviso('Alguém já reservou este presente. Peça para a pessoa liberar antes de tirar da lista.', 409);
  await q(p.reservado_id && doAniversariante ? 'UPDATE presentes SET retirado = true WHERE id = $1' : 'DELETE FROM presentes WHERE id = $1', [id]);
}
