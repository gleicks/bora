import { useState, type FormEvent } from 'react';
import { api, useDados } from '../api.ts';
import { plural } from '../formato.ts';
import { Campo, LinkPronto, Papel, useAcao } from '../ui/base.tsx';
import { useUsuario } from './Area.tsx';

export function Conta() {
  const { usuario } = useUsuario();
  const { ocupado, executar } = useAcao();
  function trocar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    void executar(async () => { await api('POST', '/api/senha', { atual: f.get('atual'), nova: f.get('nova') }); form.reset(); }, 'Senha trocada. Os outros aparelhos foram desconectados.');
  }
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><h1 className="text-3xl [overflow-wrap:anywhere]">{usuario.nome}</h1><p className="text-lapis [overflow-wrap:anywhere]">{usuario.email}</p></div>
        <button type="button" className="botao" onClick={() => void executar(async () => { await api('POST', '/api/logout'); location.assign('/'); })}>Sair da conta</button>
      </div>
      <Papel>
        <h2 className="mb-4 text-xl">Trocar senha</h2>
        <form onSubmit={trocar} className="space-y-4">
          <input type="text" className="hidden" autoComplete="username" value={usuario.email} readOnly tabIndex={-1} aria-hidden />
          <Campo rotulo="Senha atual"><input className="campo" name="atual" type="password" autoComplete="current-password" required /></Campo>
          <Campo rotulo="Nova senha" dica="Pelo menos 10 caracteres."><input className="campo" name="nova" type="password" autoComplete="new-password" minLength={10} required /></Campo>
          <button className="botao botao-principal" disabled={ocupado}>Trocar senha</button>
        </form>
      </Papel>
      {usuario.donoServidor && usuario.modo === 'privado' && <Contas eu={usuario.id} />}
    </main>
  );
}

/** Só para o dono do servidor: ajuda quem esqueceu a senha, sem ver nem escolher a senha da pessoa. */
function Contas({ eu }: { eu: string }) {
  const { dados } = useDados<{ id: string; nome: string; email: string; turmas: number }[]>('/api/contas');
  const [link, setLink] = useState<{ token: string; nome: string } | null>(null);
  const { ocupado, executar } = useAcao();
  if (!dados) return <div className="esqueleto h-40" />;
  return (
    <Papel>
      <h2 className="text-xl">Contas deste servidor</h2>
      <p className="mb-2 text-lapis">Se alguém esquecer a senha, crie um link para a pessoa escolher outra.</p>
      <ul className="divide-y divide-linha">
        {dados.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-semibold">{c.nome}{c.id === eu && ' (você)'}</p><p className="text-lapis">{c.email}, {plural(c.turmas, 'turma', 'turmas')}</p></div>
            {c.id !== eu && <button type="button" className="botao botao-pequeno" disabled={ocupado} aria-label={`Criar link de senha para ${c.nome}`} onClick={() => void executar(async () => setLink({ nome: c.nome, token: (await api<{ token: string }>('POST', `/api/contas/${c.id}/link-senha`)).token }))}>Link de senha</button>}
          </li>
        ))}
      </ul>
      {link && <LinkPronto titulo={`Nova senha para ${link.nome}`} texto="Vale uma vez, por 24 horas. Envie só para esta pessoa." link={`${location.origin}/senha/${link.token}`} mensagem="Escolha sua nova senha do BORA por aqui:" aoFechar={() => setLink(null)} />}
    </Papel>
  );
}
