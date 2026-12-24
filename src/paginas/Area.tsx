import { Bell, House, UserRound, UsersRound } from 'lucide-react';
import { Suspense, useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useOutletContext, useSearchParams } from 'react-router';
import type { verConta } from '../../server/auth.ts';
import { CONTA_DEMO } from '../../shared/demo.ts';
import { EVENTOS, INFO_MODULOS, type Modulo } from '../../shared/modulos.ts';
import { api, useDados } from '../api.ts';
import { Campo, Carregando, useAcao } from '../ui/base.tsx';
import { FormCodigo } from '../ui/codigo.tsx';
import { NO_APP, TROCAR_SERVIDOR } from '../links.ts';
import { ICONES_MODULOS, rotaModulo } from '../ui/evento.tsx';
import { GitHub, Logo, Marca, Simbolo } from '../ui/marca.tsx';

/** `avisos` são os que a pessoa ainda não viu. `pendentes` são os pedidos de conta, que só o dono do servidor recebe. */
export type Usuario = ReturnType<typeof verConta> & { avisos: number; pendentes: number };
export const useUsuario = () => useOutletContext<{ usuario: Usuario; setDados: (u: Usuario) => void; setModulo: (m: Modulo | null) => void }>();

export const sair = async () => { await api('POST', '/api/logout'); location.assign(import.meta.env.BASE_URL); };

/** Área de quem tem conta: mostra o login até haver uma sessão. */
export function Area() {
  const { dados: usuario, setDados, erro, recarregar } = useDados<Usuario>('/api/eu');
  useEffect(() => {
    const sair = () => { setDados(null); void recarregar(); };
    window.addEventListener('sessao-expirada', sair);
    return () => window.removeEventListener('sessao-expirada', sair);
  }, [recarregar, setDados]);
  /** Módulo do evento aberto, que o endereço não diz. */
  const [modulo, setModulo] = useState<Modulo | null>(null);
  if (usuario) {
    return (
      <>
        {__DEMO__ && <p className="bg-tinta px-4 py-2 text-center text-[0.9375rem] text-white">Demonstração com dados inventados. Nada do que você mudar é salvo. <a href="/" className="font-semibold whitespace-nowrap underline underline-offset-3">{VOLTAR_DEMO}</a></p>}
        <Navegacao usuario={usuario} aberto={modulo} />
        {/* O cabeçalho continua na tela enquanto a página chega. */}
        <div className="max-md:pb-[calc(3.75rem+env(safe-area-inset-bottom))]"><Suspense fallback={<Carregando />}><Outlet context={{ usuario, setDados, setModulo }} /></Suspense></div>
        <Barra usuario={usuario} />
      </>
    );
  }
  if (erro?.status === 401) return <Entrar pronto={setDados} />;
  return <Carregando erro={erro} tentar={recarregar} />;
}

const VOLTAR_DEMO = NO_APP ? 'Sair da demonstração' : 'Voltar ao site';

/** O que espera a pessoa em cada item da navegação. O leitor de tela ouve o que o número conta. */
const novidades = (u: Usuario): Record<string, [number, string]> => ({ '/avisos': [u.avisos, 'avisos novos'], '/conta': [u.pendentes, 'pedidos de conta'] });

/** No celular, a navegação fica embaixo. Tudo o que não está nela parte da tela inicial. */
function Barra({ usuario }: { usuario: Usuario }) {
  const { pathname } = useLocation();
  const itens = [{ para: '/', nome: 'Início', Icone: House }, { para: '/turmas', nome: 'Turmas', Icone: UsersRound }, { para: '/avisos', nome: 'Avisos', Icone: Bell }, { para: '/conta', nome: 'Conta', Icone: UserRound }];
  const atual = itens.findLast((i) => pathname.startsWith(i.para));
  return (
    <nav aria-label="Principal" className="barra font-marca">
      {itens.map((i) => {
        const [quantos, oque] = novidades(usuario)[i.para] ?? [0, ''];
        return <Link key={i.para} to={i.para} aria-current={pathname === i.para ? 'page' : undefined} className={`barra-item ${i === atual ? 'barra-atual' : ''}`}>
          <span><i.Icone size={22} aria-hidden /></span>{i.nome}
          {quantos > 0 && <span className="absolute top-1 left-[calc(50%+0.375rem)] grid h-5 min-w-5 place-items-center rounded-full bg-falta px-1 text-xs text-white"><span className="sr-only">, {oque}: </span>{quantos > 99 ? '99+' : quantos}</span>}
        </Link>;
      })}
    </nav>
  );
}

