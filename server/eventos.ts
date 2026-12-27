import { calcularChurrasco, custoPrevisto, PADRAO_CHURRASCO, type PorPessoa, type Precos } from '../shared/churrasco.ts';
import { dividir, transferencias, type RegraCrianca } from '../shared/contas.ts';
import { mestreJoga, type Jogo } from '../shared/jogos.ts';
import type { Categoria, Contem, TipoEvento } from '../shared/modulos.ts';
import type { Time } from '../shared/times.ts';
import { avisar, avisarCada } from './avisos.ts';
import { carregarDevolucoes, carregarPedidos, exigirSemPedidos, nomePublico, somarPendentes } from './boloes.ts';
import type { Consulta, Linha } from './db.ts';
import { ajustarPedidos } from './devolucoes.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import { MESMO_TELEFONE } from './pelo-link.ts';
import { gravarAnexo } from './arquivos.ts';

export type Resposta = 'vou' | 'talvez' | 'nao';
export interface DadosEvento { regraCrianca?: RegraCrianca; porPessoa?: PorPessoa; precos?: Precos; precoMin?: number; precoMax?: number; meta?: number; sugerido?: number }
export const COM_ITENS: TipoEvento[] = ['churrasco', 'almoco', 'festa'];
export const COM_CONTAS: TipoEvento[] = [...COM_ITENS, 'jogo'];

/** A vaga é de quem respondeu primeiro. Devolve o lugar na fila de quem passou do número de vagas. O `id` é sempre o do cadastro na turma, para o desempate sair igual em toda tela. */
export function lugarNaFila(vao: { id: string; em: Date | string | null }[], maximo: number): Map<string, number> {
  if (!maximo) return new Map();
  const ordem = [...vao].sort((a, b) => +new Date(a.em ?? 0) - +new Date(b.em ?? 0) || a.id.localeCompare(b.id));
  return new Map(ordem.slice(maximo).map((c, i) => [c.id, i + 1]));
}
/** Quem ocupa vaga em uma data de jogo e quem espera, com o cadastro na turma. */
export async function filaDoJogo(q: Consulta, eventoId: string) {
  const vao = await q(`SELECT c.pessoa_id AS id, c.vou_em AS em, k.maximo FROM convidados c JOIN eventos e ON e.id = c.evento_id JOIN campanhas k ON k.id = e.campanha_id
    WHERE c.evento_id = $1 AND c.resposta = 'vou' AND (k.jogo <> 'rpg' OR c.pessoa_id <> k.mestre_id)`, [eventoId]) as unknown as { id: string; em: Date | null; maximo: number }[];
  const fila = lugarNaFila(vao, vao[0]?.maximo ?? 0);
  return { fila, dentro: vao.filter((c) => !fila.has(c.id)).map((c) => c.id) };
}
/** Muda presenças ou vagas em datas de jogo e avisa quem saiu da fila por causa disso. */
export async function comFila<T>(q: Consulta, datas: Linha[], fn: () => Promise<T>): Promise<T> {
  const antes: [Linha, Map<string, number>][] = [];
  for (const e of datas) if (e.campanha_id) antes.push([e, (await filaDoJogo(q, e.id)).fila]);
  const r = await fn();
  for (const [e, fila] of antes) {
    if (!fila.size) continue;
    const entraram = (await filaDoJogo(q, e.id)).dentro.filter((id) => fila.has(id));
    await avisar(q, entraram, { evento: e.id, chave: `vaga:${e.id}:${Date.now()}`, titulo: e.titulo, texto: `Abriu uma vaga em ${dataHora(e.em)}: você saiu da fila e vai jogar.` });
  }
  return r;
}

