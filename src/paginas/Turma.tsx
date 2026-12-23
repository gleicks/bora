import { ArrowLeft, Plus, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, useDados } from '../api.ts';
import { diaHora, plural, telefone } from '../formato.ts';
import { Abas, Campo, CamposPix, Carregando, Dialogo, LinkPronto, Papel, useAcao, useConfirmar, type DadosPix } from '../ui/base.tsx';
import { LinhaBolao, type Resumo } from './Boloes.tsx';

/** Contato e observação só chegam para quem administra. */
interface Pessoa { id: string; nome: string; papel: 'admin' | 'membro'; ativo: boolean; temConta: boolean; telefone?: string; email?: string; observacao?: string; boloes?: number }
export interface DadosTurma {
  id: string; nome: string; descricao: string; admin: boolean; criador: boolean; minhaPessoaId: string; temPix: boolean; pix: DadosPix | null;
  pessoas: Pessoa[]; boloes: Resumo[]; convites: { id: string; convidadoPor: string; expiraEm: string; para: string | null }[];
}
type Aba = 'eventos' | 'pessoas' | 'dados';

export function Turma() {
  const { id } = useParams();
  const ir = useNavigate();
  const { dados: g, erro, recarregar } = useDados<DadosTurma>(`/api/turmas/${id}`);
  const [aba, setAba] = useState<Aba | null>(null);
  const [editando, setEditando] = useState<Pessoa | null>(null);
  const [incluindo, setIncluindo] = useState(false);
  const [convite, setConvite] = useState<{ token: string; para?: string } | null>(null);
  const confirmar = useConfirmar();
  const { ocupado, executar } = useAcao();
  if (!g) return <Carregando erro={erro} tentar={recarregar} />;
  // Em uma turma nova, o primeiro passo é trazer as pessoas.
  const atual = aba ?? (g.boloes.length || g.pessoas.length > 1 ? 'eventos' : 'pessoas');
  const convidar = (p?: Pessoa) => void executar(async () => {
    const { token } = await api('POST', `/api/turmas/${g.id}/convites`, p ? { pessoaId: p.id } : {});
    setEditando(null);
    setConvite({ token, ...(p ? { para: p.nome } : {}) });
    await recarregar();
  });
  const novo = <Link to={`/turmas/${g.id}/novo-bolao`} className="botao botao-principal"><Plus size={18} aria-hidden /> Novo bolão</Link>;
  return (
    <>
      <main className="mx-auto max-w-5xl space-y-5 px-4 pt-3 pb-8">
        <div>
          <Link to="/" className="mb-2 inline-flex min-h-11 items-center gap-2 font-semibold text-lapis hover:text-tinta"><ArrowLeft size={20} aria-hidden /> Início</Link>
          <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><h1 className="text-3xl [overflow-wrap:anywhere]">{g.nome}</h1>{g.descricao && <p className="mt-1 max-w-prose text-lapis">{g.descricao}</p>}</div>{g.boloes.length > 0 && novo}</div>
        </div>
        <Abas rotulo="Seções da turma" atual={atual} trocar={setAba} abas={[
          { id: 'eventos', nome: 'Eventos', conta: g.boloes.length },
          { id: 'pessoas', nome: 'Pessoas', conta: g.pessoas.length },
          ...(g.admin ? [{ id: 'dados' as const, nome: 'Dados e Pix' }] : []),
        ]} />

        {atual === 'eventos' && (g.boloes.length
          ? <div className="space-y-3">{g.boloes.map((b) => <LinhaBolao key={b.id} b={b} />)}</div>
          : <Papel><p className="mb-4">Esta turma ainda não tem eventos. Abra o primeiro bolão, e as pessoas ativas já entram nele.</p>{novo}</Papel>)}

        {atual === 'pessoas' && (
          <>
            <Papel>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl">Pessoas da turma</h2>
                {g.admin && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="botao botao-pequeno" onClick={() => { setAba('pessoas'); setIncluindo(true); }}><Plus size={18} aria-hidden /> Incluir contatos</button>
                    <button type="button" className="botao botao-pequeno botao-principal" disabled={ocupado} onClick={() => convidar()}><UserPlus size={18} aria-hidden /> Convidar</button>
                  </div>
                )}
              </div>
              {g.admin && g.pessoas.length < 2 && <p className="nota mb-3"><strong>Incluir contatos</strong> serve para quem só vai participar, pelo link e sem conta. <strong>Convidar</strong> é para quem também quer ver a agenda e criar eventos.</p>}
              <ul className="divide-y divide-linha">
                {g.pessoas.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold [overflow-wrap:anywhere]">{p.nome}{p.id === g.minhaPessoaId && ' (você)'}{!p.ativo && <span className="font-normal text-lapis"> (inativo)</span>}</p>
                      <p className="text-lapis [overflow-wrap:anywhere]">
                        {p.papel === 'admin' ? 'Administra a turma' : p.temConta ? 'Tem conta' : 'Sem conta'}
                        {p.telefone && `, ${telefone(p.telefone)}`}{p.email && `, ${p.email}`}{Boolean(p.boloes) && `, ${plural(p.boloes!, 'bolão', 'bolões')}`}
                      </p>
                      {p.observacao && <p className="text-[0.9375rem]">{p.observacao}</p>}
                    </div>
                    {g.admin && <button type="button" className="botao botao-pequeno" onClick={() => setEditando(p)} aria-label={`Editar ${p.nome}`}>Editar</button>}
                  </li>
                ))}
              </ul>
            </Papel>
            {g.convites.length > 0 && (
              <Papel>
                <h2 className="text-xl">Convites em aberto</h2>
                <p className="mb-2 text-lapis">Quem tem o link consegue entrar. Cancele os que não usar.</p>
                <ul className="divide-y divide-linha">
                  {g.convites.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0"><p className="font-semibold">{c.para ? `Para ${c.para}` : 'Para qualquer pessoa com o link'}</p><p className="text-lapis">Vale até {diaHora(c.expiraEm)}. Criado por {c.convidadoPor}.</p></div>
                      <button type="button" className="botao botao-pequeno botao-perigo" disabled={ocupado} aria-label={`Cancelar convite ${c.para ? `para ${c.para}` : 'geral'}`} onClick={() => void executar(async () => { await api('DELETE', `/api/convites/${c.id}`); await recarregar(); }, 'Convite cancelado.')}>Cancelar</button>
                    </li>
                  ))}
                </ul>
              </Papel>
            )}
            <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={async () => {
              if (await confirmar({ titulo: 'Sair desta turma?', texto: `Você deixa de ver ${g.nome}. Para voltar, precisa de outro convite.`, acao: 'Sair da turma' })) void executar(async () => { await api('POST', `/api/pessoas/${g.minhaPessoaId}/desvincular`); await ir('/'); }, 'Você saiu da turma.');
            }}>Sair da turma</button>
          </>
        )}

        {atual === 'dados' && g.admin && <FormTurma g={g} pronto={recarregar} />}
      </main>
      {incluindo && <IncluirPessoas turmaId={g.id} aoFechar={() => setIncluindo(false)} pronto={recarregar} />}
      {editando && <EditarPessoa g={g} p={editando} aoFechar={() => setEditando(null)} pronto={recarregar} convidar={() => convidar(editando)} />}
      {convite && <LinkPronto titulo={convite.para ? `Convite para ${convite.para}` : 'Convite da turma'} aoFechar={() => setConvite(null)}
        texto={convite.para ? 'Vale uma vez, por 7 dias. Envie só para esta pessoa.' : 'Vale por 7 dias. Quem tiver o link pode entrar na turma.'}
        link={`${location.origin}/convite/${convite.token}`} mensagem={`Bora? Entre na turma ${g.nome}:`} />}
    </>
  );
}

