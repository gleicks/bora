import type { ReactNode } from 'react';
import type { ResumoEvento } from '../../server/eventos.ts';
import { JOGOS, type Jogo } from '../../shared/jogos.ts';
import { LOTERIAS } from '../../shared/loterias.ts';
import { EVENTOS } from '../../shared/modulos.ts';
import { diaCurto, falta, hora, plural, reais } from '../formato.ts';
import { emAndamento, proximoPasso, type Resumo } from '../paginas/Boloes.tsx';
import { eventoEmAndamento, ICONES, ICONES_JOGOS, passoEvento } from './evento.tsx';
import { Trevo } from './marca.tsx';
import { IconeLinha, NomeLinha, Passo, Progresso, Tabela, type Coluna } from './tabela.tsx';

/** Evento ou bolão, no formato comum das listas. */
export interface Marcado {
  id: string; titulo: string; abaixo: string; em: string; icone: ReactNode; para: string; state: object;
  tipo: string; organizador: string | null; turma: string; passo: { texto: string; urgente: boolean };
  /** Quem vai, ou quem pagou, sobre o total. */
  progresso: [number, number] | null; cota: number | null; ativo: boolean; cancelado: boolean;
}

export function deEvento(e: ResumoEvento): Marcado {
  const Icone = e.jogo ? ICONES_JOGOS[e.jogo] : ICONES[e.modulo];
  const passo = passoEvento(e);
  const gerir = e.campanhaId ? `/campanhas/${e.campanhaId}` : `/eventos/${e.id}`;
  const minha = e.meuToken && `/${e.campanhaId ? 'm' : 'v'}/${e.meuToken}`;
  return {
    id: e.id, titulo: e.titulo, abaixo: e.local, em: e.em, icone: <IconeLinha cor={EVENTOS[e.modulo].cor}><Icone size={20} aria-hidden /></IconeLinha>,
    para: e.gere && !(passo.pessoal && minha) ? gerir : minha || `/e/${e.token}`, state: { app: true, ...(e.gere ? { gerir } : {}) },
    tipo: e.jogo ? e.sistema || JOGOS[e.jogo].nome : EVENTOS[e.modulo].nome, organizador: e.organizador, turma: e.turma, passo,
    progresso: e.status === 'cancelado' || e.modulo === 'vaquinha' ? null : [e.vao, e.convidados], cota: null, ativo: eventoEmAndamento(e), cancelado: e.status === 'cancelado',
  };
}

export function deBolao(b: Resumo): Marcado {
  const l = LOTERIAS[b.loteria];
  return {
    id: b.id, titulo: b.titulo, abaixo: `${l.nome}${b.concurso ? `, concurso ${b.concurso}` : ''}`, em: b.sorteioEm, icone: <IconeLinha cor={l.cor} texto={l.corTexto}><Trevo loteria={b.loteria} tamanho={26} fundo={l.cor} /></IconeLinha>,
    para: b.gere ? `/boloes/${b.id}` : b.meuToken ? `/p/${b.meuToken}` : `/b/${b.token}`, state: { app: true },
    tipo: 'Bolão', organizador: b.organizador, turma: b.turma, passo: proximoPasso(b),
    progresso: b.status === 'cancelado' ? null : [b.pagos, b.pessoas], cota: b.valorCota, ativo: emAndamento(b), cancelado: b.status === 'cancelado',
  };
}