const TZ = 'America/Sao_Paulo';
/** "28/12 às 20:00" */
export const dataHora = (d: Date | string) => `${new Date(d).toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' })} às ${new Date(d).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })}`;
/** Cadastros de quem ainda quer saber do evento: todos, menos quem respondeu que não vai. */
export const quemAcompanha = async (q: Consulta, eventoId: string) => (await q(`SELECT pessoa_id FROM convidados WHERE evento_id = $1 AND resposta IS DISTINCT FROM 'nao'`, [eventoId])).map((c) => c.pessoa_id as string);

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
  const [e] = await q(`SELECT e.*, t.nome AS turma, o.nome AS organizador, h.nome AS homenageado, k.nome AS campanha, k.aceita_de_fora AS jogo_aceita, k.minimo, k.maximo, k.mestre_id, k.jogo, k.sistema, me.nome AS mestre, an.nome AS anfitriao
    FROM eventos e JOIN turmas t ON t.id = e.turma_id LEFT JOIN pessoas o ON o.turma_id = e.turma_id AND o.usuario_id = e.organizador_id
    LEFT JOIN pessoas h ON h.id = e.homenageado_id LEFT JOIN campanhas k ON k.id = e.campanha_id LEFT JOIN pessoas me ON me.id = k.mestre_id LEFT JOIN pessoas an ON an.id = e.anfitriao_id WHERE e.id = $1`, [id]);
  if (!e) throw naoEncontrado('Evento');
  const linhas = await q(`SELECT c.*, p.nome, p.telefone, p.usuario_id IS NOT NULL AS tem_conta, p.pelo_link, ${MESMO_TELEFONE}, j.personagem FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id
    LEFT JOIN campanha_jogadores j ON j.campanha_id = $2 AND j.pessoa_id = c.pessoa_id WHERE c.evento_id = $1 ORDER BY lower(p.nome)`, [id, e.campanha_id]);
  const itens = await q('SELECT id, categoria, nome, quantidade, responsavel_id, compra, contem FROM itens WHERE evento_id = $1 ORDER BY ordem', [id]);
  const despesas = await q(`SELECT d.id, d.convidado_id, d.descricao, d.valor, (SELECT coalesce(json_agg(json_build_object('id', a.id, 'mime', a.mime, 'em', a.criado_em) ORDER BY a.criado_em), '[]') FROM anexos a WHERE a.despesa_id = d.id) AS notas
    FROM despesas d WHERE d.evento_id = $1 ORDER BY d.criado_em, d.id`, [id]);
  const pagamentos = await q(`SELECT p.*, (SELECT coalesce(json_agg(json_build_object('id', a.id, 'mime', a.mime, 'em', a.criado_em) ORDER BY a.criado_em DESC), '[]') FROM anexos a WHERE a.pagamento_id = p.id AND a.pedido_id IS NULL) AS comprovantes
    FROM pagamentos p WHERE p.evento_id = $1`, [id]);
  const pedidos = await carregarPedidos(q, 'evento', id);
  const devolucoes = await carregarDevolucoes(q, 'evento', id);
  const presentes = await q(`SELECT p.id, p.nome, p.link, p.retirado, p.dividir, (SELECT coalesce(json_agg(r.convidado_id), '[]') FROM reservas r WHERE r.presente_id = p.id) AS reservas FROM presentes p WHERE p.evento_id = $1 ORDER BY p.ordem`, [id]);
  const restricoes = await q('SELECT id, de_id, para_id, grupo FROM restricoes_sorteio WHERE evento_id = $1', [id]);
  const historico = await q('SELECT autor, texto, em FROM historico_eventos WHERE evento_id = $1 ORDER BY id DESC', [id]);
  const rodizio = e.modulo === 'almoco' ? await q(`SELECT c.pessoa_id AS id, p.nome, max(o.em) AS ultima, count(o.id) AS vezes FROM convidados c JOIN pessoas p ON p.id = c.pessoa_id
      LEFT JOIN eventos o ON o.anfitriao_id = c.pessoa_id AND o.modulo = 'almoco' AND o.status <> 'cancelado' AND o.id <> $1 AND o.em < $2
    WHERE c.evento_id = $1 AND c.resposta IS DISTINCT FROM 'nao' GROUP BY c.pessoa_id, p.nome ORDER BY max(o.em) NULLS FIRST, count(o.id), lower(p.nome)`, [id, e.em]) : [];

  const dados = e.dados as DadosEvento;
  const fila = lugarNaFila(linhas.filter((c) => c.resposta === 'vou' && (!e.jogo || mestreJoga(e.jogo) || c.pessoa_id !== e.mestre_id)).map((c) => ({ id: c.pessoa_id, em: c.vou_em })), e.maximo ?? 0);
  const convidados = linhas.map((c) => ({
    id: c.id as string, pessoaId: c.pessoa_id as string, token: c.token as string, nome: c.nome as string, telefone: c.telefone as string, temConta: c.tem_conta as boolean, peloLink: c.pelo_link as boolean, mesmoTelefone: c.mesmo_telefone as string | null,
    resposta: c.resposta as Resposta | null, adultos: c.adultos as number, criancas: c.criancas as number, /** Partes no racha de um jogo. Nos outros eventos é sempre uma. */ cotas: c.cotas as number, semCarne: c.sem_carne as number, semAlcool: c.sem_alcool as number,
    divide: c.divide as boolean, restricao: c.restricao as string, desejos: c.desejos as string, personagem: (c.personagem ?? '') as string,
    pix: c.pix_chave ? { pixTipo: c.pix_tipo as string, pixChave: c.pix_chave as string, pixTitular: c.pix_titular as string, pixCidade: c.pix_cidade as string } : null,
    noSorteio: c.tirou !== null, viuSorteio: c.visto_em !== null, vistoEm: c.visto_em as Date | null, temPin: c.pin_hash !== null,
    cartao: c.cartao as string,
    /** Lugar na fila de espera do jogo. Nulo é quem tem vaga ou não vai. */
    espera: fila.get(c.pessoa_id) ?? null,
  }));
  const vao = convidados.filter((c) => c.resposta === 'vou' && !c.espera);
  const soma = <T,>(l: T[], f: (x: T) => number) => l.reduce((t, x) => t + f(x), 0);
  const publico = {
    adultos: soma(vao, (c) => 1 + c.adultos), criancas: soma(vao, (c) => c.criancas),
    semCarne: soma(vao, (c) => c.semCarne), semAlcool: soma(vao, (c) => c.semAlcool),
  };
  const pagou = (cid: string) => soma(despesas.filter((d) => d.convidado_id === cid), (d) => d.valor);
  // Só divide quem vai. Quem pagou algo e não vai continua tendo a receber.
  const contas = dividir(convidados.map((c) => ({ id: c.id, adultos: vao.includes(c) ? c.cotas + c.adultos : 0, criancas: vao.includes(c) ? c.criancas : 0, pagou: pagou(c.id), divide: c.divide })), dados.regraCrianca ?? 'meia');
  const nomeDe = (cid: string | null) => convidados.find((c) => c.id === cid)?.nome ?? null;
  const pagos = pagamentos.filter((p) => p.situacao === 'pago');
  const compras = e.modulo === 'churrasco' ? calcularChurrasco(publico, dados.porPessoa ?? PADRAO_CHURRASCO, dados.precos) : [];
  const grupos = [...new Set(restricoes.map((r) => r.grupo as string | null).filter((g) => g !== null))].map((g) => restricoes.filter((r) => r.grupo === g));
  const times = (e.times ?? []) as Time[];

  return {
    id: e.id as string, turmaId: e.turma_id as string, turma: e.turma as string, modulo: e.modulo as TipoEvento, token: e.token as string | null,
    /** Nos jogos, vale para todas as datas. */
    aceitaDeFora: (e.campanha_id ? e.jogo_aceita : e.aceita_de_fora) as boolean | null,
    titulo: e.titulo as string, em: e.em as Date, local: e.local as string, mapa: e.mapa as string, recado: e.recado as string, responderAte: e.responder_ate as Date | null,
    status: e.status as 'marcado' | 'encerrado' | 'cancelado', organizadorId: e.organizador_id as string | null, organizador: e.organizador as string | null,
    homenageadoId: e.homenageado_id as string | null, homenageado: e.homenageado as string | null, resumo: e.resumo as string,
    campanha: e.campanha_id ? { id: e.campanha_id as string, nome: e.campanha as string, jogo: e.jogo as Jogo, sistema: e.sistema as string, minimo: e.minimo as number, maximo: e.maximo as number, mestreId: e.mestre_id as string, mestre: e.mestre as string } : null,
    anfitriaoId: e.anfitriao_id as string | null, anfitriao: e.anfitriao as string | null, cartaoToken: e.cartao_token as string | null,
    times: times.map((t) => ({ pontos: t.pontos, nomes: convidados.filter((c) => t.ids.includes(c.pessoaId)).map((c) => c.nome) })),
    /** Quem confirmou depois do sorteio dos times. */
    semTime: times.length ? vao.filter((c) => (mestreJoga(e.jogo) || c.pessoaId !== e.mestre_id) && !times.some((t) => t.ids.includes(c.pessoaId))).map((c) => c.nome) : [],
    /** Quem recebeu há mais tempo vem primeiro, e antes dele quem nunca recebeu. */
    rodizio: rodizio as unknown as { id: string; nome: string; ultima: Date | null; vezes: number }[],
    dados,
    pixEvento: e.pix_chave ? { pixTipo: e.pix_tipo as string, pixChave: e.pix_chave as string, pixTitular: e.pix_titular as string, pixCidade: e.pix_cidade as string } : null,
    convidados, publico,
    compras, custo: custoPrevisto(compras, publico, dados.regraCrianca ?? 'meia'),
    itens: itens.map((i) => ({
      id: i.id as string, categoria: i.categoria as Categoria, nome: i.nome as string, quantidade: i.quantidade as string, responsavelId: i.responsavel_id as string | null, responsavel: nomeDe(i.responsavel_id),
      compra: i.compra as boolean, contem: i.contem as Contem[] | null,
    })),
    /** Sem `convidadoId`, é uma compra feita com o dinheiro da vaquinha. */
    despesas: despesas.map((d) => ({ id: d.id as string, convidadoId: d.convidado_id as string | null, quem: nomeDe(d.convidado_id) ?? 'Vaquinha', descricao: d.descricao as string, valor: d.valor as number, notas: d.notas as { id: string; mime: string; em: string }[] })),
    contas: { ...contas, fechadasEm: e.contas_em as Date | null },
    pagamentos: pagamentos.map((p) => ({
      id: p.id as string, deId: p.de_id as string, de: nomeDe(p.de_id)!, paraId: p.para_id as string | null, para: nomeDe(p.para_id), valor: p.valor as number,
      situacao: p.situacao as 'pendente' | 'em_analise' | 'pago', motivoRecusa: p.motivo_recusa as string, pagoEm: p.pago_em as Date | null,
      comprovantes: p.comprovantes as { id: string; mime: string; em: string }[],
      pedidos: pedidos(p.id), devolucoes: devolucoes(p.id),
    })).sort((a, b) => a.de.localeCompare(b.de)),
    /** O que ainda vai ser devolvido continua aqui. */
    arrecadado: soma(pagos, (p) => p.valor) + soma(pagamentos, (p) => somarPendentes(devolucoes(p.id))), gasto: soma(despesas.filter((d) => !d.convidado_id), (d) => d.valor),
    presentes: presentes.map((p) => ({ id: p.id as string, nome: p.nome as string, link: p.link as string, reservas: p.reservas as string[], dividir: p.dividir as boolean, retirado: p.retirado as boolean })),
    restricoesSorteio: restricoes.filter((r) => !r.grupo).map((r) => ({ id: r.id as string, de: nomeDe(r.de_id)!, para: nomeDe(r.para_id)! })),
    /** Famílias e afins: ninguém do grupo tira ninguém do grupo. */
    gruposSorteio: grupos.map((g) => ({ id: g[0]!.id as string, nomes: [...new Set(g.map((r) => nomeDe(r.de_id)!))].sort((a, b) => a.localeCompare(b)) })),
    sorteio: { em: e.sorteio_em as Date | null, numero: e.sorteio_num as number },
    historico: historico as unknown as { autor: string; texto: string; em: Date }[],
  };
}
export type EventoCompleto = Awaited<ReturnType<typeof carregarEvento>>;