/** Separa nome e telefone em linhas como "Carlos Lima, 43 98888-1111" ou "Duda 43988881111". */
export function lerPessoas(texto: string): { nome: string; telefone: string }[] {
  return texto.split('\n').map((linha) => {
    const l = linha.replace(/^\s*\d{1,3}\s*[.)-]\s*/, '');
    const tel = /(\+?\d[\d\s().-]{7,}\d|\(\d{2}\)[\d\s.-]{8,})\s*$/.exec(l);
    return { nome: (tel ? l.slice(0, tel.index) : l).replace(/[\s,;:–-]+$/, '').trim(), telefone: tel?.[0].trim() ?? '' };
  }).filter((p) => p.nome);
}

function IncluirPessoas({ turmaId, aoFechar, pronto }: { turmaId: string; aoFechar: () => void; pronto: () => Promise<void> }) {
  const [texto, setTexto] = useState('');
  const { ocupado, executar } = useAcao();
  const pessoas = lerPessoas(texto);
  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (await executar(async () => { await api('POST', `/api/turmas/${turmaId}/pessoas`, { pessoas }); await pronto(); }, `${plural(pessoas.length, 'pessoa incluída', 'pessoas incluídas')}.`)) aoFechar();
  }
  return (
    <Dialogo titulo="Incluir pessoas" aoFechar={aoFechar}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo rotulo="Uma pessoa por linha" dica="O telefone é opcional e serve para abrir a conversa no WhatsApp. Só quem administra a turma vê os contatos.">
          <textarea className="campo min-h-44" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={'Carlos Lima, 43 98888-1111\nDuda Reis'} data-foco required />
        </Campo>
        {pessoas.length > 0 && (
          <ul className="max-h-40 overflow-y-auto rounded-xl bg-balcao p-3">
            {pessoas.map((p, i) => <li key={i} className="flex justify-between gap-3"><span>{p.nome}</span><span className="text-lapis">{p.telefone || 'sem telefone'}</span></li>)}
          </ul>
        )}
        <button className="botao botao-principal w-full" disabled={ocupado || !pessoas.length}>{pessoas.length ? `Incluir ${plural(pessoas.length, 'pessoa', 'pessoas')}` : 'Incluir pessoas'}</button>
      </form>
    </Dialogo>
  );
}

