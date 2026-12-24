import { calcularChurrasco, PADRAO_CHURRASCO, type PorPessoa } from '../shared/churrasco.ts';
import { dividir, transferencias, type RegraCrianca } from '../shared/contas.ts';
import type { Jogo } from '../shared/jogos.ts';
import type { Categoria, TipoEvento } from '../shared/modulos.ts';
import { nomePublico } from './boloes.ts';
import type { Consulta, Linha } from './db.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import { MESMO_TELEFONE } from './pelo-link.ts';

export type Resposta = 'vou' | 'talvez' | 'nao';
export interface DadosEvento { regraCrianca?: RegraCrianca; porPessoa?: PorPessoa; precoMin?: number; precoMax?: number; meta?: number; sugerido?: number }
export const COM_ITENS: TipoEvento[] = ['churrasco', 'almoco', 'festa'];
export const COM_CONTAS: TipoEvento[] = COM_ITENS;

export const anotar = (q: Consulta, eventoId: string, autor: string, texto: string) =>
  q('INSERT INTO historico_eventos (evento_id, autor, texto) VALUES ($1, $2, $3)', [eventoId, autor, texto]);

/** Trava o evento durante a alteração, para duas telas abertas não se atropelarem. */
export async function travarEvento(q: Consulta, id: string, exigido: string[] = ['marcado']): Promise<Linha> {
  const [e] = await q('SELECT * FROM eventos WHERE id = $1 FOR UPDATE', [id]);
  if (!e) throw naoEncontrado('Evento');
  if (!exigido.includes(e.status)) throw new Aviso(e.status === 'marcado' ? 'Encerre o evento antes de fazer isso.' : `Este evento está ${e.status} e não aceita mais esta mudança.`, 409);
  return e;
}

