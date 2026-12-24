import { LogOut } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, useDados } from '../api.ts';
import { NO_APP, RAIZ, TROCAR_SERVIDOR } from '../links.ts';
import { diaHora, plural } from '../formato.ts';
import type { ErroRegistrado } from '../../server/registro.ts';
import { Campo, LinkPronto, Papel, useAcao, useConfirmar } from '../ui/base.tsx';
import { sair, useAvisoGoogle, useUsuario } from './Area.tsx';
import { DuasEtapas } from './DuasEtapas.tsx';

export function Conta() {
  const { usuario, setDados } = useUsuario();
  const dono = usuario.donoServidor && usuario.modo === 'privado';
  const confirmar = useConfirmar();
  const { ocupado, executar } = useAcao();
  function trocar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    void executar(async () => { await api('POST', '/api/senha', { atual: f.get('atual'), nova: f.get('nova') }); form.reset(); }, 'Senha trocada. Os outros aparelhos foram desconectados.');
  }
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-5 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><h1 className="text-3xl [overflow-wrap:anywhere]">{usuario.nome}</h1><p className="text-lapis [overflow-wrap:anywhere]">{usuario.email}</p></div>
        {/* No computador, o botão de sair fica no cabeçalho. */}
        <button type="button" className="botao botao-pequeno md:hidden" disabled={ocupado} onClick={() => void executar(sair)}><LogOut size={18} aria-hidden /> Sair</button>
      </div>
      {dono && usuario.pendentes > 0 && <Pedidos key={`p${usuario.pendentes}`} mudou={(pendentes) => setDados({ ...usuario, pendentes })} />}
      <Papel>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const nome = new FormData(e.currentTarget).get('nome'); void executar(async () => setDados(await api('PUT', '/api/eu', { nome })), 'Nome salvo.'); }}>
          <Campo rotulo="Seu nome" dica="Muda também nas turmas, menos onde o administrador escreveu outro."><input className="campo" name="nome" defaultValue={usuario.nome} autoComplete="name" maxLength={100} required /></Campo>
          <button className="botao" disabled={ocupado}>Salvar nome</button>
        </form>
      </Papel>
      <Google />
      {usuario.temSenha && <Papel>
        <h2 className="mb-4 text-xl">Trocar senha</h2>
        <form onSubmit={trocar} className="space-y-4">
          <input type="text" className="hidden" autoComplete="username" value={usuario.email} readOnly tabIndex={-1} aria-hidden />
          <Campo rotulo="Senha atual"><input className="campo" name="atual" type="password" autoComplete="current-password" required /></Campo>
          <Campo rotulo="Nova senha" dica="Pelo menos 10 caracteres."><input className="campo" name="nova" type="password" autoComplete="new-password" minLength={10} required /></Campo>
          <button className="botao botao-principal" disabled={ocupado}>Trocar senha</button>
        </form>
      </Papel>}
      <DuasEtapas />
      <Papel>
        <h2 className="text-xl">Aparelhos conectados</h2>
        <p className="mt-1 mb-3 text-lapis">Perdeu o celular ou entrou em um computador que não é seu? Saia de todos de uma vez, inclusive deste.</p>
        <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={async () => { if (await confirmar({ titulo: 'Sair de todos os aparelhos?', texto: 'Você vai precisar entrar de novo em cada um.', acao: 'Sair de todos' })) void executar(async () => { await api('POST', '/api/sair-de-todos'); location.assign(import.meta.env.BASE_URL); }); }}>Sair de todos os aparelhos</button>
      </Papel>
      {NO_APP && !__DEMO__ && <Papel><h2 className="text-xl">Servidor</h2><p className="mt-1 mb-3 text-lapis">Este aplicativo está ligado a {location.host}.</p><a className="botao" href={TROCAR_SERVIDOR}>Trocar de servidor</a></Papel>}
      {dono && <Contas key={usuario.pendentes} eu={usuario.id} />}
      {dono && <Erros />}
    </main>
  );
}

const VOLTA_GOOGLE: Record<string, string> = {
  ligado: 'Conta Google ligada. Agora você pode entrar com ela.',
  outra: 'Esta conta Google já está ligada a outra conta do BORA.',
  falhou: 'Não deu para ligar a conta Google. Tente de novo.',
};
function Google() {
  const { usuario, setDados } = useUsuario();
  const { dados } = useDados<{ google: boolean }>('/api/publico/entrada');
  const { ocupado, executar } = useAcao();
  const volta = VOLTA_GOOGLE[useAvisoGoogle() ?? ''];
  if (!dados?.google) return null;
  return (
    <Papel>
      <h2 className="text-xl">Entrar com o Google</h2>
      {volta && <p role="status" className="nota mt-3">{volta}</p>}
      <p className="mt-1 mb-3 text-lapis">{!usuario.temGoogle ? 'Ligue sua conta Google para entrar sem digitar a senha.' : usuario.temSenha ? 'Sua conta Google está ligada. A senha também continua valendo.' : 'Você entra pelo Google. Para ter também uma senha, peça um link ao dono deste servidor.'}</p>
      {!usuario.temGoogle ? (NO_APP ? <p>Para ligar, abra o BORA no navegador.</p> : <a className="botao" href="/api/google/ligar">Ligar conta Google</a>)
        : usuario.temSenha && <button type="button" className="botao" disabled={ocupado} onClick={() => void executar(async () => { await api('DELETE', '/api/google'); setDados({ ...usuario, temGoogle: false }); }, 'Conta Google desligada.')}>Desligar conta Google</button>}
    </Papel>
  );
}

