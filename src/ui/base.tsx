import { Check, Clock, Minus, RefreshCw, X } from 'lucide-react';
import { api } from '../api.ts';
import { TIPOS_PIX } from '../../shared/pix.ts';
import { falhaDoSistema, TelaErro, useMostrarErro } from './erro.tsx';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';

// Avisos

type Aviso = { texto: string; erro: boolean } | null;
const ContextoAviso = createContext<(texto: string, erro?: boolean) => void>(() => {});
export const useAviso = () => useContext(ContextoAviso);

export function ProvedorAviso({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<Aviso>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const mostrar = useCallback((texto: string, erro = false) => setAviso({ texto, erro }), []);
  useEffect(() => {
    if (!aviso) return;
    // Popover fica na camada superior, visível mesmo com um diálogo aberto.
    caixa.current?.hidePopover?.();
    caixa.current?.showPopover?.();
    const t = setTimeout(() => setAviso(null), aviso.erro ? 8000 : 4000);
    return () => clearTimeout(t);
  }, [aviso]);
  return (
    <ContextoAviso value={mostrar}>
      {children}
      <div aria-live="polite" ref={caixa} popover="manual" className={`fixed inset-x-4 top-auto bottom-[calc(5rem+env(safe-area-inset-bottom))] mx-auto w-fit max-w-lg rounded-xl px-5 py-3.5 font-semibold text-white shadow-[0_8px_24px_rgb(9_27_54/0.25)] sm:bottom-6 ${aviso ? '' : 'hidden'} ${aviso?.erro ? 'bg-falta' : 'bg-tinta'}`}>
        {aviso?.texto}
      </div>
    </ContextoAviso>
  );
}

// Confirmação

interface Pergunta { titulo: string; texto: string; acao: string }
const ContextoConfirmar = createContext<(p: Pergunta) => Promise<boolean>>(async () => false);
/** Pergunta antes de uma ação que não tem volta. */
export const useConfirmar = () => useContext(ContextoConfirmar);

export function ProvedorConfirmar({ children }: { children: ReactNode }) {
  const [aberta, setAberta] = useState<(Pergunta & { responder: (sim: boolean) => void }) | null>(null);
  const perguntar = useCallback((p: Pergunta) => new Promise<boolean>((responder) => setAberta({ ...p, responder })), []);
  const responder = (sim: boolean) => { aberta?.responder(sim); setAberta(null); };
  return (
    <ContextoConfirmar value={perguntar}>
      {children}
      {aberta && (
        <Dialogo titulo={aberta.titulo} aoFechar={() => responder(false)}>
          <p>{aberta.texto}</p>
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button type="button" className="botao" data-foco onClick={() => responder(false)}>Voltar</button>
            <button type="button" className="botao botao-perigo" onClick={() => responder(true)}>{aberta.acao}</button>
          </div>
        </Dialogo>
      )}
    </ContextoConfirmar>
  );
}

/** Executa uma ação mostrando progresso, sucesso e erro. */
export function useAcao() {
  const avisar = useAviso();
  const mostrarErro = useMostrarErro();
  const [ocupado, setOcupado] = useState(false);
  const executar = useCallback(async (fn: () => Promise<unknown>, sucesso?: string): Promise<boolean> => {
    setOcupado(true);
    try {
      await fn();
      if (sucesso) avisar(sucesso);
      return true;
    } catch (e) {
      if (falhaDoSistema(e)) mostrarErro(e as Error);
      else avisar((e as Error).message, true);
      return false;
    } finally {
      setOcupado(false);
    }
  }, [avisar, mostrarErro]);
  return { ocupado, executar };
}

export function useCopiar() {
  const avisar = useAviso();
  return async (texto: string, sucesso: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      avisar(sucesso);
    } catch {
      window.prompt('Copie o texto abaixo:', texto);
    }
  };
}

// Estrutura