/** Tudo sobre um evento, com as contas calculadas. Só circula no servidor: cada tela recebe uma das visões abaixo. */
export async function carregarEvento(q: Consulta, id: string) {
  const [e] = await q(`SELECT e.*, t.nome AS turma, o.nome AS organizador, h.nome AS homenageado, k.nome AS campanha, k.aceita_de_fora AS jogo_aceita, k.minimo, k.mestre_id, k.jogo, k.sistema, me.nome AS mestre
    FROM eventos e JOIN turmas t ON t.id = e.turma_id LEFT JOIN pessoas o ON o.turma_id = e.turma_id AND o.usuario_id = e.organizador_id
    LEFT JOIN pessoas h ON h.id = e.homenageado_id LEFT JOIN campanhas k ON k.id = e.campanha_id LEFT JOIN pessoas me ON me.id = k.mestre_id WHERE e.id = $1`, [id]);
  if (!e) throw naoEncontrado('Evento');
  const linhas = await q(`SELECT c.*, p.nome, p.telefone, p.usuario_id IS NOT NULL AS tem_conta, p.pelo_link, ${MESMO_TELEFONE}, j.personagem FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id
    LEFT JOIN campanha_jogadores j ON j.campanha_id = $2 AND j.pessoa_id = c.pessoa_id WHERE c.evento_id = $1 ORDER BY lower(p.nome)`, [id, e.campanha_id]);
  const itens = await q('SELECT id, categoria, nome, quantidade, responsavel_id FROM itens WHERE evento_id = $1 ORDER BY ordem', [id]);
  const despesas = await q('SELECT id, convidado_id, descricao, valor FROM despesas WHERE evento_id = $1 ORDER BY criado_em, id', [id]);
  const pagamentos = await q(`SELECT p.*, (SELECT coalesce(json_agg(json_build_object('id', a.id, 'mime', a.mime, 'em', a.criado_em) ORDER BY a.criado_em DESC), '[]') FROM anexos a WHERE a.pagamento_id = p.id) AS comprovantes
    FROM pagamentos p WHERE p.evento_id = $1`, [id]);
  const presentes = await q('SELECT id, nome, link, reservado_id, retirado FROM presentes WHERE evento_id = $1 ORDER BY ordem', [id]);
  const restricoes = await q('SELECT id, de_id, para_id FROM restricoes_sorteio WHERE evento_id = $1', [id]);
  const historico = await q('SELECT autor, texto, em FROM historico_eventos WHERE evento_id = $1 ORDER BY id DESC', [id]);

  const dados = e.dados as DadosEvento;
  const convidados = linhas.map((c) => ({
    id: c.id as string, pessoaId: c.pessoa_id as string, token: c.token as string, nome: c.nome as string, telefone: c.telefone as string, temConta: c.tem_conta as boolean, peloLink: c.pelo_link as boolean, mesmoTelefone: c.mesmo_telefone as string | null,
    resposta: c.resposta as Resposta | null, adultos: c.adultos as number, criancas: c.criancas as number, semCarne: c.sem_carne as number, semAlcool: c.sem_alcool as number,
    divide: c.divide as boolean, restricao: c.restricao as string, desejos: c.desejos as string, personagem: (c.personagem ?? '') as string,
    pix: c.pix_chave ? { pixTipo: c.pix_tipo as string, pixChave: c.pix_chave as string, pixTitular: c.pix_titular as string, pixCidade: c.pix_cidade as string } : null,
    noSorteio: c.tirou !== null, viuSorteio: c.visto_em !== null, vistoEm: c.visto_em as Date | null, temPin: c.pin_hash !== null,
  }));
  const vao = convidados.filter((c) => c.resposta === 'vou');
  const soma = <T,>(l: T[], f: (x: T) => number) => l.reduce((t, x) => t + f(x), 0);
  const publico = {
    adultos: soma(vao, (c) => 1 + c.adultos), criancas: soma(vao, (c) => c.criancas),
    semCarne: soma(vao, (c) => c.semCarne), semAlcool: soma(vao, (c) => c.semAlcool),
  };
  const pagou = (cid: string) => soma(despesas.filter((d) => d.convidado_id === cid), (d) => d.valor);
  // Só divide quem vai. Quem pagou algo e não vai continua tendo a receber.
  const contas = dividir(convidados.map((c) => ({ id: c.id, adultos: c.resposta === 'vou' ? 1 + c.adultos : 0, criancas: c.resposta === 'vou' ? c.criancas : 0, pagou: pagou(c.id), divide: c.divide })), dados.regraCrianca ?? 'meia');
  const nomeDe = (cid: string | null) => convidados.find((c) => c.id === cid)?.nome ?? null;
  const pagos = pagamentos.filter((p) => p.situacao === 'pago');

  return {
    id: e.id as string, turmaId: e.turma_id as string, turma: e.turma as string, modulo: e.modulo as TipoEvento, token: e.token as string | null,
    /** Nos jogos, vale para todas as datas. */
    aceitaDeFora: (e.campanha_id ? e.jogo_aceita : e.aceita_de_fora) as boolean | null,
    titulo: e.titulo as string, em: e.em as Date, local: e.local as string, mapa: e.mapa as string, recado: e.recado as string, responderAte: e.responder_ate as Date | null,
    status: e.status as 'marcado' | 'encerrado' | 'cancelado', organizadorId: e.organizador_id as string | null, organizador: e.organizador as string | null,
    homenageadoId: e.homenageado_id as string | null, homenageado: e.homenageado as string | null, resumo: e.resumo as string,
    campanha: e.campanha_id ? { id: e.campanha_id as string, nome: e.campanha as string, jogo: e.jogo as Jogo, sistema: e.sistema as string, minimo: e.minimo as number, mestreId: e.mestre_id as string, mestre: e.mestre as string } : null,
    dados,
    pixEvento: e.pix_chave ? { pixTipo: e.pix_tipo as string, pixChave: e.pix_chave as string, pixTitular: e.pix_titular as string, pixCidade: e.pix_cidade as string } : null,
    convidados, publico,
    compras: e.modulo === 'churrasco' ? calcularChurrasco(publico, dados.porPessoa ?? PADRAO_CHURRASCO) : [],
    itens: itens.map((i) => ({ id: i.id as string, categoria: i.categoria as Categoria, nome: i.nome as string, quantidade: i.quantidade as string, responsavelId: i.responsavel_id as string | null, responsavel: nomeDe(i.responsavel_id) })),
    despesas: despesas.map((d) => ({ id: d.id as string, convidadoId: d.convidado_id as string, quem: nomeDe(d.convidado_id)!, descricao: d.descricao as string, valor: d.valor as number })),
    contas: { ...contas, fechadasEm: e.contas_em as Date | null },
    pagamentos: pagamentos.map((p) => ({
      id: p.id as string, deId: p.de_id as string, de: nomeDe(p.de_id)!, paraId: p.para_id as string | null, para: nomeDe(p.para_id), valor: p.valor as number,
      situacao: p.situacao as 'pendente' | 'em_analise' | 'pago', motivoRecusa: p.motivo_recusa as string, pagoEm: p.pago_em as Date | null,
      comprovantes: p.comprovantes as { id: string; mime: string; em: string }[],
    })).sort((a, b) => a.de.localeCompare(b.de)),
    arrecadado: soma(pagos, (p) => p.valor),
    presentes: presentes.map((p) => ({ id: p.id as string, nome: p.nome as string, link: p.link as string, reservadoId: p.reservado_id as string | null, retirado: p.retirado as boolean })),
    restricoesSorteio: restricoes.map((r) => ({ id: r.id as string, de: nomeDe(r.de_id)!, para: nomeDe(r.para_id)! })),
    sorteio: { em: e.sorteio_em as Date | null, numero: e.sorteio_num as number },
    historico: historico as unknown as { autor: string; texto: string; em: Date }[],
  };
}
export type EventoCompleto = Awaited<ReturnType<typeof carregarEvento>>;