interface ContaServidor { id: string; nome: string; email: string; turmas: number; aprovado: boolean; google: boolean; duasEtapas: boolean }
/** Só para o dono do servidor: quem se cadastrou pela tela de entrada e espera resposta. */
function Pedidos({ mudou }: { mudou: (pendentes: number) => void }) {
  const { dados } = useDados<ContaServidor[]>('/api/contas');
  const { ocupado, executar } = useAcao();
  if (!dados) return <div className="esqueleto h-40" />;
  const pedidos = dados.filter((c) => !c.aprovado);
  const responder = (c: ContaServidor, sim: boolean) => void executar(async () => {
    await (sim ? api('POST', `/api/contas/${c.id}/aprovar`) : api('DELETE', `/api/contas/${c.id}`));
    mudou(pedidos.length - 1);
  }, sim ? `Conta de ${c.nome} aprovada. Avise a pessoa.` : 'Pedido recusado.');
  return (
    <Papel>
      <h2 className="text-xl">Pedidos de conta</h2>
      <p className="mb-2 text-lapis">Aprove só quem você conhece. A conta nova não vê turma nenhuma até receber um convite.</p>
      <ul className="divide-y divide-linha">
        {pedidos.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-semibold">{c.nome}</p><p className="text-lapis">{c.email}. {c.google ? 'E-mail confirmado pelo Google.' : 'E-mail não confirmado.'}</p></div>
            <div className="flex gap-2">
              <button type="button" className="botao botao-pequeno botao-perigo" disabled={ocupado} aria-label={`Recusar ${c.nome}`} onClick={() => responder(c, false)}>Recusar</button>
              <button type="button" className="botao botao-pequeno botao-principal" disabled={ocupado} aria-label={`Aprovar ${c.nome}`} onClick={() => responder(c, true)}>Aprovar</button>
            </div>
          </li>
        ))}
      </ul>
    </Papel>
  );
}

/** Só para o dono do servidor: ajuda quem esqueceu a senha, sem ver nem escolher a senha da pessoa. */
function Contas({ eu }: { eu: string }) {
  const confirmar = useConfirmar();
  const { dados, setDados } = useDados<ContaServidor[]>('/api/contas');
  const [link, setLink] = useState<{ token: string; nome: string } | null>(null);
  const { ocupado, executar } = useAcao();
  if (!dados) return <div className="esqueleto h-40" />;
  return (
    <Papel>
      <h2 className="text-xl">Contas deste servidor</h2>
      <p className="mb-2 text-lapis">Se alguém esquecer a senha, crie um link para a pessoa escolher outra. Se perder o celular, desligue as duas etapas dela.</p>
      <ul className="divide-y divide-linha">
        {dados.filter((c) => c.aprovado).map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-semibold">{c.nome}{c.id === eu && ' (você)'}</p><p className="text-lapis">{c.email}, {plural(c.turmas, 'turma', 'turmas')}{c.duasEtapas && ', com duas etapas'}</p></div>
            {c.id !== eu && <div className="flex flex-wrap gap-2">
              {c.duasEtapas && <button type="button" className="botao botao-pequeno botao-perigo" disabled={ocupado} aria-label={`Desligar as duas etapas de ${c.nome}`} onClick={async () => { if (await confirmar({ titulo: `Desligar as duas etapas de ${c.nome}?`, texto: 'Confirme antes, por ligação ou pessoalmente, que o pedido é mesmo desta pessoa. A entrada dela volta a pedir só a senha.', acao: 'Desligar' })) void executar(async () => { await api('DELETE', `/api/contas/${c.id}/duas-etapas`); setDados(dados.map((x) => (x.id === c.id ? { ...x, duasEtapas: false } : x))); }, `Duas etapas de ${c.nome} desligadas.`); }}>Desligar duas etapas</button>}
              <button type="button" className="botao botao-pequeno" disabled={ocupado} aria-label={`Criar link de senha para ${c.nome}`} onClick={() => void executar(async () => setLink({ nome: c.nome, token: (await api<{ token: string }>('POST', `/api/contas/${c.id}/link-senha`)).token }))}>Link de senha</button>
            </div>}
          </li>
        ))}
      </ul>
      {link && <LinkPronto titulo={`Nova senha para ${link.nome}`} texto="Vale uma vez, por 24 horas. Envie só para esta pessoa." link={`${RAIZ}/senha/${link.token}`} mensagem="Escolha sua nova senha do BORA por aqui:" aoFechar={() => setLink(null)} />}
    </Papel>
  );
}

/** Só para o dono do servidor: o que falhou para qualquer pessoa, achado pelo código que apareceu na tela dela. */
function Erros() {
  const { dados } = useDados<ErroRegistrado[]>('/api/erros');
  return (
    <Papel>
      <h2 className="text-xl">Erros do servidor</h2>
      <p className="mt-1 mb-2 text-lapis">Os últimos 50, desde que o servidor ligou. Quem viu um erro tem o código dele.</p>
      {!dados ? <div className="esqueleto h-12" /> : !dados.length ? <p>Nenhum erro registrado.</p> : (
        <ul className="divide-y divide-linha">
          {dados.map((e) => (
            <li key={e.codigo}><details>
              <summary className="py-3"><strong>{e.codigo}</strong>, {diaHora(e.em)}<span className="block text-lapis [overflow-wrap:anywhere]">{e.mensagem}</span></summary>
              <pre tabIndex={0} className="mb-3 max-h-72 overflow-auto rounded-xl bg-tinta p-4 font-mono text-sm whitespace-pre-wrap text-white [overflow-wrap:anywhere]">{`${e.rota}\n${e.pilha}`}</pre>
            </details></li>
          ))}
        </ul>
      )}
    </Papel>
  );
}
