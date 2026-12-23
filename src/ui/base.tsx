import { X } from 'lucide-react';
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
      <div aria-live="polite" ref={caixa} popover="manual" className={`fixed inset-x-4 top-auto bottom-4 mx-auto w-fit max-w-lg rounded-lg px-4 py-3 font-semibold text-white ${aviso ? '' : 'hidden'} ${aviso?.erro ? 'bg-falta' : 'bg-tinta'}`}>
        {aviso?.texto}
      </div>
    </ContextoAviso>
  );
}

/** Executa uma ação mostrando progresso, sucesso e erro. */
export function useAcao() {
  const avisar = useAviso();
  const [ocupado, setOcupado] = useState(false);
  const executar = useCallback(async (fn: () => Promise<unknown>, sucesso?: string): Promise<boolean> => {
    setOcupado(true);
    try {
      await fn();
      if (sucesso) avisar(sucesso);
      return true;
    } catch (e) {
      avisar((e as Error).message, true);
      return false;
    } finally {
      setOcupado(false);
    }
  }, [avisar]);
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
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={aoFechar} className={`max-h-[92dvh] w-[min(calc(100vw-1.5rem),var(--l))] overflow-y-auto rounded-xl bg-papel p-5 text-tinta sm:p-6 ${largo ? '[--l:46rem]' : '[--l:32rem]'}`}>
      <div className="mb-4 flex items-start justify-between gap-4">
        <h2 id={id} className="pt-1.5 text-xl">{titulo}</h2>
        <button type="button" className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-balcao" aria-label="Fechar janela" onClick={() => ref.current?.close()}><X size={22} /></button>
      </div>
      {children}
    </dialog>
  );
}

export function Campo({ rotulo, dica, children }: { rotulo: string; dica?: ReactNode; children: ReactNode }) {
  return (
    <label className="block cursor-default">
      <span className="mb-1 block font-semibold">{rotulo}</span>
      {children}
      {dica && <span className="mt-1 block text-[0.9375rem] text-lapis">{dica}</span>}
    </label>
  );
}

export function Abas<T extends string>({ abas, atual, trocar, rotulo }: { abas: { id: T; nome: string; conta?: number }[]; atual: T; trocar: (id: T) => void; rotulo: string }) {
  return (
    <div role="group" aria-label={rotulo} className="flex gap-1 overflow-x-auto border-b-[1.5px] border-linha">
      {abas.map((a) => (
        <button key={a.id} type="button" aria-pressed={a.id === atual} onClick={() => trocar(a.id)}
          className={`-mb-[1.5px] min-h-12 shrink-0 border-b-4 px-2.5 sm:px-3 font-semibold ${a.id === atual ? 'border-caneta text-tinta' : 'border-transparent text-lapis hover:text-tinta'}`}>
          {a.nome}{a.conta !== undefined && <span className="ml-1.5 font-normal">{a.conta}</span>}
        </button>
      ))}
    </div>
  );
}

const SITUACOES = {
  pago: ['Pago', 'text-pago'],
  em_analise: ['Em conferência', 'text-analise'],
  pendente: ['Falta pagar', 'text-falta'],
  fora: ['Ficou fora', 'text-lapis'],
} as const;
export function Situacao({ pagamento, encerrado }: { pagamento: 'pago' | 'em_analise' | 'pendente'; encerrado: boolean }) {
  const [nome, cor] = SITUACOES[encerrado && pagamento !== 'pago' ? 'fora' : pagamento];
  return (
    <span className={`inline-flex items-center gap-2 font-semibold whitespace-nowrap ${cor}`}>
      <span aria-hidden className={`size-3 shrink-0 rounded-[3px] border-2 border-current ${pagamento === 'pago' ? 'bg-current' : pagamento === 'em_analise' && !encerrado ? 'bg-linear-to-t from-current from-50% to-transparent to-50%' : ''}`} />
      {nome}
    </span>
  );
}

export const NOME_STATUS = { aberto: 'Aberto', fechado: 'Fechado, aguardando sorteio', apurado: 'Resultado conferido', cancelado: 'Cancelado' } as const;

export function Papel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl bg-papel p-4 sm:p-6 ${className}`}>{children}</section>;
}

export function Carregando({ erro, tentar }: { erro?: Error | null; tentar?: () => void }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-16 text-center" role="status">
      {erro ? (
        <>
          <p className="text-lg font-semibold">{erro.message}</p>
          {tentar && <button type="button" className="botao mt-4" onClick={tentar}>Tentar de novo</button>}
        </>
      ) : <p className="text-lapis">Carregando</p>}
    </div>
  );
}