/** Comum a todas as visões. Escrito campo a campo: o que não está aqui não sai do servidor por engano. */
const base = (e: EventoCompleto) => ({
  turma: e.turma, modulo: e.modulo, titulo: e.titulo, em: e.em, local: e.local, mapa: e.mapa, recado: e.recado, responderAte: e.responderAte, status: e.status,
  homenageado: e.homenageado, resumo: e.resumo, dados: e.dados, publico: { adultos: e.publico.adultos, criancas: e.publico.criancas },
  compras: e.compras, sorteio: e.sorteio, arrecadado: e.arrecadado, contas: { total: e.contas.total, porAdulto: e.contas.porAdulto, sobra: e.contas.sobra, fechadasEm: e.contas.fechadasEm },
  /** Só a quantidade: de quem é, apenas o organizador do evento sabe. */
  restricoes: e.convidados.filter((c) => c.restricao && c.resposta !== 'nao').length,
});

/** Tela de quem gere. `quem` é a pessoa que está olhando, porque nem todo gestor pode ver tudo. */
export function visaoGestao(e: EventoCompleto, quem: { pessoaId: string; usuarioId: string }) {
  const organiza = e.organizadorId === quem.usuarioId;
  const homenageado = e.homenageadoId === quem.pessoaId;
  return {
    ...base(e), id: e.id, turmaId: e.turmaId, token: e.token, aceitaDeFora: e.aceitaDeFora, organizador: e.organizador, organiza, souHomenageado: homenageado, homenageadoId: e.homenageadoId,
    meuToken: e.convidados.find((c) => c.pessoaId === quem.pessoaId)?.token ?? null,
    campanha: e.campanha, pixEvento: e.pixEvento, itens: e.itens, despesas: e.despesas, pagamentos: e.pagamentos, historico: e.historico, restricoesSorteio: e.restricoesSorteio,
    convidados: e.convidados.map((c) => ({
      id: c.id, pessoaId: c.pessoaId, token: c.token, nome: c.nome, telefone: c.telefone, temConta: c.temConta, peloLink: c.peloLink, mesmoTelefone: c.mesmoTelefone, resposta: c.resposta, adultos: c.adultos, criancas: c.criancas,
      divide: c.divide, personagem: c.personagem, pix: c.pix, noSorteio: c.noSorteio, viuSorteio: c.viuSorteio, mestre: c.pessoaId === e.campanha?.mestreId,
      parte: e.contas.partes.find((p) => p.id === c.id)!.parte, saldo: e.contas.partes.find((p) => p.id === c.id)!.saldo,
      restricao: organiza ? c.restricao : '',
    })),
    presentes: e.presentes.filter((p) => !(homenageado && p.retirado)).map((p) => ({
      id: p.id, nome: p.nome, link: p.link, retirado: p.retirado,
      reservado: homenageado ? null : p.reservadoId ? nomePublico(e.convidados.find((c) => c.id === p.reservadoId)!.nome) : '',
    })),
  };
}
export type EventoGestao = ReturnType<typeof visaoGestao>;

