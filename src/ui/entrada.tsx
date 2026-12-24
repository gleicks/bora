import { Minus, Plus, Share2, UserPlus } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { Entrada } from '../../server/entrada.ts';
import type { OfertaTurma } from '../../server/rotas-entrada.ts';
import { MAX_COTAS } from '../../shared/entrada.ts';
import { api, useDados } from '../api.ts';
import { plural, reais } from '../formato.ts';
import { RAIZ } from '../links.ts';
import { CamposConta, FormEntrar } from '../paginas/Area.tsx';
import { Campo, Dialogo, LinkPronto, Papel, useAcao } from './base.tsx';
import { FormCodigo } from './codigo.tsx';

// A página pessoal de quem entrou fica lembrada neste aparelho, pelo endereço do link geral.
const CHAVE = 'bora-entrei:';
function lembrado(geral: string): string | null {
  try { return localStorage.getItem(CHAVE + geral); } catch { return null; }
}
function lembrar(geral: string, link: string | null) {
  try {
    if (link) localStorage.setItem(CHAVE + geral, link);
    else localStorage.removeItem(CHAVE + geral);
  } catch { /* Navegador sem armazenamento: a pessoa ainda tem a página aberta e o link com o organizador. */ }
}
/** Para quando a pessoa sai do bolão: o link pessoal dela não abre mais. */
export function esquecer(link: string) {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(CHAVE) && localStorage.getItem(k) === link) localStorage.removeItem(k); } catch { /* Nada foi guardado. */ }
}

// Quem organiza

/** Mostra o link geral. Na primeira vez, já passa a aceitar quem não é da turma. */
export function Compartilhar({ caminho, titulo, mensagem, url, aceita, aberto, onde, pronto }: {
  /** Endereço da tela, como "/b/...". Vazio enquanto o jogo não tem link. */
  caminho: string | null; titulo: string; mensagem: string; url: string; aceita: boolean | null;
  /** Ainda dá para entrar. Depois disso, o link só serve para acompanhar. */
  aberto: boolean; onde: string; pronto: (r: any) => void;
}) {
  const [mostrando, setMostrando] = useState(false);
  const { ocupado, executar } = useAcao();
  const mudar = (sim: boolean, sucesso?: string) => executar(async () => pronto(await api('PUT', url, { aceita: sim })), sucesso);
  async function abrir() {
    if (aberto && aceita === null) await mudar(true);
    setMostrando(true);
  }
  return (
    <>
      <button type="button" className="botao botao-faixa-cheio" disabled={ocupado} onClick={() => void abrir()}><Share2 size={18} aria-hidden /> Compartilhar</button>
      {mostrando && caminho && (
        <LinkPronto titulo={titulo} link={RAIZ + caminho} mensagem={mensagem} aoFechar={() => setMostrando(false)}
          texto={!aberto ? 'Quem tiver o link acompanha tudo. Ninguém mais entra.' : aceita ? `O mesmo link serve para todos. Quem é de fora informa nome e WhatsApp e entra só ${onde}.` : 'Só quem é da turma e tem conta consegue entrar por aqui. Os outros acompanham.'}>
          {aberto && <label className="mb-4 flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 shrink-0 accent-caneta" checked={aceita === true} disabled={ocupado} onChange={(e) => void mudar(e.target.checked, e.target.checked ? 'Agora aceita quem não é da turma.' : 'Agora só a turma entra. Quem já entrou continua.')} /> Aceitar quem não é da turma</label>}
        </LinkPronto>
      )}
    </>
  );
}

/** De onde veio o cadastro de quem entrou sozinho, para quem organiza conferir. */
export const origem = (p: { peloLink: boolean; mesmoTelefone: string | null }) => p.peloLink && `Entrou pelo link${p.mesmoTelefone ? `, com o mesmo WhatsApp de ${p.mesmoTelefone}` : ''}`;

// Quem entra

export function Cotas({ valor, trocar, max = MAX_COTAS, disabled }: { valor: number; trocar: (n: number) => void; max?: number; disabled?: boolean }) {
  return (
    <div role="group" aria-label="Cotas" className="flex items-center gap-2">
      <button type="button" className="botao px-3" aria-label="Uma cota a menos" disabled={disabled || valor <= 1} onClick={() => trocar(valor - 1)}><Minus size={18} aria-hidden /></button>
      <output aria-live="polite" className="min-w-20 text-center font-semibold">{plural(valor, 'cota', 'cotas')}</output>
      <button type="button" className="botao px-3" aria-label="Uma cota a mais" disabled={disabled || valor >= max} onClick={() => trocar(valor + 1)}><Plus size={18} aria-hidden /></button>
    </div>
  );
}

/** Entrada de quem já tem conta, com a segunda etapa quando ela está ligada. */
function MinhaConta({ pronto }: { pronto: () => void }) {
  const [codigo, setCodigo] = useState(false);
  return codigo ? <FormCodigo pronto={pronto} voltar={() => setCodigo(false)} /> : <FormEntrar pronto={pronto} pedirCodigo={() => setCodigo(true)} />;
}

