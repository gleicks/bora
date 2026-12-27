import { LOTERIAS, acertouExtra, contarAcertos, premioEstimado, ratear, type LoteriaId, type Rateio } from '../shared/loterias.ts';
import type { Consulta, Linha } from './db.ts';
import { Aviso } from './erros.ts';
import { MESMO_TELEFONE } from './pelo-link.ts';

export interface Resultado {
  dezenas: number[];
  dezenas2: number[] | null;
  extra: string | null;
  rateio: Rateio[];
  /** 'aberta' é a API comunitária usada quando o portal da Caixa falha. */
  fonte: 'caixa' | 'aberta' | 'manual';
}

export const registrar = (q: Consulta, bolaoId: string, autor: string, texto: string) =>
  q('INSERT INTO historico (bolao_id, autor, texto) VALUES ($1, $2, $3)', [bolaoId, autor, texto]);

/** "Ana Paula Souza" vira "Ana S.": identifica entre amigos sem expor o nome completo. Emoji ou apelido entre parênteses no fim não conta como sobrenome. */
export function nomePublico(nome: string): string {
  const [primeiro, ...resto] = nome.trim().split(/\s+/);
  const sobrenome = resto.findLast((p) => /^[\p{L}\p{N}]/u.test(p));
  return sobrenome ? `${primeiro} ${[...sobrenome][0]!.toUpperCase()}.` : primeiro!;
}

export const jaSorteou = (b: Linha) => new Date(b.sorteio_em).getTime() <= Date.now();
/** Texto do histórico que denuncia o que foi feito quando o resultado já podia ser conhecido. */
export const marcaTardia = (b: Linha) => (jaSorteou(b) ? ', depois do horário do sorteio' : '');

/** Cotas a mais, pedidas depois do primeiro pagamento. Aprovadas, já estão somadas nas cotas ou no valor de quem pediu. */
export interface Pedido {
  id: string;
  /** Nula na vaquinha, em que cada um escolhe quanto dá. */
  cotas: number | null;
  valor: number; /** 'ajustado' é um aprovado que uma mudança posterior nas cotas já engloba. */ situacao: 'aberto' | 'aprovado' | 'recusado' | 'ajustado'; motivoRecusa: string; em: Date;
  comprovantes: { id: string; mime: string; em: string }[];
}
/** Pedidos de um bolão ou evento, do mais antigo para o mais novo. A resposta separa os de cada participação ou pagamento. */
export async function carregarPedidos(q: Consulta, tipo: 'bolao' | 'evento', id: string): Promise<(alvo: string) => Pedido[]> {
  const linhas = await q(`SELECT coalesce(d.participacao_id, d.pagamento_id) AS alvo, d.id, d.cotas, d.valor, d.situacao, d.motivo_recusa AS "motivoRecusa", d.criado_em AS em,
      (SELECT coalesce(json_agg(json_build_object('id', a.id, 'mime', a.mime, 'em', a.criado_em) ORDER BY a.criado_em DESC), '[]') FROM ${tipo === 'bolao' ? 'arquivos' : 'anexos'} a WHERE a.pedido_id = d.id) AS comprovantes
    FROM pedidos_cota d WHERE d.${tipo}_id = $1 ORDER BY d.criado_em`, [id]);
  return (alvo) => linhas.filter((d) => d.alvo === alvo).map(({ alvo: _, ...d }) => d as unknown as Pedido);
}
/** Dinheiro a devolver a quem tirou cotas que já tinha pagado. */
export interface Devolucao { id: string; /** Nula na vaquinha. */ cotas: number | null; valor: number; em: Date; /** Nula enquanto o dinheiro não voltou. */ feitaEm: Date | null }
export async function carregarDevolucoes(q: Consulta, tipo: 'bolao' | 'evento', id: string): Promise<(alvo: string) => Devolucao[]> {
  const linhas = await q(`SELECT coalesce(participacao_id, pagamento_id) AS alvo, id, cotas, valor, criado_em AS em, feita_em AS "feitaEm" FROM devolucoes WHERE ${tipo}_id = $1 ORDER BY criado_em`, [id]);
  return (alvo) => linhas.filter((d) => d.alvo === alvo).map(({ alvo: _, ...d }) => d as unknown as Devolucao);
}
export const somarPendentes = (l: Devolucao[]) => l.reduce((t, d) => t + (d.feitaEm ? 0 : d.valor), 0);
/** As cotas e o valor da pessoa já incluem o que foi aprovado depois. Desfazer só o primeiro pagamento deixaria a conta errada. */
export async function exigirSemPedidos(q: Consulta, alvo: string) {
  const [d] = await q(`SELECT 1 FROM pedidos_cota WHERE coalesce(participacao_id, pagamento_id) = $1 AND situacao IN ('aberto', 'aprovado') LIMIT 1`, [alvo]);
  if (d) throw new Aviso('Este pagamento tem um pedido de cotas a mais. Desfaça ou recuse o pedido antes.', 409);
  const [v] = await q('SELECT 1 FROM devolucoes WHERE coalesce(participacao_id, pagamento_id) = $1 AND feita_em IS NULL LIMIT 1', [alvo]);
  if (v) throw new Aviso('Esta pessoa tem uma devolução pendente. Marque a devolução antes.', 409);
}

