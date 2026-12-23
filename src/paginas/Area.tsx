import { useState, type FormEvent } from 'react';
import { Link, Outlet, useOutletContext } from 'react-router';
import type { Usuario } from '../../server/auth.ts';
import { api, useDados } from '../api.ts';
import { Campo, Carregando, Dialogo, useAcao } from '../ui/base.tsx';

export const useUsuario = () => useOutletContext<{ usuario: Usuario; abrirConta: () => void }>();

export function Marca() {
  return <Link to="/" className="text-xl font-extrabold [font-stretch:115%]">Cota Certa</Link>;
}

/** Área do organizador: mostra o login até haver uma sessão. */
export function Area() {
  const { dados: usuario, setDados, erro, recarregar } = useDados<Usuario>('/api/eu');
  const [conta, setConta] = useState(false);
  if (usuario) {
    return (
      <>
        <Outlet context={{ usuario, abrirConta: () => setConta(true) }} />
        {conta && <Conta usuario={usuario} aoFechar={() => setConta(false)} />}
      </>
    );
  }
  if (erro?.status === 401) return <Entrar pronto={setDados} />;
  return <Carregando erro={erro} tentar={recarregar} />;
}

function Entrar({ pronto }: { pronto: (u: Usuario) => void }) {
  const { ocupado, executar } = useAcao();
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void executar(async () => pronto(await api('POST', '/api/login', { email: f.get('email'), senha: f.get('senha') })));
  }
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center px-4 py-10">
      <h1 className="text-4xl">Cota Certa</h1>
      <p className="mt-2 mb-8 text-lg text-lapis">Organize os bolões da turma, com pagamentos e jogos à vista de todos.</p>
      <form onSubmit={enviar} className="space-y-4">
        <Campo rotulo="E-mail"><input className="campo" name="email" type="email" autoComplete="username" required /></Campo>
        <Campo rotulo="Senha"><input className="campo" name="senha" type="password" autoComplete="current-password" required /></Campo>
        <button className="botao botao-principal w-full" disabled={ocupado}>{ocupado ? 'Entrando' : 'Entrar'}</button>
      </form>
      <p className="mt-6 text-lapis">Você participa de um bolão? Use o link que o organizador enviou, sem precisar de senha.</p>
    </main>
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