/** O que qualquer pessoa com o link geral vê. Sem telefone, Pix, comprovante, links pessoais nem reservas de presentes. */
export function visaoGeral(e: EventoCompleto) {
  return {
    ...base(e), homenageado: e.homenageado && nomePublico(e.homenageado), organizador: e.organizador && nomePublico(e.organizador),
    campanha: e.campanha && { nome: e.campanha.nome, jogo: e.campanha.jogo, sistema: e.campanha.sistema, minimo: e.campanha.minimo, mestre: nomePublico(e.campanha.mestre) },
    convidados: e.convidados.map((c) => ({ nome: nomePublico(c.nome), resposta: c.resposta, adultos: c.adultos, criancas: c.criancas, personagem: c.personagem, mestre: c.pessoaId === e.campanha?.mestreId })),
    itens: e.itens.map((i) => ({ id: i.id, categoria: i.categoria, nome: i.nome, quantidade: i.quantidade, responsavel: i.responsavel && nomePublico(i.responsavel) })),
    despesas: e.despesas.map((d) => ({ id: d.id, quem: nomePublico(d.quem), descricao: d.descricao, valor: d.valor })),
    presentes: e.presentes.filter((p) => !p.retirado).map((p) => ({ id: p.id, nome: p.nome, link: p.link })),
    historico: e.historico.map((h) => ({ ...h, autor: nomePublico(h.autor) })),
  };
}
export type EventoGeral = ReturnType<typeof visaoGeral>;

/** Página pessoal. `verReservas` é falso para o aniversariante, inclusive quando ele abre o link de outra pessoa. */
export function visaoConvidado(e: EventoCompleto, id: string, verReservas: boolean) {
  const c = e.convidados.find((x) => x.id === id)!;
  const conta = e.contas.partes.find((p) => p.id === id)!;
  const homenageado = c.pessoaId === e.homenageadoId;
  const reservas = verReservas && !homenageado;
  const pix = (p: EventoCompleto['pagamentos'][number]) => (p.paraId ? e.convidados.find((x) => x.id === p.paraId)!.pix : e.pixEvento);
  return {
    ...visaoGeral(e),
    eu: {
      nome: c.nome, resposta: c.resposta, adultos: c.adultos, criancas: c.criancas, semCarne: c.semCarne, semAlcool: c.semAlcool, desejos: c.desejos,
      /** O texto não volta: quem administra a turma tem o link e o leria por aqui. */
      temRestricao: Boolean(c.restricao),
      homenageado, mestre: c.pessoaId === e.campanha?.mestreId, pix: c.pix, parte: conta.parte, pagou: conta.pagou, saldo: conta.saldo,
      itens: e.itens.filter((i) => i.responsavelId === id).map((i) => i.id), despesas: e.despesas.filter((d) => d.convidadoId === id).map((d) => d.id),
      noSorteio: c.noSorteio, vistoEm: c.vistoEm,
    },
    /** null para o aniversariante: ele não sabe nem que algo foi reservado. */
    reservas: reservas ? {
      minhas: e.presentes.filter((p) => p.reservadoId === id).map((p) => ({ id: p.id, nome: p.nome, retirado: p.retirado })),
      tomadas: e.presentes.filter((p) => p.reservadoId).map((p) => p.id),
    } : null,
    devo: e.pagamentos.filter((p) => p.deId === id).map((p) => {
      const k = pix(p);
      return { id: p.id, para: p.para ?? k?.pixTitular ?? '', valor: p.valor, situacao: p.situacao, motivoRecusa: p.motivoRecusa, comprovantes: p.comprovantes, pix: k && { chave: k.pixChave, titular: k.pixTitular, cidade: k.pixCidade } };
    }),
    recebo: e.pagamentos.filter((p) => p.paraId === id).map((p) => ({ id: p.id, de: p.de, valor: p.valor, situacao: p.situacao, comprovantes: p.comprovantes })),
    /** Lista de desejos de todos: mostrar só a de quem você tirou entregaria o par. */
    desejos: e.modulo === 'amigo' ? e.convidados.filter((x) => x.resposta === 'vou' && x.desejos).map((x) => ({ nome: nomePublico(x.nome), desejos: x.desejos })) : [],
  };
}
export type EventoConvidado = ReturnType<typeof visaoConvidado>;