/** Caixa do link geral: entrar com um toque, para a turma, ou com nome e WhatsApp, para quem é de fora. */
export function Participar({ geral, entrada, acao, onde, valorCota, recarregar }: {
  /** Tipo e código do link, como "bolao/...". */
  geral: string; entrada: Entrada; acao: string; onde: string; valorCota?: number; recarregar: () => Promise<void>;
}) {
  const ir = useNavigate();
  const { ocupado, executar } = useAcao();
  const [cotas, setCotas] = useState(1);
  const [guardado, setGuardado] = useState(() => lembrado(geral));
  const [entrando, setEntrando] = useState(false);
  const { fechada, deFora, membro } = entrada;
  const meu = entrada.meuLink ?? guardado;
  const entrar = (corpo: object) => void executar(async () => {
    const { link } = await api<{ link: string }>('POST', `/api/publico/entrar/${geral}`, { ...corpo, ...(valorCota ? { cotas } : {}) });
    if (!membro) lembrar(geral, link);
    await ir(link);
  }, `Pronto, você entrou ${onde}.`);
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    entrar({ nome: f.get('nome'), telefone: f.get('telefone') });
  }
  const caixa = (filhos: ReactNode) => (
    <Papel className="border-2! border-caneta!">
      {filhos}
      {entrando && <Dialogo titulo="Entrar com a minha conta" aoFechar={() => setEntrando(false)}><MinhaConta pronto={() => { setEntrando(false); void recarregar(); }} /></Dialogo>}
    </Papel>
  );
  const comConta = <button type="button" className="link min-h-11" onClick={() => setEntrando(true)}>Já tenho conta no BORA</button>;

  if (meu) return caixa(
    <>
      <h2 className="text-2xl">Você já está {onde}</h2>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" className="botao botao-principal" onClick={() => void ir(meu)}>Abrir a minha página</button>
        {!entrada.meuLink && !fechada && <button type="button" className="link min-h-11" onClick={() => { lembrar(geral, null); setGuardado(null); }}>Cadastrar outra pessoa</button>}
      </div>
    </>);
  if (fechada) return <p className="nota">{fechada} Por este link você acompanha tudo.</p>;
  const escolher = valorCota && (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Cotas valor={cotas} trocar={setCotas} disabled={ocupado} />
      <p className="text-lg"><strong>{reais(cotas * valorCota)}</strong></p>
    </div>
  );
  if (membro) return caixa(
    <div className="space-y-4">
      <h2 className="text-2xl">{membro}, quer participar?</h2>
      {escolher}
      <button type="button" className="botao botao-principal w-full" disabled={ocupado} onClick={() => entrar({})}>{ocupado ? 'Entrando' : acao}</button>
    </div>);
  if (!deFora) return caixa(
    <>
      <h2 className="text-2xl">Quer participar?</h2>
      <p className="mt-2">Só quem é da turma entra por aqui. Se você recebeu um link pessoal, abra por ele. Sem link e sem conta, fale com quem organiza.</p>
      {comConta}
    </>);
  return caixa(
    <>
      <h2 className="mb-4 text-2xl">Quer participar?</h2>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Seu nome"><input className="campo" name="nome" autoComplete="name" maxLength={100} required /></Campo>
          <Campo rotulo="Seu WhatsApp" dica="Com DDD. Só quem organiza vê."><input className="campo" name="telefone" type="tel" autoComplete="tel-national" maxLength={30} required /></Campo>
        </div>
        {escolher}
        <button className="botao botao-principal w-full" disabled={ocupado}>{ocupado ? 'Entrando' : acao}</button>
      </form>
      <div className="mt-2 text-center">{comConta}</div>
    </>);
}

/** Na página pessoal de quem se cadastrou pelo link: pedir para fazer parte da turma. */
export function PedirTurma({ tipo, token, nome }: { tipo: 'participacao' | 'convidado' | 'jogador'; token: string; nome: string }) {
  const url = `/api/publico/pessoal/${tipo}/${token}/turma`;
  const { dados: o, recarregar } = useDados<OfertaTurma>(url);
  const { ocupado, executar } = useAcao();
  const [tela, setTela] = useState<'criar' | 'conta' | null>(null);
  if (!o || o.situacao === 'membro') return null;
  if (o.situacao === 'pedido') return <p className="nota">Você pediu para fazer parte de <strong>{o.turma}</strong>. Quando quem administra aprovar, entre no BORA com a sua conta para ver a agenda.</p>;
  const pedir = async (corpo: object) => {
    if (await executar(async () => { await api('POST', url, corpo); await recarregar(); }, 'Pedido enviado.')) setTela(null);
  };
  return (
    <Papel>
      <h2 className="text-xl">Quer fazer parte da turma?</h2>
      <p className="mt-1 mb-4 text-lapis">Com uma conta, você vê a agenda de <strong>{o.turma}</strong> e entra nos próximos eventos. Quem administra a turma aprova o pedido.</p>
      <button type="button" className="botao" disabled={ocupado} onClick={() => (o.conta ? void pedir({}) : setTela('criar'))}><UserPlus size={18} aria-hidden /> Quero entrar na turma{o.conta && ` como ${o.conta.split(' ')[0]}`}</button>
      {tela && (
        <Dialogo titulo={tela === 'criar' ? 'Criar conta para entrar na turma' : 'Entrar com a minha conta'} aoFechar={() => setTela(null)}>
          {tela === 'criar' ? (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void pedir(Object.fromEntries(new FormData(e.currentTarget))); }}>
              <CamposConta nome={nome} />
              <button className="botao botao-principal w-full" disabled={ocupado}>{ocupado ? 'Enviando' : 'Criar conta e pedir para entrar'}</button>
            </form>
          ) : <MinhaConta pronto={() => void pedir({}).then(recarregar)} />}
          <button type="button" className="link mt-3 min-h-11 w-full" onClick={() => setTela(tela === 'criar' ? 'conta' : 'criar')}>{tela === 'criar' ? 'Já tenho conta' : 'Ainda não tenho conta'}</button>
        </Dialogo>
      )}
    </Papel>
  );
}
