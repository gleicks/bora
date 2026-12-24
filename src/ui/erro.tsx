import { Component, createContext, useCallback, useContext, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { Copy, House, RefreshCw } from 'lucide-react';
import { ErroApi } from '../api.ts';
import { diaHora } from '../formato.ts';
import { Dialogo, useCopiar } from './base.tsx';
import { Simbolo } from './marca.tsx';

/** Falha do sistema, e não um aviso para quem está usando. Só ela mostra o registro técnico. */
export const falhaDoSistema = (e: unknown) => (e instanceof ErroApi ? e.falha : e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || e instanceof SyntaxError);
const MENSAGEM = 'Algo falhou nesta tela. Os dados salvos não foram afetados.';

/** Os links pessoais são segredos, e o registro é feito para ser enviado a outra pessoa. */
const semSegredos = (t: string) => t.replace(/[A-Za-z0-9_-]{24,}/g, (s) => (/\d/.test(s) && /[A-Za-z]/.test(s) && !/^[0-9a-f-]{36}$/.test(s) ? '(link pessoal)' : s));

function descrever(e: Error, componentes?: string): string {
  const linhas: [string, string | undefined][] = e instanceof ErroApi
    ? [['Código', e.codigo], ['Quando', diaHora(e.em)], ['Tela', location.pathname], ['Pedido', e.pedido], ['Resposta', e.status ? String(e.status) : undefined],
      ['Rota', e.tecnico?.rota], ['Erro', e.tecnico?.mensagem ?? e.message], ['Versão', __VERSAO__], ['Pilha', e.tecnico?.pilha && `\n${e.tecnico.pilha}`]]
    : [['Quando', diaHora(new Date())], ['Tela', location.pathname], ['Erro', `${e.name}: ${e.message}`], ['Versão', __VERSAO__], ['Navegador', navigator.userAgent],
      ['Pilha', e.stack && `\n${e.stack.split('\n').slice(0, 8).join('\n')}`], ['Componentes', componentes && `\n${componentes.trim().split('\n').slice(0, 6).join('\n')}`]];
  return semSegredos(linhas.filter(([, v]) => v).map(([n, v]) => `${n}: ${v}`).join('\n'));
}

/** O registro do erro, na tela, pronto para copiar. */
export function RegistroErro({ erro, componentes }: { erro: Error; componentes?: string | undefined }) {
  const copiar = useCopiar();
  const [texto] = useState(() => descrever(erro, componentes));
  return (
    <section aria-label="Registro do erro" className="text-left">
      {erro instanceof ErroApi && erro.codigo && !erro.tecnico && <p className="mb-3">Se continuar, envie o código <strong>{erro.codigo}</strong> ao dono do servidor. Com ele, dá para achar a causa.</p>}
      <pre tabIndex={0} className="max-h-72 overflow-auto rounded-xl bg-tinta p-4 font-mono text-sm leading-relaxed whitespace-pre-wrap text-white [overflow-wrap:anywhere]">{texto}</pre>
      <button type="button" className="botao botao-pequeno mt-3" onClick={() => void copiar(texto, 'Registro copiado.')}><Copy size={16} aria-hidden /> Copiar registro</button>
    </section>
  );
}

/** Página não encontrada. O símbolo do BORA faz o papel do zero. */
export function NaoEncontrada({ mensagem = 'Confira se o link foi copiado inteiro. A página também pode ter saído do ar.' }: { mensagem?: string }) {
  useEffect(() => {
    const antes = document.title;
    document.title = 'Página não encontrada, BORA';
    return () => { document.title = antes; };
  }, []);
  return (
    <main className="mx-auto max-w-xl px-4 py-16 text-center">
      <p aria-hidden className="mb-8 flex items-center justify-center gap-3 font-marca text-[clamp(6rem,30vw,10rem)] leading-none text-caneta"><span>4</span><Simbolo tamanho="0.72em" /><span>4</span></p>
      <h1 className="text-3xl">Página não encontrada</h1>
      <p className="mt-3 text-lg text-lapis">{mensagem}</p>
      <a href={import.meta.env.BASE_URL} className="botao botao-principal mt-6"><House size={18} aria-hidden /> Ir para o início</a>
    </main>
  );
}

/** Um link pessoal ou geral que não abre mais mostra a mesma página em todos os módulos. */
export const linkInvalido = (erro: ErroApi | null) => (erro?.status === 404 || erro?.status === 400 ? new ErroApi('Este link não vale mais ou foi copiado pela metade. Peça outro ao organizador.', 404) : erro);

/** O que aparece no lugar da tela quando ela não abre. */
export function TelaErro({ erro, tentar, componentes }: { erro: Error; tentar?: (() => void) | undefined; componentes?: string | undefined }) {
  if (erro instanceof ErroApi && erro.status === 404) return <NaoEncontrada mensagem={erro.message} />;
  const falha = falhaDoSistema(erro);
  return (
    <div role="alert" className="mx-auto max-w-xl px-4 py-16 text-center">
      {falha && <h1 className="mb-3 text-3xl">Algo deu errado</h1>}
      <p className="text-lg font-semibold">{erro instanceof ErroApi || !falha ? erro.message : MENSAGEM}</p>
      {tentar && <button type="button" className="botao botao-principal mt-5" onClick={tentar}><RefreshCw size={18} aria-hidden /> Tentar de novo</button>}
      {falha && <div className="mt-8"><RegistroErro erro={erro} componentes={componentes} /></div>}
    </div>
  );
}

/** Segura uma tela que quebrou, para o resto do sistema continuar. Trocar de página recomeça. */
export class Protecao extends Component<{ children: ReactNode; local: string }, { erro: Error | null; componentes?: string }> {
  override state: { erro: Error | null; componentes?: string } = { erro: null };
  static getDerivedStateFromError(e: unknown) { return { erro: e instanceof Error ? e : new TypeError(String(e)) }; }
  override componentDidCatch(_e: Error, info: ErrorInfo) { this.setState({ componentes: info.componentStack ?? '' }); }
  override componentDidUpdate(antes: { local: string }) { if (this.state.erro && antes.local !== this.props.local) this.setState({ erro: null, componentes: '' }); }
  override render() {
    const { erro, componentes } = this.state;
    // A chave refaz o registro quando os componentes chegam, logo depois do erro.
    return erro ? <TelaErro key={componentes ? 'completo' : 'inicio'} erro={erro} componentes={componentes} tentar={() => location.reload()} /> : this.props.children;
  }
}

const ContextoErro = createContext<(e: Error) => void>(() => {});
/** Mostra em uma janela o registro de uma ação que falhou. */
export const useMostrarErro = () => useContext(ContextoErro);
export function ProvedorErro({ children }: { children: ReactNode }) {
  const [erro, setErro] = useState<Error | null>(null);
  const mostrar = useCallback((e: Error) => setErro(e), []);
  useEffect(() => {
    // Erros que escaparam de qualquer tratamento. Os de extensões do navegador não são do BORA.
    const solto = (ev: PromiseRejectionEvent) => { if (falhaDoSistema(ev.reason)) setErro(ev.reason); };
    const direto = (ev: ErrorEvent) => { if (ev.error instanceof Error && ev.filename.startsWith(location.origin)) setErro(ev.error); };
    window.addEventListener('unhandledrejection', solto);
    window.addEventListener('error', direto);
    return () => { window.removeEventListener('unhandledrejection', solto); window.removeEventListener('error', direto); };
  }, []);
  return (
    <ContextoErro value={mostrar}>
      {children}
      {erro && (
        <Dialogo titulo="Algo deu errado" aoFechar={() => setErro(null)} largo>
          <p className="mb-4">{erro instanceof ErroApi ? erro.message : MENSAGEM}</p>
          <RegistroErro erro={erro} />
        </Dialogo>
      )}
    </ContextoErro>
  );
}