/** Lista de eventos. `boloes` troca a coluna de tipo pela cota; `geral` mistura os dois. */
export function TabelaMarcados({ rotulo, itens, comTurma, boloes, geral }: { rotulo: string; itens: Marcado[]; comTurma?: boolean; boloes?: boolean; geral?: boolean }) {
  const colunas: Coluna<Marcado>[] = [
    { titulo: boloes ? 'Bolão' : 'Evento', classe: 'lg:w-[28%]', celula: (m) => <NomeLinha icone={m.icone} para={m.para} state={m.state} titulo={m.titulo} abaixo={m.abaixo} /> },
    { titulo: boloes ? 'Sorteio' : 'Data', classe: 'lg:whitespace-nowrap', celula: (m) => <><span className="block font-semibold text-tinta">{diaCurto(m.em)}, {hora(m.em)}</span>{m.ativo && !m.cancelado && <span className="text-lapis">{falta(m.em)}</span>}</> },
    ...(boloes ? [{ titulo: 'Cota', celula: (m: Marcado) => m.cota !== null && reais(m.cota) }] : [{ titulo: 'Tipo', celula: (m: Marcado) => m.tipo }]),
    { titulo: 'Organizador', celula: (m) => m.organizador },
    ...(comTurma ? [{ titulo: 'Turma', celula: (m: Marcado) => m.turma }] : []),
    { titulo: boloes ? 'Pagaram' : geral ? 'Participação' : 'Confirmados', classe: 'lg:whitespace-nowrap', celula: (m) => m.progresso && <Progresso feito={m.progresso[0]} total={m.progresso[1]} /> },
    { titulo: 'Situação', classe: 'max-lg:col-span-2 lg:w-[20%]', celula: (m) => <Passo {...m.passo} /> },
  ];
  return <Tabela rotulo={rotulo} colunas={colunas} itens={itens} chave={(m) => m.id} apagado={(m) => m.cancelado} />;
}

export interface CampanhaResumo { id: string; nome: string; jogo: Jogo; sistema: string; status: 'ativa' | 'encerrada'; mestre: string | null; meuToken: string | null; gere: boolean; jogadores: number; turma?: string }
function IconeJogo({ jogo }: { jogo: Jogo }) {
  const Icone = ICONES_JOGOS[jogo];
  return <IconeLinha cor={EVENTOS.jogo.cor}><Icone size={20} aria-hidden /></IconeLinha>;
}
export function TabelaCampanhas({ itens, comTurma }: { itens: CampanhaResumo[]; comTurma?: boolean }) {
  return (
    <Tabela rotulo="Jogos" itens={itens} chave={(k) => k.id} apagado={(k) => k.status === 'encerrada'} colunas={[
      { titulo: 'Nome', classe: 'lg:w-[34%]', celula: (k) => <NomeLinha icone={<IconeJogo jogo={k.jogo} />} para={k.gere ? `/campanhas/${k.id}` : k.meuToken && `/m/${k.meuToken}`} state={{ app: true, ...(k.gere ? { gerir: `/campanhas/${k.id}` } : {}) }} titulo={k.nome} /> },
      { titulo: 'Jogo', celula: (k) => (k.sistema ? `${JOGOS[k.jogo].nome}, ${k.sistema}` : JOGOS[k.jogo].nome) },
      { titulo: 'Organizador', celula: (k) => k.mestre },
      ...(comTurma ? [{ titulo: 'Turma', celula: (k: CampanhaResumo) => k.turma }] : []),
      { titulo: 'Participantes', celula: (k) => plural(k.jogadores, 'pessoa', 'pessoas') },
      { titulo: 'Situação', celula: (k) => (k.status === 'encerrada' ? 'Encerrado' : k.gere || k.meuToken ? 'Ativo' : 'Você não participa') },
    ]} />
  );
}

/** Números do topo de um módulo ou da turma. */
export function quadroDe(itens: Marcado[]) {
  const proximo = itens.filter((m) => m.ativo && !m.cancelado && +new Date(m.em) > Date.now()).sort((a, b) => +new Date(a.em) - +new Date(b.em))[0];
  const urgentes = itens.filter((m) => m.ativo && m.passo.urgente).length;
  return {
    proximo: { nome: 'Próximo', valor: proximo?.titulo ?? 'Nada marcado', detalhe: proximo && `${diaCurto(proximo.em)}, ${falta(proximo.em)}` },
    urgentes: { nome: 'Precisa de você', valor: urgentes ? plural(urgentes, 'pendência', 'pendências') : 'Tudo em dia', alerta: urgentes > 0 },
  };
}
export const porData = (a: Marcado, b: Marcado) => +new Date(a.em) - +new Date(b.em);
