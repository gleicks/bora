import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, useDados } from '../api.ts';
import { Campo, Carregando, useAcao } from '../ui/base.tsx';
import { Entrada, FormEntrar, type Usuario } from './Area.tsx';

/** Abre o link de convite: cria a conta ou entra com a que a pessoa já tem. */
export function Convite() {
  const { token } = useParams();
  const ir = useNavigate();
  const { dados: c, erro, recarregar } = useDados<{ turma: string; convidadoPor: string; para: string | null }>(`/api/publico/convite/${token}`);
  const { dados: usuario, setDados, erro: semConta, recarregar: verConta } = useDados<Usuario>('/api/eu');
  const [temConta, setTemConta] = useState(false);
  const { ocupado, executar } = useAcao();
  if (erro) return <Entrada><h1 className="mb-3 text-3xl">Convite indisponível</h1><p className="mb-6">{erro.message}</p>{erro.status !== 404 && <button type="button" className="botao mr-2" onClick={() => void recarregar()}>Tentar de novo</button>}<Link to="/" className="botao">Ir para o início</Link></Entrada>;
  if (!c || (!usuario && semConta?.status !== 401)) return <Carregando erro={semConta} tentar={verConta} />;

  const aceitar = () => void executar(async () => {
    const { turmaId } = await api('POST', `/api/convites/${token}/aceitar`);
    await ir(`/turmas/${turmaId}`, { replace: true });
  }, `Você entrou em ${c.turma}.`);
  function criar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const corpo = Object.fromEntries(new FormData(e.currentTarget));
    void executar(async () => {
      const { turmaId } = await api('POST', `/api/publico/convite/${token}/conta`, corpo);
      await ir(`/turmas/${turmaId}`, { replace: true });
    }, `Você entrou em ${c!.turma}.`);
  }
  return (
    <Entrada>
      <h1 className="text-3xl">Bora entrar na turma?</h1>
      <p className="mt-3 text-lg [overflow-wrap:anywhere]">{c.convidadoPor} convidou {c.para ?? 'você'} para <strong>{c.turma}</strong>.</p>
      <p className="mt-1 mb-6 text-lapis">Com uma conta, dá para ver a agenda da turma e marcar eventos.</p>
      {usuario ? (
        <>
          <button type="button" className="botao botao-principal w-full" disabled={ocupado} onClick={aceitar}>Entrar na turma como {usuario.nome}</button>
          <button type="button" className="link mt-3 min-h-11 w-full" disabled={ocupado} onClick={() => void executar(async () => { await api('POST', '/api/logout'); setDados(null); await verConta(); })}>Usar outra conta</button>
        </>
      ) : temConta ? (
        <>
          <FormEntrar pronto={setDados} />
          <button type="button" className="link mt-3 min-h-11 w-full" onClick={() => setTemConta(false)}>Ainda não tenho conta</button>
        </>
      ) : (
        <>
          <form onSubmit={criar} className="space-y-4">
            <Campo rotulo="Seu nome"><input className="campo" name="nome" autoComplete="name" maxLength={100} required /></Campo>
            <Campo rotulo="E-mail"><input className="campo" name="email" type="email" autoComplete="username" maxLength={200} required /></Campo>
            <Campo rotulo="Crie uma senha" dica="Pelo menos 10 caracteres."><input className="campo" name="senha" type="password" autoComplete="new-password" minLength={10} maxLength={200} required /></Campo>
            <button className="botao botao-principal w-full" disabled={ocupado}>Criar conta e entrar</button>
          </form>
          <button type="button" className="link mt-3 min-h-11 w-full" onClick={() => setTemConta(true)}>Já tenho conta</button>
        </>
      )}
    </Entrada>
  );
}

export function NovaSenha() {
  const { token } = useParams();
  const [pronto, setPronto] = useState(false);
  const { ocupado, executar } = useAcao();
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const nova = new FormData(e.currentTarget).get('nova');
    void executar(async () => { await api('POST', '/api/publico/senha', { token, nova }); setPronto(true); });
  }
  return (
    <Entrada>
      {pronto ? <><h1 className="mb-3 text-3xl">Senha trocada</h1><p className="mb-6">Entre com seu e-mail e a nova senha.</p><Link to="/" className="botao botao-principal">Entrar</Link></> : (
        <>
          <h1 className="mb-6 text-3xl">Escolha sua nova senha</h1>
          <form onSubmit={enviar} className="space-y-4">
            <Campo rotulo="Nova senha" dica="Pelo menos 10 caracteres."><input className="campo" name="nova" type="password" autoComplete="new-password" minLength={10} maxLength={200} required /></Campo>
            <button className="botao botao-principal w-full" disabled={ocupado}>Salvar senha</button>
          </form>
        </>
      )}
    </Entrada>
  );
}