/** Comum a todas as visões. Escrito campo a campo: o que não está aqui não sai do servidor por engano. */
const base = (e: EventoCompleto) => ({
  turma: e.turma, modulo: e.modulo, titulo: e.titulo, em: e.em, local: e.local, mapa: e.mapa, recado: e.recado, responderAte: e.responderAte, status: e.status,
  homenageado: e.homenageado, resumo: e.resumo, dados: e.dados, publico: { adultos: e.publico.adultos, criancas: e.publico.criancas },
  compras: e.compras, custo: e.custo, sorteio: e.sorteio, arrecadado: e.arrecadado, gasto: e.gasto, contas: { total: e.contas.total, porAdulto: e.contas.porAdulto, sobra: e.contas.sobra, fechadasEm: e.contas.fechadasEm },
  /** Só a quantidade: de quem é, apenas o organizador do evento sabe. */
  restricoes: e.convidados.filter((c) => c.restricao && c.resposta !== 'nao').length,
});

const nomes = (e: EventoCompleto, ids: string[]) => e.convidados.filter((c) => ids.includes(c.id)).map((c) => nomePublico(c.nome)).join(', ');

/** Tela de quem gere. `quem` é a pessoa que está olhando, porque nem todo gestor pode ver tudo. */
export function visaoGestao(e: EventoCompleto, quem: { pessoaId: string; usuarioId: string }) {
  const organiza = e.organizadorId === quem.usuarioId;
  const homenageado = e.homenageadoId === quem.pessoaId;
  return {
    ...base(e), id: e.id, turmaId: e.turmaId, token: e.token, aceitaDeFora: e.aceitaDeFora, organizador: e.organizador, organiza, souHomenageado: homenageado, homenageadoId: e.homenageadoId,
    meuToken: e.convidados.find((c) => c.pessoaId === quem.pessoaId)?.token ?? null,
    campanha: e.campanha, pixEvento: e.pixEvento, itens: e.itens, despesas: e.despesas, pagamentos: e.pagamentos, historico: e.historico, restricoesSorteio: e.restricoesSorteio, gruposSorteio: e.gruposSorteio,
    anfitriaoId: e.anfitriaoId, anfitriao: e.anfitriao, rodizio: e.rodizio, times: e.times, semTime: e.semTime,
    cartao: { token: e.cartaoToken, mensagens: e.convidados.filter((c) => c.cartao).map((c) => ({ nome: c.nome, texto: c.cartao })) },
    convidados: e.convidados.map((c) => ({
      id: c.id, pessoaId: c.pessoaId, token: c.token, nome: c.nome, telefone: c.telefone, temConta: c.temConta, peloLink: c.peloLink, mesmoTelefone: c.mesmoTelefone, resposta: c.resposta, adultos: c.adultos, criancas: c.criancas,
      divide: c.divide, cotas: c.cotas, personagem: c.personagem, pix: c.pix, noSorteio: c.noSorteio, viuSorteio: c.viuSorteio, espera: c.espera, mestre: c.pessoaId === e.campanha?.mestreId,
      parte: e.contas.partes.find((p) => p.id === c.id)!.parte, saldo: e.contas.partes.find((p) => p.id === c.id)!.saldo,
      restricao: organiza ? c.restricao : '',
    })),
    presentes: e.presentes.filter((p) => !(homenageado && p.retirado)).map((p) => ({
      id: p.id, nome: p.nome, link: p.link, retirado: p.retirado,
      reservado: homenageado ? null : nomes(e, p.reservas), dividir: !homenageado && p.dividir,
    })),
  };
}
export type EventoGestao = ReturnType<typeof visaoGestao>;