export function Dialogo({ titulo, aoFechar, children, largo }: { titulo: string; aoFechar: () => void; children: ReactNode; largo?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    ref.current?.showModal();
    // showModal foca o primeiro botão, que é o de fechar. O campo marcado é mais útil.
    ref.current?.querySelector<HTMLElement>('[data-foco]')?.focus();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={aoFechar} className={`max-h-[92dvh] w-[min(calc(100vw-1.5rem),var(--l))] overflow-y-auto overscroll-contain rounded-2xl bg-papel px-5 pb-5 text-tinta max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-6 ${largo ? '[--l:46rem]' : '[--l:32rem]'}`}>
      <div className="sticky top-0 z-10 -mx-5 mb-1 flex items-start justify-between gap-4 bg-papel px-5 pt-5 pb-3 sm:-mx-6 sm:px-6 sm:pt-6">
        <h2 id={id} className="pt-1.5 text-xl">{titulo}</h2>
        <button type="button" className="botao-icone -mt-1 -mr-2" aria-label="Fechar janela" onClick={() => ref.current?.close()}><X size={22} /></button>
      </div>
      {children}
    </dialog>
  );
}

export function Campo({ rotulo, dica, children }: { rotulo: string; dica?: ReactNode; children: ReactNode }) {
  return (
    <label className="block cursor-default">
      <span className="mb-1.5 block font-semibold">{rotulo}</span>
      {children}
      {dica && <span className="mt-1 block text-[0.9375rem] text-lapis">{dica}</span>}
    </label>
  );
}

export interface DadosPix { pixTipo: string; pixChave: string; pixTitular: string; pixCidade: string }
export function CamposPix({ pix }: { pix?: DadosPix | null }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-[11rem_1fr]">
        <Campo rotulo="Tipo de chave">
          <select className="campo" name="pixTipo" defaultValue={pix?.pixTipo ?? ''}><option value="">Sem Pix</option>{TIPOS_PIX.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}</select>
        </Campo>
        <Campo rotulo="Chave"><input className="campo" name="pixChave" defaultValue={pix?.pixChave} maxLength={100} /></Campo>
      </div>
      <Campo rotulo="Titular da conta" dica="Como aparece no banco, para os amigos conferirem antes de pagar."><input className="campo" name="pixTitular" defaultValue={pix?.pixTitular} maxLength={80} /></Campo>
      <Campo rotulo="Cidade do titular"><input className="campo" name="pixCidade" defaultValue={pix?.pixCidade} maxLength={60} /></Campo>
    </>
  );
}

/** Um link para enviar, com a mensagem pronta para o WhatsApp. */
export function LinkPronto({ titulo, texto, link, mensagem, aoFechar, children }: { titulo: string; texto: string; link: string; mensagem: string; aoFechar: () => void; children?: ReactNode }) {
  const copiar = useCopiar();
  return (
    <Dialogo titulo={titulo} aoFechar={aoFechar}>
      <p className="mb-4">{texto}</p>
      {children}
      <Campo rotulo="Link"><input className="campo" readOnly value={link} onFocus={(e) => e.target.select()} /></Campo>
      <div className="mt-5 flex flex-wrap gap-2">
        <a className="botao botao-principal" href={`https://wa.me/?text=${encodeURIComponent(`${mensagem}\n${link}`)}`} target="_blank" rel="noreferrer">Enviar pelo WhatsApp</a>
        <button type="button" className="botao" onClick={() => void copiar(link, 'Link copiado.')}>Copiar link</button>
      </div>
    </Dialogo>
  );
}