const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');

/** Fecha as contas: congela presença e despesas e grava o menor número de transferências. */
export async function fecharContas(q: Consulta, evento: Linha, autor: string) {
  const e = await carregarEvento(q, evento.id);
  if (e.contas.fechadasEm) throw new Aviso('As contas já estão fechadas.', 409);
  if (!e.contas.total) throw new Aviso('Registre pelo menos uma despesa antes de fechar as contas.', 409);
  if (!e.contas.partes.some((p) => p.parte)) throw new Aviso('Ninguém confirmado divide os gastos. Confira as presenças.', 409);
  const lista = transferencias(e.contas.partes);
  for (const t of lista) await q('INSERT INTO pagamentos (evento_id, de_id, para_id, valor) VALUES ($1, $2, $3, $4)', [e.id, t.de, t.para, t.valor]);
  await q('UPDATE eventos SET contas_em = now() WHERE id = $1', [e.id]);
  await anotar(q, e.id, autor, `Fechou as contas: ${reais(e.contas.total)}, com ${lista.length} ${lista.length === 1 ? 'transferência' : 'transferências'} para acertar tudo.`);
}

export async function reabrirContas(q: Consulta, evento: Linha, autor: string) {
  if (!evento.contas_em) throw new Aviso('As contas já estão abertas.', 409);
  if ((await q(`SELECT 1 FROM pagamentos WHERE evento_id = $1 AND situacao <> 'pendente' LIMIT 1`, [evento.id])).length) throw new Aviso('Alguém já pagou a sua parte. Desfaça esses pagamentos antes de reabrir as contas.', 409);
  await q('DELETE FROM pagamentos WHERE evento_id = $1', [evento.id]);
  await q('UPDATE eventos SET contas_em = NULL WHERE id = $1', [evento.id]);
  await anotar(q, evento.id, autor, 'Reabriu as contas. As transferências anteriores não valem mais.');
}