/** O que qualquer pessoa com o link geral vê. Sem telefone, Pix, comprovante, links pessoais nem reservas de presentes. */
export function visaoGeral(e: EventoCompleto) {
  return {
    ...base(e), homenageado: e.homenageado && nomePublico(e.homenageado), organizador: e.organizador && nomePublico(e.organizador),
    campanha: e.campanha && { nome: e.campanha.nome, jogo: e.campanha.jogo, sistema: e.campanha.sistema, minimo: e.campanha.minimo, maximo: e.campanha.maximo, mestre: nomePublico(e.campanha.mestre) },
    anfitriao: e.anfitriao && nomePublico(e.anfitriao), times: e.times.map((t) => ({ nomes: t.nomes.map(nomePublico), pontos: t.pontos })),
    convidados: e.convidados.map((c) => ({ nome: nomePublico(c.nome), resposta: c.resposta, adultos: c.adultos, criancas: c.criancas, cotas: c.cotas, personagem: c.personagem, espera: c.espera, mestre: c.pessoaId === e.campanha?.mestreId })),
    itens: e.itens.map((i) => ({ id: i.id, categoria: i.categoria, nome: i.nome, quantidade: i.quantidade, contem: i.contem, responsavel: i.responsavel && nomePublico(i.responsavel) })),
    despesas: e.despesas.map((d) => ({ id: d.id, quem: nomePublico(d.quem), descricao: d.descricao, valor: d.valor, temNota: d.notas.length > 0 })),
    presentes: e.presentes.filter((p) => !p.retirado).map((p) => ({ id: p.id, nome: p.nome, link: p.link })),
    historico: e.historico.map((h) => ({ ...h, autor: nomePublico(h.autor) })),
  };
}
export type EventoGeral = ReturnType<typeof visaoGeral>;

/** Pagamento em que as cotas a mais desta pessoa vão somar: o maior dos que ela fez. Ou o motivo de ela não poder pedir agora. */
export function paraMaisCotas(e: EventoCompleto, id: string): EventoCompleto['pagamentos'][number] | string {
  const vaquinha = e.modulo === 'vaquinha';
  if (e.status !== 'marcado' && (vaquinha || e.status !== 'encerrado')) return `Este evento está ${e.status} e não aceita mais cotas.`;
  const meus = e.pagamentos.filter((p) => p.deId === id).sort((a, b) => b.valor - a.valor || a.id.localeCompare(b.id));
  if (!meus.length || meus.some((p) => p.situacao !== 'pago')) return 'Dá para pedir mais cotas depois que o seu pagamento for confirmado.';
  if (meus.some((p) => p.pedidos.some((d) => d.situacao === 'aberto'))) return 'Você já tem um pedido esperando resposta.';
  return vaquinha || e.contas.porAdulto ? meus[0]! : 'A parte de cada um é menor que um centavo. Fale com quem organiza.';
}