/** Troca um link secreto que caiu em mãos erradas. */
export function TrocarLink({ url, de, pronto, icone, texto = 'Trocar link pessoal', className = 'botao' }: { url: string; de: string; pronto: (r: any) => void; icone?: boolean; texto?: string; className?: string }) {
  const confirmar = useConfirmar();
  const { ocupado, executar } = useAcao();
  const trocar = async () => {
    if (await confirmar({ titulo: `Trocar o link ${de}?`, texto: 'Use quando o link foi parar com quem não devia. O atual deixa de abrir na hora, e você precisa enviar o novo.', acao: 'Trocar link' })) {
      void executar(async () => pronto(await api('POST', url)), 'Link trocado. Copie e envie o novo.');
    }
  };
  if (icone) return <button type="button" className="botao-icone" aria-label={`Trocar o link ${de}`} title="Trocar link" disabled={ocupado} onClick={() => void trocar()}><RefreshCw size={18} /></button>;
  return <button type="button" className={className} disabled={ocupado} onClick={() => void trocar()}><RefreshCw size={18} aria-hidden /> {texto}</button>;
}

export function Abas<T extends string>({ abas, atual, trocar, rotulo }: { abas: { id: T; nome: string; conta?: number }[]; atual: T; trocar: (id: T) => void; rotulo: string }) {
  // No celular nem todas cabem, então a escolhida vem para o meio.
  const fila = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = fila.current, a = f?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (f && a) f.scrollTo({ left: a.offsetLeft - (f.clientWidth - a.offsetWidth) / 2 });
  }, [atual]);
  return (
    <div ref={fila} role="group" aria-label={rotulo} className="fila relative overflow-y-hidden border-b border-linha">
      {abas.map((a) => (
        <button key={a.id} type="button" aria-pressed={a.id === atual} onClick={() => trocar(a.id)}
          className={`relative min-h-12 shrink-0 px-3 font-semibold after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:rounded-t-full sm:px-4 sm:after:inset-x-4 ${a.id === atual ? 'text-caneta after:bg-caneta' : 'text-lapis hover:text-tinta'}`}>
          {a.nome}{a.conta !== undefined && <span className={`ml-2 rounded-full px-2 py-0.5 text-sm ${a.id === atual ? 'bg-caneta-clara' : 'bg-[#e3e9f1]'}`}>{a.conta}</span>}
        </button>
      ))}
    </div>
  );
}

const SITUACOES = {
  pago: ['Pago', 'bg-pago-claro text-pago', Check],
  em_analise: ['Em conferência', 'bg-analise-claro text-analise', Clock],
  pendente: ['Falta pagar', 'bg-falta-claro text-falta', Minus],
  fora: ['Ficou fora', 'bg-balcao text-lapis', Minus],
  // Pedidos de cotas a mais.
  aberto: ['Espera resposta', 'bg-analise-claro text-analise', Clock],
  aprovado: ['Aprovado', 'bg-pago-claro text-pago', Check],
  recusado: ['Não aprovado', 'bg-falta-claro text-falta', Minus],
  ajustado: ['Alterado depois', 'bg-balcao text-lapis', Check],
} as const;
export function Situacao({ pagamento, encerrado }: { pagamento: Exclude<keyof typeof SITUACOES, 'fora'>; encerrado?: boolean }) {
  const [nome, cor, Icone] = SITUACOES[encerrado && pagamento !== 'pago' ? 'fora' : pagamento];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full py-1 pr-3 pl-2 text-[0.9375rem] font-semibold whitespace-nowrap ${cor}`}>
      <Icone size={16} strokeWidth={2.75} aria-hidden />
      {nome}
    </span>
  );
}

export const NOME_STATUS = { aberto: 'Aberto', fechado: 'Fechado, aguardando sorteio', apurado: 'Resultado conferido', cancelado: 'Cancelado' } as const;

export function Papel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-linha bg-papel p-4 sm:p-6 ${className}`}>{children}</section>;
}

export function Carregando({ erro, tentar }: { erro?: Error | null; tentar?: () => void }) {
  if (erro) return <TelaErro erro={erro} tentar={tentar} />;
  return (
    <div className="mx-auto max-w-xl px-4 py-16" role="status">
      <span className="sr-only">Carregando</span><div aria-hidden className="space-y-3"><div className="esqueleto h-24" /><div className="esqueleto h-16" /><div className="esqueleto h-16" /></div>
    </div>
  );
}
