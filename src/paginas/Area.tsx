import { House, Trophy, UserRound } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useOutletContext } from 'react-router';
import type { Usuario } from '../../server/auth.ts';
import { LISTA_LOTERIAS } from '../../shared/loterias.ts';
import { api, useDados } from '../api.ts';
import { Campo, Carregando, Dialogo, useAcao } from '../ui/base.tsx';
import { Marca, Trevo } from '../ui/marca.tsx';

export const useUsuario = () => useOutletContext<{ usuario: Usuario }>();

/** Área do organizador: mostra o login até haver uma sessão. */
export function Area() {
  const { dados: usuario, setDados, erro, recarregar } = useDados<Usuario>('/api/eu');
  const [conta, setConta] = useState(false);
  useEffect(() => {
    const sair = () => { setConta(false); setDados(null); void recarregar(); };
    window.addEventListener('sessao-expirada', sair);
    return () => window.removeEventListener('sessao-expirada', sair);
  }, [recarregar, setDados]);
  if (usuario) {
    return (
      <div className="pb-20 sm:pb-0">
        <Navegacao abrirConta={() => setConta(true)} />
        <Outlet context={{ usuario }} />
        {conta && <Conta usuario={usuario} aoFechar={() => setConta(false)} />}
      </div>
    );
  }
  if (erro?.status === 401) return <Entrar pronto={setDados} />;
  return <Carregando erro={erro} tentar={recarregar} />;
}

/** No celular, os mesmos três destinos descem para a barra ao alcance do polegar. */
function Navegacao({ abrirConta }: { abrirConta: () => void }) {
  const item = 'flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-2 text-sm font-semibold sm:min-h-11 sm:flex-none sm:flex-row sm:gap-2 sm:px-4 sm:text-base';
  const estilo = ({ isActive }: { isActive: boolean }) => `${item} ${isActive ? 'text-caneta sm:bg-caneta-clara' : 'text-lapis hover:text-tinta'}`;
  return (
    <header className="border-b border-linha bg-papel">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-2.5">
        <Link to="/" aria-label="Cota Certa, início" className="flex min-h-11 items-center"><Marca /></Link>
        <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-10 flex border-t border-linha bg-papel px-2 pb-[env(safe-area-inset-bottom)] sm:static sm:gap-1 sm:border-0 sm:p-0">
          <NavLink to="/" end className={estilo}><House size={20} aria-hidden /> Início</NavLink>
          <NavLink to="/resultados" className={estilo}><Trophy size={20} aria-hidden /> Resultados</NavLink>
          <button type="button" className={`${item} text-lapis hover:text-tinta`} onClick={abrirConta}><UserRound size={20} aria-hidden /> Conta</button>
        </nav>
      </div>
    </header>
  );
}

function Entrar({ pronto }: { pronto: (u: Usuario) => void }) {
  const { ocupado, executar } = useAcao();
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void executar(async () => pronto(await api('POST', '/api/login', { email: f.get('email'), senha: f.get('senha') })));
  }
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] bg-papel lg:grid-cols-2 lg:grid-rows-1">
      <div className="flex flex-col justify-between gap-8 bg-caneta-escura px-6 py-6 text-white lg:p-12">
        <Marca clara />
        <ul aria-hidden className="hidden max-w-md grid-cols-3 gap-3 lg:grid">
          {LISTA_LOTERIAS.map((l) => (
            <li key={l.id} className="grid aspect-square place-items-center content-center gap-3 rounded-2xl text-center text-sm font-semibold" style={{ background: l.cor, color: l.corTexto }}>
              <Trevo loteria={l.id} tamanho={56} fundo={l.cor} />{l.nome}
            </li>
          ))}
        </ul>
        <p className="max-w-md text-xl leading-snug font-semibold text-balance lg:text-3xl">O bolão da turma com pagamentos e jogos à vista de todos.</p>
      </div>
      <main className="mx-auto w-full max-w-md px-6 py-10 lg:self-center">
        <h1 className="mb-6 text-3xl">Entrar</h1>
        <form onSubmit={enviar} className="space-y-4">
          <Campo rotulo="E-mail"><input className="campo" name="email" type="email" autoComplete="username" required /></Campo>
          <Campo rotulo="Senha"><input className="campo" name="senha" type="password" autoComplete="current-password" required /></Campo>
          <button className="botao botao-principal w-full" disabled={ocupado}>{ocupado ? 'Entrando' : 'Entrar'}</button>
        </form>
        <p className="mt-6 text-lapis">Você participa de um bolão? Use o link que o organizador enviou, sem precisar de senha.</p>
      </main>
    </div>
  );
}

function Conta({ usuario, aoFechar }: { usuario: Usuario; aoFechar: () => void }) {
  const { ocupado, executar } = useAcao();
  async function trocar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (await executar(() => api('POST', '/api/senha', { atual: f.get('atual'), nova: f.get('nova') }), 'Senha trocada. Os outros aparelhos foram desconectados.')) aoFechar();
  }
  return (
    <Dialogo titulo="Sua conta" aoFechar={aoFechar}>
      <p className="mb-5">{usuario.nome}, {usuario.email}</p>
      <form onSubmit={trocar} className="space-y-4">
        <Campo rotulo="Senha atual"><input className="campo" name="atual" type="password" autoComplete="current-password" required /></Campo>
        <Campo rotulo="Nova senha" dica="Pelo menos 10 caracteres."><input className="campo" name="nova" type="password" autoComplete="new-password" minLength={10} required /></Campo>
        <div className="flex flex-wrap justify-between gap-2">
          <button type="button" className="botao" onClick={() => void executar(async () => { await api('POST', '/api/logout'); location.assign('/'); })}>Sair da conta</button>
          <button className="botao botao-principal" disabled={ocupado}>Trocar senha</button>
        </div>
      </form>
    </Dialogo>
  );
}