/** Página pessoal. `verReservas` é falso para o aniversariante, inclusive quando ele abre o link de outra pessoa. */
export function visaoConvidado(e: EventoCompleto, id: string, verReservas: boolean) {
  const c = e.convidados.find((x) => x.id === id)!;
  const conta = e.contas.partes.find((p) => p.id === id)!;
  const homenageado = c.pessoaId === e.homenageadoId;
  const reservas = verReservas && !homenageado;
  const destino = (p: EventoCompleto['pagamentos'][number]) => {
    const k = p.paraId ? e.convidados.find((x) => x.id === p.paraId)!.pix : e.pixEvento;
    return { para: p.para ?? k?.pixTitular ?? '', pix: k && { chave: k.pixChave, titular: k.pixTitular, cidade: k.pixCidade } };
  };
  const mais = paraMaisCotas(e, id);
  return {
    ...visaoGeral(e),
    eu: {
      nome: c.nome, resposta: c.resposta, adultos: c.adultos, criancas: c.criancas, semCarne: c.semCarne, semAlcool: c.semAlcool, desejos: c.desejos,
      /** O texto não volta: quem administra a turma tem o link e o leria por aqui. */
      temRestricao: Boolean(c.restricao),
      homenageado, mestre: c.pessoaId === e.campanha?.mestreId, pix: c.pix, parte: conta.parte, pagou: conta.pagou, saldo: conta.saldo,
      itens: e.itens.filter((i) => i.responsavelId === id).map((i) => i.id), despesas: e.despesas.filter((d) => d.convidadoId === id).map((d) => d.id),
      noSorteio: c.noSorteio, vistoEm: c.vistoEm, espera: c.espera, cartao: c.cartao,
    },
    /** Fotos das notas. Só para quem tem link pessoal, porque uma nota costuma trazer dados de quem comprou. */
    notas: Object.fromEntries(e.despesas.filter((d) => d.notas.length).map((d) => [d.id, d.notas])),
    /** null para o aniversariante: ele não sabe nem que algo foi reservado. */
    reservas: reservas ? {
      minhas: e.presentes.filter((p) => p.reservas.includes(id)).map((p) => ({ id: p.id, nome: p.nome, retirado: p.retirado, dividir: p.dividir, com: nomes(e, p.reservas.filter((r) => r !== id)) })),
      tomadas: e.presentes.filter((p) => p.reservas.length).map((p) => p.id),
      /** Reservados por quem aceita dividir o valor. */
      abertas: e.presentes.filter((p) => p.dividir && p.reservas.length && !p.reservas.includes(id)).map((p) => ({ id: p.id, com: nomes(e, p.reservas) })),
    } : null,
    devo: e.pagamentos.filter((p) => p.deId === id).map((p) => ({ id: p.id, ...destino(p), valor: p.valor, situacao: p.situacao, motivoRecusa: p.motivoRecusa, comprovantes: p.comprovantes, pedidos: p.pedidos, devolucoes: p.devolucoes })),
    recebo: e.pagamentos.filter((p) => p.paraId === id).map((p) => ({ id: p.id, de: p.de, valor: p.valor, situacao: p.situacao, comprovantes: p.comprovantes, pedidos: p.pedidos.filter((d) => d.situacao === 'aberto' || d.situacao === 'aprovado') })),
    /** Depois de pagar, dá para pedir mais cotas. Uma cota é a parte de um adulto; na vaquinha, sem `valorCota`, o valor é livre. Nulo quando não dá. */
    maisCotas: typeof mais === 'string' ? null : { ...destino(mais), valorCota: e.modulo === 'vaquinha' ? null : e.contas.porAdulto },
    /** Lista de desejos de todos: mostrar só a de quem você tirou entregaria o par. */
    desejos: e.modulo === 'amigo' ? e.convidados.filter((x) => x.resposta === 'vou' && x.desejos).map((x) => ({ nome: nomePublico(x.nome), desejos: x.desejos })) : [],
  };
}
export type EventoConvidado = ReturnType<typeof visaoConvidado>;

export const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');