export async function incluirDespesa(q: Consulta, evento: Linha, convidadoId: string, d: { descricao: string; valor: number }, autor: string) {
  if (!COM_CONTAS.includes(evento.modulo)) throw new Aviso('Este tipo de evento não divide gastos.', 409);
  if (evento.contas_em) throw new Aviso('As contas já foram fechadas. Peça ao organizador para reabrir.', 409);
  const [c] = await q('SELECT p.nome FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id WHERE c.id = $1 AND c.evento_id = $2', [convidadoId, evento.id]);
  if (!c) throw naoEncontrado('Convidado');
  const [n] = await q('SELECT count(*) AS n FROM despesas WHERE evento_id = $1', [evento.id]);
  if (n!.n >= 200) throw new Aviso('Este evento já tem 200 despesas, que é o limite.', 409);
  const descricao = d.descricao.trim();
  if (!descricao) throw new Aviso('Diga o que foi comprado.');
  await q('INSERT INTO despesas (evento_id, convidado_id, descricao, valor) VALUES ($1, $2, $3, $4)', [evento.id, convidadoId, descricao, d.valor]);
  await anotar(q, evento.id, autor, `Registrou ${reais(d.valor)} de "${descricao}", pago por ${nomePublico(c.nome)}.`);
}
export async function removerDespesa(q: Consulta, evento: Linha, id: string, autor: string, dono?: string) {
  if (evento.contas_em) throw new Aviso('As contas já foram fechadas. Peça ao organizador para reabrir.', 409);
  const [d] = await q('DELETE FROM despesas WHERE id = $1 AND evento_id = $2 AND ($3::uuid IS NULL OR convidado_id = $3) RETURNING *', [id, evento.id, dono ?? null]);
  if (!d) throw naoEncontrado('Despesa');
  await anotar(q, evento.id, autor, `Removeu a despesa "${d.descricao}", de ${reais(d.valor)}.`);
}

/** Confirma, recusa ou desfaz um pagamento. Vale para o acerto de contas e para a vaquinha. */
export async function mudarPagamento(q: Consulta, evento: Linha, id: string, acao: 'confirmar' | 'recusar' | 'desfazer', motivo: string, autor: string, recebedor?: string) {
  const [p] = await q(`SELECT pg.*, a.nome AS de FROM pagamentos pg JOIN convidados c ON c.id = pg.de_id JOIN pessoas a ON a.id = c.pessoa_id
    WHERE pg.id = $1 AND pg.evento_id = $2 AND ($3::uuid IS NULL OR pg.para_id = $3)`, [id, evento.id, recebedor ?? null]);
  if (!p) throw naoEncontrado('Pagamento');
  const nome = nomePublico(p.de);
  // Na vaquinha, quanto cada um deu fica entre a pessoa e quem organiza.
  const valor = evento.modulo === 'vaquinha' ? '' : `, ${reais(p.valor)}`;
  if (acao === 'confirmar') {
    if (p.situacao === 'pago') return;
    await q(`UPDATE pagamentos SET situacao = 'pago', pago_em = now(), motivo_recusa = '' WHERE id = $1`, [id]);
    await anotar(q, evento.id, autor, `Confirmou o pagamento de ${nome}${valor}.`);
  } else if (acao === 'recusar') {
    if (p.situacao !== 'em_analise') throw new Aviso('Não há comprovante aguardando conferência.', 409);
    if (!motivo) throw new Aviso('Escreva o motivo, para a pessoa saber o que corrigir.');
    await q(`UPDATE pagamentos SET situacao = 'pendente', motivo_recusa = $2 WHERE id = $1`, [id, motivo]);
    await anotar(q, evento.id, autor, `Pediu um novo comprovante a ${nome}.`);
  } else {
    if (p.situacao !== 'pago') throw new Aviso('Este pagamento não está confirmado.', 409);
    await q(`UPDATE pagamentos SET situacao = 'pendente', pago_em = NULL WHERE id = $1`, [id]);
    await anotar(q, evento.id, autor, `Desfez a confirmação do pagamento de ${nome}${valor}.`);
  }
}