/** Tudo sobre um bolão, já com totais, acertos e rateio calculados. */
export async function carregarBolao(q: Consulta, id: string) {
  const [b] = await q(`SELECT b.*, t.nome AS turma_nome, o.nome AS organizador, t.pix_chave AS turma_chave, t.pix_titular AS turma_titular, t.pix_cidade AS turma_cidade
    FROM boloes b JOIN turmas t ON t.id = b.turma_id LEFT JOIN pessoas o ON o.turma_id = b.turma_id AND o.usuario_id = b.organizador_id WHERE b.id = $1`, [id]);
  if (!b) return null;
  const participacoes = await q(`SELECT x.*, p.nome, p.telefone, p.pelo_link, ${MESMO_TELEFONE},
      (SELECT coalesce(json_agg(json_build_object('id', a.id, 'mime', a.mime, 'em', a.criado_em) ORDER BY a.criado_em DESC), '[]')
       FROM arquivos a WHERE a.participacao_id = x.id AND a.pedido_id IS NULL) AS comprovantes
    FROM participacoes x JOIN pessoas p ON p.id = x.pessoa_id WHERE x.bolao_id = $1 ORDER BY lower(p.nome)`, [id]);
  const jogos = await q('SELECT id, dezenas, extra, preco, apos_sorteio, criado_em FROM jogos WHERE bolao_id = $1 ORDER BY ordem', [id]);
  const bilhetes = await q('SELECT id, mime, apos_sorteio, criado_em FROM arquivos WHERE bolao_id = $1 AND participacao_id IS NULL ORDER BY criado_em', [id]);
  const historico = await q('SELECT autor, texto, em FROM historico WHERE bolao_id = $1 ORDER BY id DESC', [id]);
  const pedidos = await carregarPedidos(q, 'bolao', id);
  const devolucoes = await carregarDevolucoes(q, 'bolao', id);
  const aDevolver = participacoes.reduce((t, p) => t + somarPendentes(devolucoes(p.id)), 0);

  const l = LOTERIAS[b.loteria as LoteriaId];
  const resultado = b.resultado as Resultado | null;
  const soma = (linhas: Linha[], f: (x: Linha) => number) => linhas.reduce((t, x) => t + f(x), 0);
  const pagas = participacoes.filter((p) => p.pagamento === 'pago');
  const cotas = soma(participacoes, (p) => p.cotas);
  const cotasPagas = soma(pagas, (p) => p.cotas);
  const custoJogos = soma(jogos, (j) => j.preco);
  const { porCota, sobra } = ratear(b.premio ?? 0, cotasPagas);
  const jogosLidos = jogos.map((j) => ({
    id: j.id as string,
    dezenas: j.dezenas as number[],
    extra: j.extra as string | null,
    preco: j.preco as number,
    aposSorteio: j.apos_sorteio as boolean,
    acertos: resultado ? contarAcertos(l, j.dezenas, resultado.dezenas) : null,
    acertos2: resultado?.dezenas2 ? contarAcertos(l, j.dezenas, resultado.dezenas2) : null,
    acertouExtra: resultado ? acertouExtra(l, j.extra, resultado.extra) : false,
  }));

  return {
    id: b.id as string,
    turmaId: b.turma_id as string,
    turma: b.turma_nome as string,
    organizador: b.organizador as string | null,
    token: b.token as string,
    /** Aceita quem não é da turma pelo link geral. Nulo é quem ainda não decidiu. */
    aceitaDeFora: b.aceita_de_fora as boolean | null,
    titulo: b.titulo as string,
    loteria: b.loteria as LoteriaId,
    concurso: b.concurso as number | null,
    sorteioEm: b.sorteio_em as Date,
    pagarAte: b.pagar_ate as Date,
    valorCota: b.valor_cota as number,
    outrosCustos: b.outros_custos as number,
    recado: b.recado as string,
    status: b.status as 'aberto' | 'fechado' | 'apurado' | 'cancelado',
    resultado,
    premio: b.premio as number | null,
    premioEstimado: resultado ? premioEstimado(l, jogosLidos, resultado) : null,
    /** Para onde pagar: a chave própria do bolão ou, sem ela, a da turma. */
    pix: b.pix_chave ? { chave: b.pix_chave as string, titular: b.pix_titular as string, cidade: b.pix_cidade as string }
      : b.turma_chave ? { chave: b.turma_chave as string, titular: b.turma_titular as string, cidade: b.turma_cidade as string } : null,
    pixProprio: b.pix_chave ? { pixTipo: b.pix_tipo as string, pixChave: b.pix_chave as string, pixTitular: b.pix_titular as string, pixCidade: b.pix_cidade as string } : null,
    totais: {
      cotas, cotasPagas,
      /** O que ainda vai ser devolvido continua aqui, mas não conta no saldo. */
      arrecadado: cotasPagas * b.valor_cota + aDevolver, aDevolver,
      previsto: cotas * b.valor_cota,
      custoJogos,
      saldo: cotasPagas * b.valor_cota - custoJogos - b.outros_custos,
      premioPorCota: porCota, premioSobra: sobra,
    },
    participacoes: participacoes.map((p) => ({
      id: p.id as string,
      pessoaId: p.pessoa_id as string,
      token: p.token as string,
      nome: p.nome as string,
      telefone: p.telefone as string,
      peloLink: p.pelo_link as boolean,
      mesmoTelefone: p.mesmo_telefone as string | null,
      cotas: p.cotas as number,
      valor: p.cotas * b.valor_cota,
      pagamento: p.pagamento as 'pendente' | 'em_analise' | 'pago',
      pagoEm: p.pago_em as Date | null,
      motivoRecusa: p.motivo_recusa as string,
      premio: p.pagamento === 'pago' ? porCota * p.cotas : 0,
      premioPagoEm: p.premio_pago_em as Date | null,
      comprovantes: p.comprovantes as { id: string; mime: string; em: string }[],
      pedidos: pedidos(p.id), devolucoes: devolucoes(p.id),
    })),
    jogos: jogosLidos,
    bilhetes: bilhetes.map((a) => ({ id: a.id as string, mime: a.mime as string, aposSorteio: a.apos_sorteio as boolean })),
    historico: historico as unknown as { autor: string; texto: string; em: Date }[],
  };
}
export type BolaoCompleto = NonNullable<Awaited<ReturnType<typeof carregarBolao>>>;

/** O que qualquer pessoa com o link vê. Sem telefone, sem chave Pix, sem comprovante e sem links pessoais. A lista é do que sai: campo novo só aparece se entrar aqui. */
export function visaoPublica(b: BolaoCompleto) {
  const { turma, token, titulo, loteria, concurso, sorteioEm, pagarAte, valorCota, outrosCustos, recado, status, resultado, premio, totais, jogos, bilhetes } = b;
  return {
    turma, token, titulo, loteria, concurso, sorteioEm, pagarAte, valorCota, outrosCustos, recado, status, resultado, premio, totais, jogos, bilhetes,
    organizador: b.organizador && nomePublico(b.organizador),
    historico: b.historico.map((h) => ({ ...h, autor: nomePublico(h.autor) })),
    participacoes: b.participacoes.map((p) => ({
      nome: nomePublico(p.nome), cotas: p.cotas, pagamento: p.pagamento, premio: p.premio, premioPagoEm: p.premioPagoEm,
    })),
  };
}
export type BolaoPublico = ReturnType<typeof visaoPublica>;
