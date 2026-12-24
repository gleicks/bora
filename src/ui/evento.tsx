import { Basketball, Cake, CalendarPlus, Check, Club, Dices, Flame, Gamepad2, Gift, Goal, HelpCircle, Joystick, MapPin, Minus, PiggyBank, Puzzle, Ticket, Trophy, UtensilsCrossed, Volleyball, X, type LucideIcon } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { CorpoPresenca } from '../../server/presenca.ts';
import type { EventoGeral, EventoGestao, Resposta, ResumoEvento } from '../../server/eventos.ts';
import { arquivoAgenda, linkAgendaDoCelular, linkGoogleAgenda, type Compromisso } from '../../shared/agenda.ts';
import { FONTE_CHURRASCO } from '../../shared/churrasco.ts';
import { JOGOS, maiuscula, mestreJoga, termos, type Jogo } from '../../shared/jogos.ts';
import { EVENTOS, type Modulo, type TipoEvento } from '../../shared/modulos.ts';
import { api } from '../api.ts';
import { arquivo, NO_APP } from '../links.ts';
import { diaHora, diaLongo, falta, hora, plural, reais } from '../formato.ts';
import { Campo, CamposPix, Dialogo, Papel, Situacao, useAcao, type DadosPix } from './base.tsx';

export const ICONES: Record<TipoEvento, LucideIcon> = { churrasco: Flame, almoco: UtensilsCrossed, amigo: Gift, festa: Cake, vaquinha: PiggyBank, jogo: Gamepad2 };
export const ICONES_MODULOS: Record<Modulo, LucideIcon> = { churrasco: Flame, almoco: UtensilsCrossed, amigo: Gift, aniversario: Cake, boloes: Ticket, games: Gamepad2 };
export const ICONES_JOGOS: Record<Jogo, LucideIcon> = { rpg: Dices, tabuleiro: Puzzle, cartas: Club, futebol: Goal, futsal: Trophy, volei: Volleyball, basquete: Basketball, videogame: Joystick, outro: Gamepad2 };
/** Mestre ou organizador, e o personagem ou a posição de quem joga. */
export const papelNoJogo = (j: Jogo, p: { mestre: boolean; personagem: string }) => [p.mestre && maiuscula(termos(j).mestre), p.personagem].filter(Boolean).join('. ');
export const rotaModulo = (m: Modulo) => (m === 'boloes' ? '/boloes' : `/modulos/${m}`);
export const COM_ITENS: TipoEvento[] = ['churrasco', 'almoco', 'festa'];
const NOME_SITUACAO = { encerrado: 'Encerrado', cancelado: 'Cancelado' } as const;

// Faixa

export function Faixa({ tipo, jogo, chapeu, titulo, children, topo, acoes }: { tipo: TipoEvento; jogo?: Jogo | undefined; chapeu: string; titulo: string; children: ReactNode; topo: ReactNode; acoes?: ReactNode }) {
  const Icone = jogo ? ICONES_JOGOS[jogo] : ICONES[tipo];
  return (
    <header className="relative overflow-hidden text-white" style={{ background: EVENTOS[tipo].cor }}>
      <Icone size={380} strokeWidth={1.25} aria-hidden className="pointer-events-none absolute -top-10 -right-16 opacity-10 max-sm:hidden" />
      <div className="relative mx-auto max-w-6xl px-4 pt-2 pb-6 sm:pt-3 sm:pb-8">
        <div className="mb-3 flex sm:mb-5 min-h-11 items-center justify-between gap-3">{topo}</div>
        <p className="flex items-center gap-2.5 text-lg font-semibold"><Icone size={26} aria-hidden />{chapeu}</p>
        <h1 className="mt-2 max-w-3xl text-3xl [overflow-wrap:anywhere] sm:text-[2.5rem]">{titulo}</h1>
        {children}
        {acoes && <div className="mt-5 flex sm:mt-6 flex-wrap gap-2">{acoes}</div>}
      </div>
    </header>
  );
}

