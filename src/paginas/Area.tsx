import { CalendarDays, Ticket, UserRound } from 'lucide-react';
import { useEffect, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useOutletContext } from 'react-router';
import type { verConta } from '../../server/auth.ts';
import { api, useDados } from '../api.ts';
import { Campo, Carregando, useAcao } from '../ui/base.tsx';
import { Marca, Simbolo } from '../ui/marca.tsx';

export type Usuario = ReturnType<typeof verConta>;
export const useUsuario = () => useOutletContext<{ usuario: Usuario }>();

/** Área de quem tem conta: mostra o login até haver uma sessão. */
export function Area() {
  const { dados: usuario, setDados, erro, recarregar } = useDados<Usuario>('/api/eu');
  useEffect(() => {
    const sair = () => { setDados(null); void recarregar(); };
    window.addEventListener('sessao-expirada', sair);
    return () => window.removeEventListener('sessao-expirada', sair);
  }, [recarregar, setDados]);
  if (usuario) {
    return (
      <div className="pb-20 sm:pb-0">
        <Navegacao />
        <Outlet context={{ usuario }} />
      </div>
    );
  }
  if (erro?.status === 401) {
    return (
      <Entrada>
        <h1 className="mb-6 text-3xl">Entrar</h1>
        <FormEntrar pronto={setDados} />
        <p className="mt-6 text-lapis">Recebeu o link de um evento? Ele abre sem conta e sem senha.</p>
        <p className="mt-2 text-lapis">Esqueceu a senha? Peça um link novo ao dono deste servidor.</p>
      </Entrada>
    );
  }
  return <Carregando erro={erro} tentar={recarregar} />;
}

/** No celular, os mesmos três destinos descem para a barra ao alcance do polegar. */
function Navegacao() {
  const { pathname } = useLocation();
  const item = 'flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-2 text-sm font-semibold sm:min-h-11 sm:flex-none sm:flex-row sm:gap-2 sm:px-4 sm:text-base';
  const estilo = ({ isActive }: { isActive: boolean }) => `${item} ${isActive ? 'text-caneta sm:bg-caneta-clara' : 'text-lapis hover:text-tinta'}`;
  return (
    <header className="border-b border-linha bg-papel">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-2.5">
        <Link to="/" aria-label="BORA, início" className="flex min-h-11 items-center"><Marca /></Link>
        <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-10 flex border-t border-linha bg-papel px-2 pb-[env(safe-area-inset-bottom)] sm:static sm:gap-1 sm:border-0 sm:p-0">
          <NavLink to="/" end className={estilo}><CalendarDays size={20} aria-hidden /> Início</NavLink>
          <NavLink to="/boloes" className={({ isActive }) => estilo({ isActive: isActive || pathname.startsWith('/resultados') })}><Ticket size={20} aria-hidden /> Bolões</NavLink>
          <NavLink to="/conta" className={estilo}><UserRound size={20} aria-hidden /> Conta</NavLink>
        </nav>
      </div>
    </header>
  );
}

/** Moldura das telas de quem ainda não entrou: login, convite e nova senha. */
export function Entrada({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] bg-papel lg:grid-cols-2 lg:grid-rows-1">
      <div className="relative flex flex-col justify-between gap-6 overflow-hidden bg-caneta-escura px-6 py-6 text-white lg:p-12">
        <span aria-hidden className="pointer-events-none absolute top-[16%] -right-24 max-lg:hidden"><Simbolo tamanho={400} /></span>
        <Marca clara />
        <p className="relative max-w-md text-xl leading-snug font-semibold text-balance lg:text-4xl">Os eventos da turma, com tudo combinado em um lugar só.</p>
      </div>
      <main className="mx-auto w-full max-w-md px-6 py-10 lg:self-center">{children}</main>
    </div>
  );
}

export function FormEntrar({ pronto }: { pronto: (u: Usuario) => void }) {
  const { ocupado, executar } = useAcao();
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void executar(async () => pronto(await api('POST', '/api/login', { email: f.get('email'), senha: f.get('senha') })));
  }
  return (
    <form onSubmit={enviar} className="space-y-4">
      <Campo rotulo="E-mail"><input className="campo" name="email" type="email" autoComplete="username" required /></Campo>
      <Campo rotulo="Senha"><input className="campo" name="senha" type="password" autoComplete="current-password" required /></Campo>
      <button className="botao botao-principal w-full" disabled={ocupado}>{ocupado ? 'Entrando' : 'Entrar'}</button>
    </form>
  );
}