/** Um ícone por módulo no cabeçalho. No computador, o nome abre com o mouse ou o teclado e fica aberto no módulo atual. */
function Navegacao({ usuario, aberto }: { usuario: Usuario; aberto: Modulo | null }) {
  const { pathname } = useLocation();
  const { ocupado, executar } = useAcao();
  const estilo = ({ isActive }: { isActive: boolean }) => `relative flex min-h-11 items-center gap-2 rounded-xl px-2.5 ${isActive ? 'bg-caneta-clara text-caneta' : 'text-lapis hover:text-tinta'}`;
  const numero = (para: string) => { const [quantos, oque] = novidades(usuario)[para]!; return quantos > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-falta px-1.5 text-xs text-white"><span className="sr-only">, {oque}: </span>{quantos > 99 ? '99+' : quantos}</span>; };
  /** Resultados pertence a Bolões, e os grupos de jogo, a Games. */
  const dentro = (id: Modulo) => id === aberto || (id === 'boloes' && pathname.startsWith('/resultados')) || (id === 'games' && pathname.startsWith('/campanhas'));
  return (
    <header className="border-b border-linha bg-papel font-marca">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2 md:gap-4">
        <Link to="/" aria-label="BORA, escolher módulo" className="flex min-h-11 shrink-0 items-center">{pathname === '/' ? <Marca /> : <><span className="max-md:hidden"><Marca /></span><span className="md:hidden"><Simbolo tamanho={42} /></span></>}</Link>
        {/* Na tela inicial os módulos já são a página inteira. */}
        {pathname !== '/' && (
          <nav aria-label="Módulos" className="flex flex-1 justify-between gap-0.5 md:flex-none md:gap-1">
            {INFO_MODULOS.filter((m) => usuario.modulos.includes(m.id)).map((m) => {
              const Icone = ICONES_MODULOS[m.id];
              const cor = m.tipos[0] ? EVENTOS[m.tipos[0]].cor : '#0b51ab';
              return (
                <NavLink key={m.id} to={rotaModulo(m.id)} aria-label={m.nome} style={{ '--modulo': cor } as CSSProperties}
                  className={({ isActive }) => `modulo ${isActive || dentro(m.id) ? 'modulo-atual' : ''}`}>
                  <Icone size={22} aria-hidden className="shrink-0" />
                  <span className="modulo-nome"><span><span>{m.nome}</span></span></span>
                </NavLink>
              );
            })}
          </nav>
        )}
        <nav aria-label="Principal" className="ml-auto flex items-center gap-1 max-md:hidden">
          <NavLink to="/turmas" className={estilo}><UsersRound size={20} aria-hidden className="max-lg:hidden" /> Turmas</NavLink>
          <NavLink to="/avisos" className={estilo}><Bell size={20} aria-hidden className="max-lg:hidden" /> Avisos{numero('/avisos')}</NavLink>
          <NavLink to="/conta" className={estilo}><UserRound size={20} aria-hidden className="max-lg:hidden" /> Conta{numero('/conta')}</NavLink>
          <button type="button" disabled={ocupado} className="min-h-11 rounded-xl px-2.5 text-lapis underline-offset-3 hover:text-tinta hover:underline" onClick={() => void executar(sair)}>Sair</button>
        </nav>
      </div>
    </header>
  );
}

const AVISOS_GOOGLE: Record<string, string> = {
  falhou: 'Não deu para entrar com o Google. Tente de novo.',
  ligar: 'Já existe uma conta com este e-mail. Entre com a senha e, em Conta, toque em Ligar conta Google. Depois disso, o Google abre direto.',
  pendente: 'Pedido enviado. O dono deste servidor precisa aprovar a sua conta. Depois, é só entrar com o Google.',
  cheio: 'Há muitos pedidos de conta esperando resposta. Tente de novo outro dia.',
  fechado: 'O cadastro não está aberto neste servidor.',
  bloqueada: 'Esta conta está bloqueada. Fale com o dono deste servidor.',
};

/** Aviso trazido pela volta do Google. Sai do endereço para não reaparecer ao recarregar. */
export function useAvisoGoogle() {
  const [params, setParams] = useSearchParams();
  const [motivo] = useState(() => params.get('google'));
  useEffect(() => { if (params.has('google')) setParams({}, { replace: true }); }, [params, setParams]);
  return motivo;
}
export function AvisoGoogle() {
  const motivo = useAvisoGoogle();
  const texto = motivo && AVISOS_GOOGLE[motivo];
  return texto ? <p role="status" className={`nota mb-5 ${motivo === 'pendente' ? '' : 'nota-alerta'}`}>{texto}</p> : null;
}

/** Botão no padrão visual pedido pelo Google. Só aparece quando o servidor está configurado. */
export function BotaoGoogle({ convite }: { convite?: string | undefined }) {
  const { dados } = useDados<{ google: boolean }>('/api/publico/entrada');
  if (!dados?.google) return null;
  // O Google recusa a entrada dentro de aplicativos que mostram páginas.
  if (NO_APP) return <p className="mt-5 text-[0.9375rem] text-lapis">A entrada com o Google funciona só no navegador. No aplicativo, use o e-mail e a senha. Se a sua conta não tem senha, peça um link ao dono deste servidor.</p>;
  return (
    <>
      <div className="my-5 flex items-center gap-3 text-lapis"><span className="h-px flex-1 bg-linha" />ou<span className="h-px flex-1 bg-linha" /></div>
      <a href={`/api/publico/google${convite ? `?convite=${convite}` : ''}`} className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-[#747775] bg-white px-3 font-medium text-[#1f1f1f] hover:bg-[#f7f8f8]">
        <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden>
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
        Continuar com o Google
      </a>
    </>
  );
}

function Entrar({ pronto }: { pronto: (u: Usuario) => void }) {
  const [tela, setTela] = useState<'entrar' | 'criar' | 'enviado' | 'codigo'>(useAvisoGoogle() === 'codigo' ? 'codigo' : 'entrar');
  if (tela === 'codigo') {
    return (
      <Entrada>
        <h1 className="mb-6 text-3xl">Verificação em duas etapas</h1>
        <FormCodigo pronto={pronto} voltar={() => setTela('entrar')} />
      </Entrada>
    );
  }
  if (tela === 'enviado') {
    return (
      <Entrada>
        <h1 className="mb-3 text-3xl">Pedido enviado</h1>
        <p className="mb-6">Quando o dono deste servidor aprovar, entre com o seu e-mail e a senha que escolheu. Se você já tinha uma conta com este e-mail, ela continua com a senha de antes.</p>
        <button type="button" className="botao" onClick={() => setTela('entrar')}>Voltar para a entrada</button>
      </Entrada>
    );
  }
  if (__DEMO__) {
    return (
      <Entrada>
        <h1 className="mb-3 text-3xl">Entrar na demonstração</h1>
        <p className="mb-5">As pessoas e os valores são inventados. Abra o que quiser: nada do que você mudar é salvo. O calendário está parado em {new Date().toLocaleDateString('pt-BR', { dateStyle: 'long' })}.</p>
        <p className="nota mb-5">E-mail: <strong>{CONTA_DEMO.email}</strong><br />Senha: <strong>{CONTA_DEMO.senha}</strong></p>
        <FormEntrar pronto={pronto} pedirCodigo={() => setTela('codigo')} conta={CONTA_DEMO} />
        <p className="mt-6 text-center"><a className="link inline-flex min-h-11 items-center" href="/">{VOLTAR_DEMO}</a></p>
      </Entrada>
    );
  }
  const criar = tela === 'criar';
  return (
    <Entrada>
      <h1 className="mb-6 text-3xl">{criar ? 'Criar conta' : 'Entrar'}</h1>
      {!criar && <AvisoGoogle />}
      {criar ? <FormCriar pronto={() => setTela('enviado')} /> : <FormEntrar pronto={pronto} pedirCodigo={() => setTela('codigo')} />}
      <BotaoGoogle />
      <p className="mt-6 text-center">{criar ? 'Já tem conta?' : 'Ainda não tem conta?'} <button type="button" className="link min-h-11 px-1" onClick={() => setTela(criar ? 'entrar' : 'criar')}>{criar ? 'Entrar' : 'Criar conta'}</button></p>
    </Entrada>
  );
}

function FormCriar({ pronto }: { pronto: () => void }) {
  const { ocupado, executar } = useAcao();
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const corpo = Object.fromEntries(new FormData(e.currentTarget));
    void executar(async () => { await api('POST', '/api/publico/conta', corpo); pronto(); });
  }
  return (
    <form onSubmit={enviar} className="space-y-4">
      <CamposConta />
      <p className="text-[0.9375rem] text-lapis">O dono deste servidor aprova cada conta nova.</p>
      <button className="botao botao-principal w-full" disabled={ocupado}>{ocupado ? 'Enviando' : 'Criar conta'}</button>
    </form>
  );
}
/** Nome, e-mail e senha de uma conta nova. */
export function CamposConta({ nome }: { nome?: string }) {
  return (
    <>
      <Campo rotulo="Seu nome"><input className="campo" name="nome" autoComplete="name" maxLength={100} defaultValue={nome} required /></Campo>
      <Campo rotulo="E-mail"><input className="campo" name="email" type="email" autoComplete="username" maxLength={200} required /></Campo>
      <Campo rotulo="Crie uma senha" dica="Pelo menos 10 caracteres."><input className="campo" name="senha" type="password" autoComplete="new-password" minLength={10} maxLength={200} required /></Campo>
    </>
  );
}

const PROJETO = 'https://github.com/gleicks/bora';
/** Moldura das telas de quem ainda não entrou: login, convite e nova senha. */
export function Entrada({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] bg-papel lg:grid-cols-2 lg:grid-rows-1">
      <div className="flex flex-col items-center justify-center gap-5 bg-balcao px-6 py-8 text-center max-lg:border-b max-lg:border-linha max-sm:gap-3 max-sm:py-5 lg:gap-10 lg:p-12">
        <Logo className="w-48 sm:w-64 lg:w-full lg:max-w-lg" />
        <p className="max-w-md leading-snug sm:text-lg font-semibold text-balance lg:text-2xl">Os eventos da turma, com tudo combinado em um lugar só.</p>
      </div>
      <div className="flex flex-col">
        <main className="mx-auto my-auto w-full max-w-md px-6 py-7 sm:py-10">{children}</main>
        <footer className="flex flex-col items-center gap-3 px-6 pb-5 text-sm text-lapis">
          <a className="botao botao-pequeno" href={PROJETO} target="_blank" rel="noreferrer"><GitHub /> Ver projeto no GitHub</a>
          {NO_APP && !__DEMO__ && <a className="link inline-flex min-h-11 items-center" href={TROCAR_SERVIDOR}>Trocar de servidor</a>}
          <p>Versão {__VERSAO__}</p>
        </footer>
      </div>
    </div>
  );
}

/** `conta` já vem preenchida, na demonstração. */
export function FormEntrar({ pronto, pedirCodigo, conta }: { pronto: (u: Usuario) => void; pedirCodigo: () => void; conta?: { email: string; senha: string } }) {
  const { ocupado, executar } = useAcao();
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void executar(async () => {
      const r = await api<Usuario | { etapa: 'codigo' }>('POST', '/api/login', { email: f.get('email'), senha: f.get('senha') });
      if ('etapa' in r) pedirCodigo();
      else pronto(r);
    });
  }
  return (
    <form onSubmit={enviar} className="space-y-4">
      <Campo rotulo="E-mail"><input className="campo" name="email" type="email" autoComplete="username" defaultValue={conta?.email} required /></Campo>
      <Campo rotulo="Senha"><input className="campo" name="senha" type="password" autoComplete="current-password" defaultValue={conta?.senha} required /></Campo>
      <button className="botao botao-principal w-full" disabled={ocupado}>{ocupado ? 'Entrando' : 'Entrar'}</button>
    </form>
  );
}