/** Fecha as contas: congela presença e despesas e grava o menor número de transferências. */
export async function fecharContas(q: Consulta, evento: Linha, autor: string, menos: string | null = null) {
  const e = await carregarEvento(q, evento.id);
  if (e.contas.fechadasEm) throw new Aviso('As contas já estão fechadas.', 409);
  if (!e.contas.total) throw new Aviso('Registre pelo menos uma despesa antes de fechar as contas.', 409);
  if (!e.contas.partes.some((p) => p.parte)) throw new Aviso('Ninguém confirmado divide os gastos. Confira as presenças.', 409);
  const lista = transferencias(e.contas.partes);
  await q('INSERT INTO pagamentos (evento_id, de_id, para_id, valor) SELECT $1, * FROM unnest($2::uuid[], $3::uuid[], $4::integer[])', [e.id, lista.map((t) => t.de), lista.map((t) => t.para), lista.map((t) => t.valor)]);
  await q('UPDATE eventos SET contas_em = now() WHERE id = $1', [e.id]);
  await anotar(q, e.id, autor, `Fechou as contas: ${reais(e.contas.total)}, com ${lista.length} ${lista.length === 1 ? 'transferência' : 'transferências'} para acertar tudo.`);
  // Cada um recebe só a sua parte da conta. Quem paga a duas pessoas recebe um aviso com a soma.
  const nome = (id: string) => nomePublico(e.convidados.find((c) => c.id === id)!.nome);
  const partes = e.convidados.flatMap((c) => {
    const paga = lista.filter((t) => t.de === c.id);
    const recebe = lista.filter((t) => t.para === c.id);
    if (!paga.length && !recebe.length) return [];
    const soma = reais([...paga, ...recebe].reduce((t, x) => t + x.valor, 0));
    return [{ pessoaId: c.pessoaId, chave: `contas:${e.id}:${Date.now()}`, texto: paga.length ? `As contas fecharam. Você paga ${soma} a ${paga.map((t) => nome(t.para)).join(' e ')}.` : `As contas fecharam. Você tem ${soma} a receber.` }];
  });
  await avisarCada(q, partes, { evento: e.id, titulo: e.titulo }, menos);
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
/** Compra feita com o dinheiro da vaquinha. Não entra na divisão: só mostra a quem contribuiu o que foi feito com o dinheiro. */
export async function incluirCompra(q: Consulta, evento: Linha, d: { descricao: string; valor: number }, autor: string) {
  if (evento.modulo !== 'vaquinha') throw new Aviso('Escolha quem pagou esta despesa.');
  const descricao = d.descricao.trim();
  if (!descricao) throw new Aviso('Diga o que foi comprado.');
  if ((await q('SELECT count(*) AS n FROM despesas WHERE evento_id = $1', [evento.id]))[0]!.n >= 200) throw new Aviso('Este evento já tem 200 despesas, que é o limite.', 409);
  await q('INSERT INTO despesas (evento_id, convidado_id, descricao, valor) VALUES ($1, NULL, $2, $3)', [evento.id, descricao, d.valor]);
  await anotar(q, evento.id, autor, `Registrou a compra de "${descricao}", por ${reais(d.valor)}.`);
}

const MAX_NOTAS = 3;
/** Foto da nota de um gasto. `dono` limita a quem registrou o gasto. */
export async function guardarNota(q: Consulta, evento: Linha, despesaId: string, corpo: unknown, autor: string, dono?: string) {
  const [d] = await q('SELECT descricao, (SELECT count(*) FROM anexos a WHERE a.despesa_id = despesas.id) AS notas FROM despesas WHERE id = $1 AND evento_id = $2 AND ($3::uuid IS NULL OR convidado_id = $3)', [despesaId, evento.id, dono ?? null]);
  if (!d) throw naoEncontrado('Despesa');
  if (d.notas >= MAX_NOTAS) throw new Aviso(`Cada gasto guarda até ${MAX_NOTAS} fotos.`, 409);
  await gravarAnexo(q, { eventoId: evento.id, despesaId, corpo });
  await anotar(q, evento.id, autor, `Guardou a foto da nota de "${d.descricao}".`);
}
/** Uma foto errada pode mostrar dados de quem comprou, então dá para apagar só ela. Comprovantes de pagamento não se apagam. */
export async function apagarNota(q: Consulta, evento: Linha, id: string, autor: string, dono?: string) {
  const [d] = await q(`DELETE FROM anexos a USING despesas d WHERE a.id = $1 AND a.evento_id = $2 AND d.id = a.despesa_id AND ($3::uuid IS NULL OR d.convidado_id = $3) RETURNING d.descricao`, [id, evento.id, dono ?? null]);
  if (!d) throw naoEncontrado('Arquivo');
  await anotar(q, evento.id, autor, `Apagou uma foto da nota de "${d.descricao}".`);
}

export async function removerDespesa(q: Consulta, evento: Linha, id: string, autor: string, dono?: string) {
  if (evento.contas_em) throw new Aviso('As contas já foram fechadas. Peça ao organizador para reabrir.', 409);
  const [d] = await q('DELETE FROM despesas WHERE id = $1 AND evento_id = $2 AND ($3::uuid IS NULL OR convidado_id = $3) RETURNING *', [id, evento.id, dono ?? null]);
  if (!d) throw naoEncontrado('Despesa');
  await anotar(q, evento.id, autor, `Removeu a despesa "${d.descricao}", de ${reais(d.valor)}.`);
}

/** Corrige o nome e o valor de um gasto. */
export async function mudarDespesa(q: Consulta, evento: Linha, id: string, c: { descricao: string; valor: number }, autor: string) {
  if (evento.contas_em) throw new Aviso('As contas já foram fechadas. Reabra antes de mudar um gasto.', 409);
  const [d] = await q('SELECT descricao, valor FROM despesas WHERE id = $1 AND evento_id = $2', [id, evento.id]);
  if (!d) throw naoEncontrado('Despesa');
  const descricao = c.descricao.trim();
  if (!descricao) throw new Aviso('Diga o que foi comprado.');
  if (descricao === d.descricao && c.valor === d.valor) return;
  await q('UPDATE despesas SET descricao = $2, valor = $3 WHERE id = $1', [id, descricao, c.valor]);
  await anotar(q, evento.id, autor, `Alterou o gasto "${d.descricao}", de ${reais(d.valor)}, para "${descricao}", de ${reais(c.valor)}.`);
}

/** Quem organiza corrige o valor de um pagamento, mesmo confirmado. A parte dos outros não muda. */
export async function mudarValor(q: Consulta, evento: Linha, id: string, valor: number, autor: string, menos: string | null) {
  const [p] = await q('SELECT g.valor, c.pessoa_id, a.nome FROM pagamentos g JOIN convidados c ON c.id = g.de_id JOIN pessoas a ON a.id = c.pessoa_id WHERE g.id = $1 AND g.evento_id = $2', [id, evento.id]);
  if (!p) throw naoEncontrado('Pagamento');
  if (p.valor === valor) return;
  await q('UPDATE pagamentos SET valor = $2 WHERE id = $1', [id, valor]);
  await ajustarPedidos(q, id);
  const nome = nomePublico(p.nome);
  // Na vaquinha, quanto cada um deu fica entre a pessoa e quem organiza.
  const texto = evento.modulo === 'vaquinha' ? `Mudou o valor da contribuição de ${nome}` : `Mudou o pagamento de ${nome} de ${reais(p.valor)} para ${reais(valor)}`;
  await anotar(q, evento.id, autor, texto.endsWith('.') ? texto : `${texto}.`);
  await avisar(q, [p.pessoa_id], { evento: evento.id, chave: `valor:${id}:${Date.now()}`, titulo: evento.titulo, texto: `Quem organiza mudou o seu pagamento de ${reais(p.valor)} para ${reais(valor)}.` }, menos);
}

/** Confirma, recusa ou desfaz um pagamento. Vale para o acerto de contas e para a vaquinha. `menos` é a conta de quem confere. */
export async function mudarPagamento(q: Consulta, evento: Linha, id: string, acao: 'confirmar' | 'recusar' | 'desfazer', motivo: string, autor: string, menos: string | null = null, recebedor?: string) {
  const [p] = await q(`SELECT pg.*, a.nome AS de, a.id AS pessoa_id, EXISTS (SELECT 1 FROM anexos x WHERE x.pagamento_id = pg.id AND x.pedido_id IS NULL) AS anexo FROM pagamentos pg JOIN convidados c ON c.id = pg.de_id JOIN pessoas a ON a.id = c.pessoa_id
    WHERE pg.id = $1 AND pg.evento_id = $2 AND ($3::uuid IS NULL OR pg.para_id = $3)`, [id, evento.id, recebedor ?? null]);
  if (!p) throw naoEncontrado('Pagamento');
  const nome = nomePublico(p.de);
  // Na vaquinha, quanto cada um deu fica entre a pessoa e quem organiza.
  const valor = evento.modulo === 'vaquinha' ? '' : `, ${reais(p.valor)}`;
  const contar = (chave: string, texto: string) => avisar(q, [p.pessoa_id], { evento: evento.id, chave: `${chave}:${id}:${Date.now()}`, titulo: evento.titulo, texto }, menos);
  if (acao === 'confirmar') {
    if (p.situacao === 'pago') return;
    await q(`UPDATE pagamentos SET situacao = 'pago', pago_em = now(), motivo_recusa = '' WHERE id = $1`, [id]);
    // Quem pagou pode ter mandado o comprovante só pelo WhatsApp. O histórico conta que ele não está aqui.
    await anotar(q, evento.id, autor, `Confirmou o pagamento de ${nome}${valor}${p.anexo ? '' : ', sem comprovante no BORA'}.`);
    await contar('pago', `O seu pagamento de ${reais(p.valor)} foi confirmado.`);
  } else if (acao === 'recusar') {
    if (p.situacao !== 'em_analise') throw new Aviso('Não há comprovante aguardando conferência.', 409);
    if (!motivo) throw new Aviso('Escreva o motivo, para a pessoa saber o que corrigir.');
    await q(`UPDATE pagamentos SET situacao = 'pendente', motivo_recusa = $2 WHERE id = $1`, [id, motivo]);
    await anotar(q, evento.id, autor, `Pediu um novo comprovante a ${nome}.`);
    await contar('recusado', `O comprovante não foi aceito: ${motivo}`);
  } else {
    if (p.situacao !== 'pago') throw new Aviso('Este pagamento não está confirmado.', 409);
    await exigirSemPedidos(q, id);
    await q(`UPDATE pagamentos SET situacao = 'pendente', pago_em = NULL WHERE id = $1`, [id]);
    await anotar(q, evento.id, autor, `Desfez a confirmação do pagamento de ${nome}${valor}.`);
  }
}

/** Contribuição que chegou por fora do BORA. Quem organiza registra e já confirma. */
export async function registrarContribuicao(q: Consulta, evento: Linha, convidadoId: string, valor: number, autor: string, menos: string | null) {
  if (evento.modulo !== 'vaquinha') throw new Aviso('Este evento não é uma vaquinha.', 409);
  if (!(await q('SELECT 1 FROM convidados WHERE id = $1 AND evento_id = $2', [convidadoId, evento.id])).length) throw naoEncontrado('Convidado');
  const [p] = await q('SELECT id, situacao FROM pagamentos WHERE de_id = $1 AND para_id IS NULL', [convidadoId]);
  if (p?.situacao === 'pago') throw new Aviso('Esta contribuição já está confirmada. Desfaça a confirmação antes de mudar o valor.', 409);
  const [g] = p ? await q('UPDATE pagamentos SET valor = $2 WHERE id = $1 RETURNING id', [p.id, valor]) : await q('INSERT INTO pagamentos (evento_id, de_id, valor) VALUES ($1, $2, $3) RETURNING id', [evento.id, convidadoId, valor]);
  await mudarPagamento(q, evento, g!.id, 'confirmar', '', autor, menos);
}

/** Resumo dos eventos à vista de uma conta ($1), nos módulos ligados ($2). */
const SQL_EVENTOS = `SELECT e.id, e.modulo, e.titulo, e.em, e.local, e.status, e.campanha_id AS "campanhaId", t.id AS "turmaId", t.nome AS turma, coalesce(me.nome, o.nome) AS organizador,
    coalesce(m.papel = 'admin' OR e.organizador_id = $1 OR k.mestre_id = m.id, false) AS gere, e.token,
    CASE WHEN e.campanha_id IS NULL THEN eu.token ELSE (SELECT j.token FROM campanha_jogadores j WHERE j.campanha_id = e.campanha_id AND j.pessoa_id = m.id) END AS "meuToken", eu.token AS "tokenNaData", eu.resposta AS "minhaResposta",
    e.responder_ate AS "responderAte", e.contas_em IS NOT NULL AS "contasFechadas", e.sorteio_em IS NOT NULL AS sorteado, eu.tirou IS NOT NULL AND eu.visto_em IS NULL AS "verSorteio",
    (e.dados->>'meta')::int AS meta, k.minimo, k.maximo, k.jogo, k.sistema, k.mestre_id = eu.pessoa_id AS "souMestre",
    (SELECT count(*) FROM convidados c WHERE c.evento_id = e.id) AS convidados,
    (SELECT count(*) FROM convidados c WHERE c.evento_id = e.id AND c.resposta = 'vou') AS vao,
    (SELECT count(*) FROM convidados c WHERE c.evento_id = e.id AND c.resposta = 'vou' AND (k.jogo <> 'rpg' OR c.pessoa_id <> k.mestre_id)) AS jogadores,
    CASE WHEN k.maximo > 0 AND eu.resposta = 'vou' AND (k.jogo <> 'rpg' OR eu.pessoa_id <> k.mestre_id) THEN (SELECT CASE WHEN count(*) >= k.maximo THEN count(*) - k.maximo + 1 END FROM convidados c
      WHERE c.evento_id = e.id AND c.resposta = 'vou' AND (k.jogo <> 'rpg' OR c.pessoa_id <> k.mestre_id)
        AND (coalesce(date_trunc('milliseconds', c.vou_em), 'epoch'), c.pessoa_id) < (coalesce(date_trunc('milliseconds', eu.vou_em), 'epoch'), eu.pessoa_id)) END AS espera,
    (SELECT count(*) FROM convidados c WHERE c.evento_id = e.id AND c.resposta IS NULL) AS "semResposta",
    ((SELECT coalesce(sum(p.valor), 0) FROM pagamentos p WHERE p.evento_id = e.id AND p.situacao = 'pago') + (SELECT coalesce(sum(v.valor), 0) FROM devolucoes v WHERE v.evento_id = e.id AND v.feita_em IS NULL))::int AS arrecadado,
    (SELECT count(*) FROM pagamentos p WHERE p.evento_id = e.id AND p.situacao = 'em_analise' AND (p.para_id = eu.id OR m.papel = 'admin' OR e.organizador_id = $1)) AS "emAnalise",
    (SELECT count(*) FROM pedidos_cota d WHERE d.evento_id = e.id AND d.situacao = 'aberto' AND e.status <> 'cancelado' AND (m.papel = 'admin' OR e.organizador_id = $1 OR k.mestre_id = m.id)) AS pedidos,
    (SELECT coalesce(sum(p.valor), 0) FROM pagamentos p WHERE p.evento_id = e.id AND p.situacao = 'pendente' AND p.de_id = eu.id)::int AS devo,
    (SELECT coalesce(sum(d.valor), 0) FROM pedidos_cota d JOIN pagamentos p ON p.id = d.pagamento_id WHERE d.evento_id = e.id AND p.de_id = eu.id AND d.situacao = 'aberto' AND e.status <> 'cancelado' AND NOT EXISTS (SELECT 1 FROM anexos a WHERE a.pedido_id = d.id))::int AS extra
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
  meuToken: string | null; /** Link pessoal só desta data, onde ficam os gastos e o acerto. */ tokenNaData: string | null;
  minhaResposta: Resposta | null; responderAte: string | null; contasFechadas: boolean; sorteado: boolean; verSorteio: boolean;
  meta: number | null; minimo: number | null; maximo: number | null; /** Meu lugar na fila de espera do jogo. */ espera: number | null; jogo: Jogo | null; sistema: string | null; souMestre: boolean | null; convidados: number; vao: number; jogadores: number; semResposta: number; arrecadado: number; emAnalise: number; /** Pedidos de cotas a mais que esperam a resposta desta conta. */ pedidos: number; devo: number; /** Valor das cotas a mais que esta conta pediu e ainda está sem comprovante. */ extra: number;
}
/** Uma campanha tem oito sessões criadas: a agenda mostra só a próxima de cada uma. */
export async function listarEventos(q: Consulta, usuarioId: string, tipos: TipoEvento[]): Promise<ResumoEvento[]> {
  const todos = await q(`${SQL_EVENTOS} ORDER BY e.em`, [usuarioId, tipos]) as unknown as (Omit<ResumoEvento, 'em'> & { em: Date })[];
  const vistas = new Set<string>();
  const doDia = Date.now() - 12 * 3600_000;
  return todos.filter((e) => {
    // Uma conta da quadra ou da pizza que ficou em aberto continua à vista de quem deve ou confere.
    if (!e.campanhaId || e.devo || e.extra || e.emAnalise || e.pedidos) return true;
    if (e.status !== 'marcado' || +e.em < doDia || vistas.has(e.campanhaId)) return false;
    vistas.add(e.campanhaId);
    return true;
  }) as unknown as ResumoEvento[];
}