/** Onde é, com o mapa quando houver. Usa a cor do texto em volta. */
export function Local({ local, mapa }: { local: string; mapa: string }) {
  if (!local && !mapa) return null;
  return (
    <span className="inline-flex items-start gap-1.5 [overflow-wrap:anywhere]"><MapPin size={18} aria-hidden className="mt-1 shrink-0" />
      <span>{local}{local && mapa && ', '}{mapa && <a href={mapa} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-3">ver no mapa</a>}</span></span>
  );
}

type Qualquer = EventoGeral | EventoGestao;
export function FaixaEvento({ e, topo, acoes }: { e: Qualquer; topo: ReactNode; acoes?: ReactNode }) {
  const info = EVENTOS[e.modulo];
  const de = e.homenageado && ` de ${e.homenageado.split(' ')[0]}`;
  const chapeu = e.campanha ? `${maiuscula(termos(e.campanha.jogo).encontro)} de ${e.campanha.nome}. ${e.campanha.sistema || JOGOS[e.campanha.jogo].nome}` : `${info.nome}${de ?? ''}`;
  return (
    <Faixa tipo={e.modulo} jogo={e.campanha?.jogo} chapeu={chapeu} titulo={e.titulo} topo={topo} acoes={acoes}>
      <p className="mt-3 text-lg"><span className="inline-block first-letter:uppercase">{diaLongo(e.em)}, às {hora(e.em)}</span><br /><strong className="font-semibold">{e.status === 'marcado' ? falta(e.em).replace(/^./, (l) => l.toUpperCase()) : NOME_SITUACAO[e.status]}</strong></p>
      {(e.local || e.mapa) && <p className="mt-2 text-lg"><Local local={e.local} mapa={e.mapa} /></p>}
    </Faixa>
  );
}

/** Guarda a data no calendário de quem abre a página. */
export function PorNaAgenda({ classe, ...c }: Compromisso & { classe: string }) {
  function baixar() {
    const url = URL.createObjectURL(new Blob([arquivoAgenda(c)], { type: 'text/calendar;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: 'evento.ics' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return (
    <>
      <a className={classe} href={linkGoogleAgenda(c)} target="_blank" rel="noreferrer"><CalendarPlus size={18} aria-hidden /> Google Agenda</a>
      {NO_APP
        ? <a className={classe} href={linkAgendaDoCelular(c)}><CalendarPlus size={18} aria-hidden /> Agenda do celular</a>
        : <button type="button" className={classe} onClick={baixar}><CalendarPlus size={18} aria-hidden /> Outro calendário</button>}
    </>
  );
}

// Presença

const RESPOSTAS = {
  vou: ['Vai', 'bg-pago-claro text-pago', Check], talvez: ['Talvez', 'bg-analise-claro text-analise', HelpCircle],
  nao: ['Não vai', 'bg-falta-claro text-falta', X], sem: ['Sem resposta', 'bg-balcao text-lapis', Minus],
} as const;
export function Presenca({ resposta }: { resposta: Resposta | null }) {
  const [nome, cor, Icone] = RESPOSTAS[resposta ?? 'sem'];
  return <span className={`inline-flex items-center gap-1.5 rounded-full py-1 pr-3 pl-2 text-[0.9375rem] font-semibold whitespace-nowrap ${cor}`}><Icone size={16} strokeWidth={2.75} aria-hidden />{nome}</span>;
}
/** "e mais 1 adulto e 2 crianças" */
export const acompanhantes = (c: { adultos: number; criancas: number }) =>
  [c.adultos && plural(c.adultos, 'adulto', 'adultos'), c.criancas && plural(c.criancas, 'criança', 'crianças')].filter(Boolean).join(' e ');

export function Opcoes<T extends string>({ rotulo, opcoes, valor, trocar, disabled }: { rotulo: string; opcoes: { id: T; nome: string }[]; valor: T | null; trocar: (v: T) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label={rotulo} className="grid grid-cols-3 gap-2">
      {opcoes.map((o) => <button key={o.id} type="button" aria-pressed={valor === o.id} disabled={disabled} onClick={() => trocar(o.id)} className={`botao max-sm:px-2 ${valor === o.id ? 'botao-principal' : ''}`}>{o.nome}</button>)}
    </div>
  );
}
export const OPCOES_PRESENCA: { id: Resposta; nome: string }[] = [{ id: 'vou', nome: 'Vou' }, { id: 'talvez', nome: 'Talvez' }, { id: 'nao', nome: 'Não vou' }];
const DELA: typeof OPCOES_PRESENCA = [{ id: 'vou', nome: 'Vai' }, { id: 'talvez', nome: 'Talvez' }, { id: 'nao', nome: 'Não vai' }];

/** Responde na hora do toque. Os acompanhantes aparecem depois, só para quem vai. */
export function ResponderPresenca({ modulo, atual, enviar, propria }: {
  modulo: TipoEvento; propria: boolean; atual: { resposta: Resposta | null; adultos: number; criancas: number; semCarne?: number; semAlcool?: number }; enviar: (c: CorpoPresenca) => Promise<unknown>;
}) {
  const { ocupado, executar } = useAcao();
  const leva = COM_ITENS.includes(modulo) && atual.resposta !== null && atual.resposta !== 'nao';
  function salvar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const n = (c: string) => Number(f.get(c) || 0);
    void executar(() => enviar({ resposta: atual.resposta!, adultos: n('adultos'), criancas: n('criancas'), ...(f.has('semCarne') ? { semCarne: n('semCarne'), semAlcool: n('semAlcool') } : {}) }), 'Acompanhantes salvos.');
  }
  const numero = (nome: string, rotulo: string, valor: number, max: number) => <Campo rotulo={rotulo}><input className="campo" type="number" name={nome} min={0} max={max} defaultValue={valor} required /></Campo>;
  return (
    <div className="space-y-4">
      <Opcoes rotulo="Presença" opcoes={propria ? OPCOES_PRESENCA : DELA} valor={atual.resposta} disabled={ocupado} trocar={(resposta) => void executar(() => enviar({ resposta }), 'Resposta salva.')} />
      {leva && (
        <form key={JSON.stringify(atual)} onSubmit={salvar} className="space-y-3">
          <p className="font-semibold">{propria ? 'Vai levar alguém?' : 'Acompanhantes'}</p>
          <div className="grid grid-cols-2 items-end gap-3">
            {numero('adultos', 'Outros adultos', atual.adultos, 20)}{numero('criancas', 'Crianças', atual.criancas, 20)}
            {propria && modulo === 'churrasco' && <>{numero('semCarne', 'Não comem carne', atual.semCarne ?? 0, 41)}{numero('semAlcool', 'Adultos que não bebem', atual.semAlcool ?? 0, 21)}</>}
          </div>
          {propria && modulo === 'churrasco' && <p className="text-[0.9375rem] text-lapis">Conte você também nos dois últimos. Os números só ajustam a lista de compras e não aparecem com o seu nome.</p>}
          <button className="botao" disabled={ocupado}>Salvar acompanhantes</button>
        </form>
      )}
    </div>
  );
}

// Blocos comuns às telas de quem gere e de quem participa

const linha = (nome: ReactNode, valor: string, forte?: boolean) => (
  <div className={`flex items-baseline justify-between gap-4 py-2 ${forte ? 'border-t border-tinta text-lg font-bold' : 'border-t border-linha first:border-0'}`}><dt>{nome}</dt><dd className="text-right whitespace-nowrap">{valor}</dd></div>
);

export function QuemVai({ e }: { e: Qualquer }) {
  const n = (r: Resposta | null) => e.convidados.filter((c) => c.resposta === r).length;
  const { adultos, criancas } = e.publico;
  const jogadores = e.convidados.filter((c) => c.resposta === 'vou' && !(c.mestre && e.campanha && !mestreJoga(e.campanha.jogo))).length;
  return (
    <Papel>
      <h2 className="text-xl">{e.campanha ? plural(jogadores, 'jogador confirmado', 'jogadores confirmados') : plural(adultos + criancas, 'pessoa confirmada', 'pessoas confirmadas')}</h2>
      {criancas > 0 && <p className="text-lapis">{plural(adultos, 'adulto', 'adultos')} e {plural(criancas, 'criança', 'crianças')}</p>}
      {e.campanha && e.campanha.minimo > 0 && <p className="text-lapis">{jogadores >= e.campanha.minimo ? `O mínimo para a ${termos(e.campanha.jogo).encontro} acontecer foi atingido.` : `São necessários pelo menos ${e.campanha.minimo}.`}</p>}
      <dl className="mt-2">{linha('Talvez', String(n('talvez')))}{linha('Não vão', String(n('nao')))}{linha('Sem resposta', String(n(null)))}</dl>
      {e.responderAte && e.status === 'marcado' && <p className="mt-2 text-lapis">Respostas até {diaHora(e.responderAte)}.</p>}
    </Papel>
  );
}

export function ListaCompras({ e }: { e: Qualquer }) {
  if (e.modulo !== 'churrasco') return null;
  return (
    <Papel>
      <h2 className="text-xl">Quanto comprar</h2>
      {e.compras.length ? <dl className="mt-1">{e.compras.map((c) => <div key={c.nome}>{linha(c.nome, c.quantidade)}</div>)}</dl> : <p className="mt-1 text-lapis">A lista aparece quando alguém confirmar presença.</p>}
      <p className="mt-3 text-[0.9375rem] text-lapis">Estimativa para quem confirmou. Base: <a className="link" href={FONTE_CHURRASCO.url} target="_blank" rel="noreferrer">{FONTE_CHURRASCO.nome}</a>, com ajustes para crianças e para quem não come carne.</p>
    </Papel>
  );
}

const REGRAS = { inteira: 'Criança paga como adulto.', meia: 'Criança paga metade.', nada: 'Criança não paga.' };
export function ResumoContas({ e }: { e: Qualquer }) {
  if (!COM_ITENS.includes(e.modulo) || !e.despesas.length) return null;
  const { total, porAdulto, sobra, fechadasEm } = e.contas;
  return (
    <Papel>
      <h2 className="mb-1 text-xl">Divisão dos gastos</h2>
      <dl>{linha('Total', reais(total))}{linha('Por adulto', reais(porAdulto), true)}</dl>
      <p className="mt-2 text-lapis">{REGRAS[e.dados.regraCrianca ?? 'meia']}{sobra > 0 && ` Sobra de ${reais(sobra)} do arredondamento, a favor de quem pagou.`}</p>
      <p className="mt-1 text-lapis">{fechadasEm ? `Contas fechadas em ${diaHora(fechadasEm)}.` : 'Valor provisório até o organizador fechar as contas.'}</p>
    </Papel>
  );
}

export function Meta({ e }: { e: Qualquer }) {
  const { meta = 0, sugerido = 0 } = e.dados;
  return (
    <Papel>
      <h2 className="text-xl">{reais(e.arrecadado)} arrecadados</h2>
      {meta > 0 && <><p className="text-lapis">Meta de {reais(meta)}</p><div aria-hidden className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#e3e9f1]"><div className="h-full rounded-full bg-pago" style={{ width: `${Math.min(100, (100 * e.arrecadado) / meta)}%` }} /></div></>}
      {sugerido > 0 && <p className="mt-2">Contribuição sugerida: <strong>{reais(sugerido)}</strong></p>}
      <p className="mt-2 text-[0.9375rem] text-lapis">Conta só o que já foi confirmado por quem recebe.</p>
    </Papel>
  );
}

export interface PagamentoNaLista { id: string; de: string; para?: string | null; valor: number; situacao: 'pago' | 'em_analise' | 'pendente'; comprovantes: { id: string; mime: string; em: string }[] }
/** Pagamentos a conferir. Serve ao organizador e a quem recebe pelo link pessoal, cada um com os seus endereços. */
export function Pagamentos({ lista, url, anexo, setDados, travado }: { lista: PagamentoNaLista[]; url: (id: string) => string; anexo: (id: string) => string; setDados: (e: any) => void; travado?: boolean }) {
  const { ocupado, executar } = useAcao();
  const [recusando, setRecusando] = useState<PagamentoNaLista | null>(null);
  const mudar = (id: string, corpo: object, sucesso: string) => executar(async () => setDados(await api('POST', url(id), corpo)), sucesso);
  return (
    <>
      <ul className="divide-y divide-linha">
        {lista.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <div className="min-w-40 flex-1">
              <p className="text-lg leading-tight font-semibold">{p.de}{p.para && <span className="font-normal"> paga a {p.para}</span>}</p>
              <p className="text-lapis">{reais(p.valor)}{p.comprovantes.map((c, i) => <span key={c.id}>, <a className="link" href={arquivo(anexo(c.id))} target="_blank" rel="noreferrer">{i ? 'comprovante anterior' : 'ver comprovante'}</a></span>)}</p>
            </div>
            <Situacao pagamento={p.situacao} encerrado={false} />
            {!travado && (
              <div className="ml-auto flex flex-wrap gap-2">
                {p.situacao === 'em_analise' && <button type="button" className="botao botao-pequeno" onClick={() => setRecusando(p)}>Pedir outro</button>}
                {p.situacao === 'pago' ? <button type="button" className="botao botao-pequeno botao-perigo" disabled={ocupado} aria-label={`Desfazer pagamento de ${p.de}`} onClick={() => void mudar(p.id, { acao: 'desfazer' }, 'Confirmação desfeita.')}>Desfazer</button>
                  : <button type="button" className={`botao botao-pequeno ${p.situacao === 'em_analise' ? 'botao-principal' : ''}`} disabled={ocupado} aria-label={`Confirmar pagamento de ${p.de}`} onClick={() => void mudar(p.id, { acao: 'confirmar' }, 'Pagamento confirmado.')}>Confirmar</button>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {recusando && (
        <Dialogo titulo={`Pedir outro comprovante a ${recusando.de}`} aoFechar={() => setRecusando(null)}>
          <form className="space-y-4" onSubmit={async (ev) => { ev.preventDefault(); if (await mudar(recusando.id, { acao: 'recusar', motivo: new FormData(ev.currentTarget).get('motivo') }, 'Pedido registrado. Avise a pessoa.')) setRecusando(null); }}>
            <Campo rotulo="O que precisa ser corrigido?" dica="A pessoa lê este texto no link dela."><input className="campo" name="motivo" maxLength={200} required data-foco /></Campo>
            <button className="botao botao-principal w-full" disabled={ocupado}>Pedir outro comprovante</button>
          </form>
        </Dialogo>
      )}
    </>
  );
}

export function DialogoPix({ titulo, texto, pix, salvar, aoFechar }: { titulo: string; texto: string; pix: DadosPix | null; salvar: (c: object) => Promise<unknown>; aoFechar: () => void }) {
  const { ocupado, executar } = useAcao();
  return (
    <Dialogo titulo={titulo} aoFechar={aoFechar}>
      <form className="space-y-4" onSubmit={async (ev) => { ev.preventDefault(); const c = Object.fromEntries(new FormData(ev.currentTarget)); if (await executar(() => salvar(c), 'Chave Pix salva.')) aoFechar(); }}>
        <p>{texto}</p>
        <CamposPix pix={pix} />
        <button className="botao botao-principal w-full" disabled={ocupado}>Salvar chave Pix</button>
      </form>
    </Dialogo>
  );
}

// Agenda

/** O que esta pessoa precisa fazer agora. `pessoal` abre a página dela em vez da tela de quem gere. */
export function passoEvento(e: ResumoEvento): { texto: string; urgente: boolean; pessoal?: boolean } {
  const passou = +new Date(e.em) < Date.now();
  if (e.status === 'cancelado') return { texto: 'Cancelado', urgente: false };
  if (e.devo) return { texto: `Pague ${reais(e.devo)}`, urgente: true, pessoal: true };
  if (e.emAnalise) return { texto: `Confira ${plural(e.emAnalise, 'comprovante', 'comprovantes')}`, urgente: true };
  if (e.status === 'encerrado') return { texto: 'Encerrado', urgente: false };
  if (e.verSorteio) return { texto: 'Veja quem você tirou', urgente: true, pessoal: true };
  if (e.modulo === 'vaquinha') return { texto: e.meta ? `${reais(e.arrecadado)} de ${reais(e.meta)}` : `${reais(e.arrecadado)} arrecadados`, urgente: false };
  const aberto = !passou && !e.contasFechadas && !(e.responderAte && +new Date(e.responderAte) < Date.now());
  if (e.meuToken && !e.minhaResposta && aberto) return { texto: 'Responda se você vai', urgente: true, pessoal: true };
  if (e.gere) {
    if (passou) return { texto: COM_ITENS.includes(e.modulo) && !e.contasFechadas ? 'Feche as contas ou encerre' : 'Encerre o evento', urgente: false };
    if (!e.convidados) return { texto: 'Compartilhe para começar', urgente: true };
    if (e.modulo === 'jogo' && e.minimo) return { texto: `${e.jogadores} de ${e.minimo} jogadores necessários`, urgente: false };
    if (e.semResposta) return { texto: `Falta resposta de ${plural(e.semResposta, 'pessoa', 'pessoas')}`, urgente: false };
    if (e.modulo === 'amigo' && !e.sorteado) return { texto: 'Pronto para sortear', urgente: true };
  }
  if (!e.minhaResposta) return { texto: e.meuToken ? 'Você não respondeu' : !e.gere && (e.campanhaId || (aberto && !e.sorteado)) ? 'Toque para participar' : 'Você não está na lista', urgente: false };
  return { texto: { vou: 'Você vai', talvez: 'Você respondeu talvez', nao: 'Você não vai' }[e.minhaResposta], urgente: false };
}
export const eventoEmAndamento = (e: ResumoEvento) => e.status === 'marcado' || (e.status === 'encerrado' && (e.devo > 0 || e.emAnalise > 0));