function EditarPessoa({ g, p, aoFechar, pronto, convidar }: { g: DadosTurma; p: Pessoa; aoFechar: () => void; pronto: () => Promise<void>; convidar: () => void }) {
  const { ocupado, executar } = useAcao();
  const confirmar = useConfirmar();
  const euMesmo = p.id === g.minhaPessoaId;
  async function fazer(metodo: string, caminho: string, corpo: unknown, sucesso: string) {
    if (await executar(async () => { await api(metodo, `/api/pessoas/${p.id}${caminho}`, corpo); await pronto(); }, sucesso)) aoFechar();
  }
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void fazer('PUT', '', { nome: f.get('nome'), telefone: f.get('telefone'), email: f.get('email'), observacao: f.get('observacao'), ativo: f.get('ativo') === 'on' }, 'Contato salvo.');
  }
  return (
    <Dialogo titulo={p.nome} aoFechar={aoFechar}>
      <div className="mb-5 rounded-xl bg-balcao p-4">
        <p className="font-semibold">{p.papel === 'admin' ? 'Administra a turma' : p.temConta ? 'Tem conta na turma' : 'Participa pelos links, sem conta'}</p>
        <p className="text-lapis">{p.papel === 'admin' ? 'Convida pessoas, vê os contatos e gere todos os eventos.' : p.temConta ? 'Vê a agenda e cria eventos.' : 'Com uma conta, vê a agenda e pode criar eventos.'}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {!p.temConta && <button type="button" className="botao botao-pequeno" onClick={convidar}>Convidar para criar conta</button>}
          {p.temConta && !euMesmo && <button type="button" className="botao botao-pequeno" disabled={ocupado} onClick={() => void fazer('PUT', '/papel', { papel: p.papel === 'admin' ? 'membro' : 'admin' }, p.papel === 'admin' ? 'Não administra mais a turma.' : 'Agora administra a turma.')}>{p.papel === 'admin' ? 'Deixar de administrar' : 'Tornar administrador'}</button>}
          {p.temConta && !euMesmo && <button type="button" className="botao botao-pequeno botao-perigo" disabled={ocupado} onClick={async () => {
            if (await confirmar({ titulo: 'Retirar o acesso?', texto: `${p.nome} deixa de ver a turma. O contato e o histórico continuam.`, acao: 'Retirar acesso' })) void fazer('POST', '/desvincular', undefined, 'Acesso retirado.');
          }}>Retirar acesso</button>}
        </div>
      </div>
      <form onSubmit={enviar} className="space-y-4">
        <Campo rotulo="Nome"><input className="campo" name="nome" defaultValue={p.nome} maxLength={100} required data-foco /></Campo>
        <Campo rotulo="WhatsApp" dica="Com DDD."><input className="campo" name="telefone" type="tel" defaultValue={telefone(p.telefone ?? '')} /></Campo>
        <Campo rotulo="E-mail"><input className="campo" name="email" type="email" defaultValue={p.email} /></Campo>
        <Campo rotulo="Observação"><input className="campo" name="observacao" defaultValue={p.observacao} maxLength={500} /></Campo>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="ativo" defaultChecked={p.ativo} className="size-5 accent-caneta" /> Entra nos próximos eventos</label>
        <div className="flex flex-wrap justify-between gap-2">
          {p.boloes === 0 && !p.temConta ? <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={() => void fazer('DELETE', '', undefined, 'Contato excluído.')}>Excluir contato</button> : <span />}
          <button className="botao botao-principal" disabled={ocupado}>Salvar contato</button>
        </div>
      </form>
    </Dialogo>
  );
}