/** Resumo dos eventos à vista de uma conta ($1), nos módulos ligados ($2). */
const SQL_EVENTOS = `SELECT e.id, e.modulo, e.titulo, e.em, e.local, e.status, e.campanha_id AS "campanhaId", t.id AS "turmaId", t.nome AS turma, coalesce(me.nome, o.nome) AS organizador,
    coalesce(m.papel = 'admin' OR e.organizador_id = $1 OR k.mestre_id = m.id, false) AS gere, e.token,
    CASE WHEN e.campanha_id IS NULL THEN eu.token ELSE (SELECT j.token FROM campanha_jogadores j WHERE j.campanha_id = e.campanha_id AND j.pessoa_id = m.id) END AS "meuToken", eu.resposta AS "minhaResposta",
    e.responder_ate AS "responderAte", e.contas_em IS NOT NULL AS "contasFechadas", e.sorteio_em IS NOT NULL AS sorteado, eu.tirou IS NOT NULL AND eu.visto_em IS NULL AS "verSorteio",
    (e.dados->>'meta')::int AS meta, k.minimo, k.jogo, k.sistema, k.mestre_id = eu.pessoa_id AS "souMestre",
    (SELECT count(*) FROM convidados c WHERE c.evento_id = e.id) AS convidados,
    (SELECT count(*) FROM convidados c WHERE c.evento_id = e.id AND c.resposta = 'vou') AS vao,
    (SELECT count(*) FROM convidados c WHERE c.evento_id = e.id AND c.resposta = 'vou' AND (k.jogo <> 'rpg' OR c.pessoa_id <> k.mestre_id)) AS jogadores,
    (SELECT count(*) FROM convidados c WHERE c.evento_id = e.id AND c.resposta IS NULL) AS "semResposta",
    (SELECT coalesce(sum(p.valor), 0) FROM pagamentos p WHERE p.evento_id = e.id AND p.situacao = 'pago')::int AS arrecadado,
    (SELECT count(*) FROM pagamentos p WHERE p.evento_id = e.id AND p.situacao = 'em_analise' AND (p.para_id = eu.id OR m.papel = 'admin' OR e.organizador_id = $1)) AS "emAnalise",
    (SELECT coalesce(sum(p.valor), 0) FROM pagamentos p WHERE p.evento_id = e.id AND p.situacao = 'pendente' AND p.de_id = eu.id)::int AS devo
  FROM eventos e JOIN turmas t ON t.id = e.turma_id JOIN pessoas m ON m.turma_id = t.id AND m.usuario_id = $1
  LEFT JOIN campanhas k ON k.id = e.campanha_id LEFT JOIN convidados eu ON eu.evento_id = e.id AND eu.pessoa_id = m.id
  LEFT JOIN pessoas o ON o.turma_id = e.turma_id AND o.usuario_id = e.organizador_id LEFT JOIN pessoas me ON me.id = k.mestre_id
  WHERE e.modulo = ANY($2::text[]) AND (e.modulo <> 'vaquinha' OR (e.homenageado_id <> m.id AND (m.papel = 'admin' OR e.organizador_id = $1 OR eu.id IS NOT NULL)))`;

export interface ResumoEvento {
  id: string; modulo: TipoEvento; titulo: string; em: string; local: string; status: 'marcado' | 'encerrado' | 'cancelado'; campanhaId: string | null; turmaId: string; turma: string;
  /** Nos jogos, é o mestre ou quem organiza o grupo. Vazio quando quem criou saiu da turma. */
  organizador: string | null;
  gere: boolean; token: string | null;
  /** Link pessoal. Nos jogos é o do jogador, que reúne todas as datas. */
  meuToken: string | null; minhaResposta: Resposta | null; responderAte: string | null; contasFechadas: boolean; sorteado: boolean; verSorteio: boolean;
  meta: number | null; minimo: number | null; jogo: Jogo | null; sistema: string | null; souMestre: boolean | null; convidados: number; vao: number; jogadores: number; semResposta: number; arrecadado: number; emAnalise: number; devo: number;
}
/** Uma campanha tem oito sessões criadas: a agenda mostra só a próxima de cada uma. */
export async function listarEventos(q: Consulta, usuarioId: string, tipos: TipoEvento[]): Promise<ResumoEvento[]> {
  const todos = await q(`${SQL_EVENTOS} ORDER BY e.em`, [usuarioId, tipos]) as unknown as (Omit<ResumoEvento, 'em'> & { em: Date })[];
  const vistas = new Set<string>();
  const doDia = Date.now() - 12 * 3600_000;
  return todos.filter((e) => {
    if (!e.campanhaId) return true;
    if (e.status !== 'marcado' || +e.em < doDia || vistas.has(e.campanhaId)) return false;
    vistas.add(e.campanhaId);
    return true;
  }) as unknown as ResumoEvento[];
}