function FormTurma({ g, pronto }: { g: DadosTurma; pronto: () => Promise<void> }) {
  const ir = useNavigate();
  const confirmar = useConfirmar();
  const { ocupado, executar } = useAcao();
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const corpo = Object.fromEntries(new FormData(e.currentTarget));
    void executar(async () => { await api('PUT', `/api/turmas/${g.id}`, corpo); await pronto(); }, 'Dados da turma salvos.');
  }
  return (
    <Papel>
      <form key={g.pix?.pixChave} onSubmit={enviar} className="max-w-xl space-y-4">
        <h2 className="text-xl">Dados da turma</h2>
        <Campo rotulo="Nome da turma"><input className="campo" name="nome" defaultValue={g.nome} maxLength={80} required /></Campo>
        <Campo rotulo="Descrição"><input className="campo" name="descricao" defaultValue={g.descricao} maxLength={300} /></Campo>
        <h2 className="pt-3 text-xl">Pix para receber as cotas</h2>
        <p className="text-lapis">O dinheiro vai direto para esta conta. O sistema só gera o código e registra o pagamento. A chave aparece apenas no link pessoal de cada participante.</p>
        <CamposPix pix={g.pix} />
        <div className="flex flex-wrap justify-between gap-2 pt-2">
          <button className="botao botao-principal" disabled={ocupado}>Salvar dados</button>
          {g.criador && g.boloes.length === 0 && <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={async () => {
            if (await confirmar({ titulo: 'Excluir esta turma?', texto: `${g.nome} e os contatos dela serão apagados.`, acao: 'Excluir turma' })) void executar(async () => { await api('DELETE', `/api/turmas/${g.id}`); await ir('/'); }, 'Turma excluída.');
          }}>Excluir turma</button>}
        </div>
      </form>
    </Papel>
  );
}
