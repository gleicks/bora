import { ArrowLeft, CalendarSearch, Plus, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ResumoEvento } from '../../server/eventos.ts';
import { api, useDados } from '../api.ts';
import { RAIZ } from '../links.ts';
import { diaCurto, diaHora, plural, telefone } from '../formato.ts';
import { Abas, Campo, CamposPix, Carregando, Dialogo, LinkPronto, Papel, useAcao, useConfirmar, type DadosPix } from '../ui/base.tsx';
import { deBolao, deEvento, porData, quadroDe, TabelaCampanhas, TabelaMarcados, type CampanhaResumo } from '../ui/listas.tsx';
import { NomeLinha, Passo, Quadro, Tabela } from '../ui/tabela.tsx';
import { useUsuario } from './Area.tsx';
import type { Resumo } from './Boloes.tsx';
import { CompartilharEnquete, NovaEnquete } from './Enquete.tsx';

/** Contato e observação só chegam para quem administra. */
interface Pessoa { id: string; nome: string; papel: 'admin' | 'membro'; ativo: boolean; temConta: boolean; telefone?: string; email?: string; observacao?: string; peloLink?: boolean; boloes?: number; eventos?: number; nascDia: number | null; nascMes: number | null; nascAno: number | null }
export interface DadosTurma {
  id: string; nome: string; descricao: string; admin: boolean; criador: boolean; minhaPessoaId: string; temPix: boolean; pix: DadosPix | null;
  /** Quem entrou em um evento pelo link e quer fazer parte da turma. Só para quem administra. */
  pedidos: { pessoaId: string; nome: string; telefone: string; conta: string; email: string }[];
  /** Enquetes de data abertas e as encerradas há menos de 30 dias. */
  enquetes: { token: string; titulo: string; encerrada: boolean; escolhida: string | null; votos: number; votei: boolean }[];
  pessoas: Pessoa[]; boloes: Resumo[]; eventos: ResumoEvento[]; campanhas: CampanhaResumo[]; convites: { id: string; convidadoPor: string; expiraEm: string; para: string | null }[];
}
type Aba = 'eventos' | 'pessoas' | 'dados';

export function Turma() {
  const { id } = useParams();
  const ir = useNavigate();
  const { usuario } = useUsuario();
  const { dados: g, erro, recarregar } = useDados<DadosTurma>(`/api/turmas/${id}`);
  const [aba, setAba] = useState<Aba | null>(null);
  const [editando, setEditando] = useState<Pessoa | null>(null);
  const [incluindo, setIncluindo] = useState(false);
  const [meuNiver, setMeuNiver] = useState(false);
  const [convite, setConvite] = useState<{ token: string; para?: string } | null>(null);
  const [enquete, setEnquete] = useState<{ token: string; titulo: string } | 'nova' | null>(null);
  const confirmar = useConfirmar();
  const { ocupado, executar } = useAcao();
  if (!g) return <Carregando erro={erro} tentar={recarregar} />;
  // As datas de um jogo ficam dentro dele, que aparece uma vez só.
  const lista = [...g.boloes.map(deBolao), ...g.eventos.filter((e) => !e.campanhaId).map(deEvento)];
  const abertos = lista.filter((m) => m.ativo).sort(porData);
  const passados = lista.filter((m) => !m.ativo).sort((a, b) => porData(b, a));
  const { proximo, urgentes } = quadroDe([...lista, ...g.eventos.filter((e) => e.campanhaId).map(deEvento)]);
  const ativas = g.pessoas.filter((p) => p.ativo);
  const quantos = lista.length + g.campanhas.length;
  // Em uma turma nova, o primeiro passo é trazer as pessoas.
  const atual = aba ?? (quantos || g.pessoas.length > 1 ? 'eventos' : 'pessoas');
  const convidar = (p?: Pessoa) => void executar(async () => {
    const { token } = await api('POST', `/api/turmas/${g.id}/convites`, p ? { pessoaId: p.id } : {});
    setEditando(null);
    setConvite({ token, ...(p ? { para: p.nome } : {}) });
    await recarregar();
  });
  const responder = (pessoaId: string, aceitar: boolean, sucesso: string) => void executar(async () => { await api('POST', `/api/pessoas/${pessoaId}/pedido`, { aceitar }); await recarregar(); }, sucesso);
  const novo = (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="botao" onClick={() => setEnquete('nova')}><CalendarSearch size={18} aria-hidden /> Enquete de data</button>
      <Link to={`/turmas/${g.id}/novo`} className="botao botao-principal"><Plus size={18} aria-hidden /> Bora marcar</Link>
    </div>
  );
  return (
    <>
      <main className="mx-auto max-w-6xl space-y-5 px-4 pt-3 pb-8">
        <div>
          <Link to="/turmas" className="mb-2 inline-flex min-h-11 items-center gap-2 font-semibold text-lapis hover:text-tinta"><ArrowLeft size={20} aria-hidden /> Turmas</Link>
          <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><h1 className="text-3xl [overflow-wrap:anywhere]">{g.nome}</h1>{g.descricao && <p className="mt-1 max-w-prose text-lapis">{g.descricao}</p>}</div>{quantos > 0 && novo}</div>
        </div>
        <Quadro itens={[
          { nome: 'Pessoas', valor: plural(ativas.length, 'ativa', 'ativas'), detalhe: `${g.pessoas.filter((p) => p.temConta).length} com conta` },
          proximo, urgentes,
          { nome: 'Pix da turma', valor: g.temPix ? 'Cadastrado' : 'Sem chave', detalhe: g.pix?.pixChave ? g.pix.pixTitular : !g.temPix && g.admin && 'Cadastre em Dados e Pix' },
        ]} />
        {g.pedidos.length > 0 && (
          <Papel className="border-2! border-caneta!">
            <h2 className="text-xl">{g.pedidos.length === 1 ? 'Um pedido para entrar na turma' : `${g.pedidos.length} pedidos para entrar na turma`}</h2>
            <p className="text-lapis">Quem for aprovado vê a agenda e o nome de todos, e pode criar eventos.</p>
            <ul className="mt-2 divide-y divide-linha">
              {g.pedidos.map((p) => (
                <li key={p.pessoaId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0"><p className="font-semibold">{p.nome}</p><p className="text-lapis [overflow-wrap:anywhere]">{telefone(p.telefone)}. Conta de {p.conta}, {p.email}</p></div>
                  <div className="flex gap-2">
                    <button type="button" className="botao botao-pequeno" disabled={ocupado} aria-label={`Recusar ${p.nome}`} onClick={() => responder(p.pessoaId, false, 'Pedido recusado.')}>Recusar</button>
                    <button type="button" className="botao botao-pequeno botao-principal" disabled={ocupado} aria-label={`Aprovar ${p.nome}`} onClick={() => responder(p.pessoaId, true, `${p.nome} entrou na turma.`)}>Aprovar</button>
                  </div>
                </li>
              ))}
            </ul>
          </Papel>
        )}
        <Abas rotulo="Seções da turma" atual={atual} trocar={setAba} abas={[
          { id: 'eventos', nome: 'Eventos', conta: quantos },
          { id: 'pessoas', nome: 'Pessoas', conta: g.pessoas.length },
          ...(g.admin ? [{ id: 'dados' as const, nome: 'Dados e Pix' }] : []),
        ]} />

        {atual === 'eventos' && g.enquetes.length > 0 && (
          <Papel>
            <h2 className="mb-1 text-xl">Enquetes de data</h2>
            <ul className="divide-y divide-linha">
              {g.enquetes.map((x) => (
                <li key={x.token}><Link to={`/q/${x.token}`} state={{ app: true }} className="group flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                  <span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-semibold group-hover:text-caneta">{x.titulo}</span><span className="block text-lapis">{plural(x.votos, 'pessoa votou', 'pessoas votaram')}</span></span>
                  <Passo texto={x.escolhida ? `Vai ser ${diaCurto(x.escolhida)}` : x.encerrada ? 'Encerrada' : x.votei ? 'Você votou' : 'Vote nas datas'} urgente={!x.encerrada && !x.votei} />
                </Link></li>
              ))}
            </ul>
          </Papel>
        )}
        {atual === 'eventos' && (quantos
          ? (
            <div className="space-y-8">
              {abertos.length > 0 && <section><h2 className="mb-3 text-xl">Marcados</h2><TabelaMarcados rotulo="Eventos marcados" itens={abertos} geral /></section>}
              {g.campanhas.length > 0 && <section><h2 className="mb-3 text-xl">Jogos</h2><TabelaCampanhas itens={g.campanhas} /></section>}
              {passados.length > 0 && <section><h2 className="mb-3 text-xl">Já passaram</h2><TabelaMarcados rotulo="Eventos que já passaram" itens={passados} geral /></section>}
            </div>
          )
          : <Papel><p className="mb-4">Esta turma ainda não tem eventos. Marque o primeiro e compartilhe o link.</p>{novo}</Papel>)}

        {atual === 'pessoas' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl">Pessoas da turma</h2>
              {g.admin && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="botao botao-pequeno" onClick={() => { setAba('pessoas'); setIncluindo(true); }}><Plus size={18} aria-hidden /> Incluir contatos</button>
                  <button type="button" className="botao botao-pequeno botao-principal" disabled={ocupado} onClick={() => convidar()}><UserPlus size={18} aria-hidden /> Convidar</button>
                </div>
              )}
            </div>
            {g.admin && g.pessoas.length < 2 && <p className="nota"><strong>Incluir contatos</strong> serve para quem só vai participar, pelo link e sem conta. <strong>Convidar</strong> é para quem também quer ver a agenda e criar eventos.</p>}
            <Tabela rotulo="Pessoas da turma" itens={g.pessoas} chave={(p) => p.id} apagado={(p) => !p.ativo} colunas={[
              { titulo: 'Nome', classe: 'lg:w-[30%]', celular: 'max-lg:self-center', celula: (p) => <NomeLinha titulo={`${p.nome}${p.id === g.minhaPessoaId ? ' (você)' : ''}`} abaixo={[!p.ativo && !p.peloLink && 'Inativo', p.observacao].filter(Boolean).join('. ')} /> },
              { titulo: 'Papel', celular: 'max-lg:order-1 max-lg:col-span-2 max-lg:text-lapis', celula: (p) => (p.papel === 'admin' ? 'Administra' : p.temConta ? 'Membro' : p.peloLink ? 'De fora, entrou pelo link' : 'Convidado, sem conta') },
              ...(g.admin ? [{ titulo: 'Contato', celular: 'max-lg:order-1 max-lg:col-span-2', celula: (p: Pessoa) => (p.telefone || p.email) && <>{p.telefone && <span className="block whitespace-nowrap">{telefone(p.telefone)}</span>}{p.email && <span className="block text-lapis">{p.email}</span>}</> }] : []),
              ...(usuario.modulos.includes('aniversario') ? [{ titulo: 'Aniversário', celular: 'max-lg:order-1 max-lg:col-span-2 max-lg:text-lapis', celula: (p: Pessoa) => p.nascDia && p.nascMes && <><span className="lg:hidden">Aniversário em </span>{dataCurta(p)}</> }] : []),
              ...(g.admin ? [{ titulo: 'Participações', celular: false as const, celula: (p: Pessoa) => (p.boloes ?? 0) + (p.eventos ?? 0) }] : []),
              { titulo: 'Ações', acoes: true, classe: 'lg:text-right', celular: 'max-lg:col-start-2', celula: (p) => (g.admin ? <button type="button" className="botao botao-pequeno" onClick={() => setEditando(p)} aria-label={`Editar ${p.nome}`}>Editar</button>
                : p.id === g.minhaPessoaId && usuario.modulos.includes('aniversario') && <button type="button" className="botao botao-pequeno" onClick={() => setMeuNiver(true)}>{p.nascDia ? 'Mudar aniversário' : 'Informar aniversário'}</button>) },
            ]} />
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
              if (await confirmar({ titulo: 'Sair desta turma?', texto: `Você deixa de ver ${g.nome}. Para voltar, precisa de outro convite.`, acao: 'Sair da turma' })) void executar(async () => { await api('POST', `/api/pessoas/${g.minhaPessoaId}/desvincular`); await ir('/turmas'); }, 'Você saiu da turma.');
            }}>Sair da turma</button>
          </>
        )}

        {atual === 'dados' && g.admin && <FormTurma g={g} pronto={recarregar} />}
      </main>
      {incluindo && <IncluirPessoas turmaId={g.id} aoFechar={() => setIncluindo(false)} pronto={recarregar} />}
      {meuNiver && <Dialogo titulo="Seu aniversário" aoFechar={() => setMeuNiver(false)}><FormAniversario p={g.pessoas.find((p) => p.id === g.minhaPessoaId)!} pronto={async () => { await recarregar(); setMeuNiver(false); }} /></Dialogo>}
      {editando && <EditarPessoa comNiver={usuario.modulos.includes('aniversario')} g={g} p={editando} aoFechar={() => setEditando(null)} pronto={recarregar} convidar={() => convidar(editando)} />}
      {enquete === 'nova' && <NovaEnquete turmaId={g.id} aoFechar={() => setEnquete(null)} pronto={(e) => { setAba('eventos'); setEnquete(e); void recarregar(); }} />}
      {enquete && enquete !== 'nova' && <CompartilharEnquete {...enquete} aoFechar={() => setEnquete(null)} />}
      {convite && <LinkPronto titulo={convite.para ? `Convite para ${convite.para}` : 'Convite da turma'} aoFechar={() => setConvite(null)}
        texto={convite.para ? 'Vale uma vez, por 7 dias. Envie só para esta pessoa.' : 'Vale por 7 dias. Quem tiver o link pode entrar na turma.'}
        link={`${RAIZ}/convite/${convite.token}`} mensagem={`Bora? Entre na turma ${g.nome}:`} />}
    </>
  );
}

const dataCurta = (p: Pessoa) => `${String(p.nascDia).padStart(2, '0')}/${String(p.nascMes).padStart(2, '0')}`;

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function FormAniversario({ p, pronto }: { p: Pessoa; pronto: () => Promise<void> }) {
  const { ocupado, executar } = useAcao();
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const n = (c: string) => Number(f.get(c)) || null;
    void executar(async () => { await api('PUT', `/api/pessoas/${p.id}/aniversario`, { dia: n('dia'), mes: n('mes'), ano: n('ano') }); await pronto(); }, 'Aniversário salvo.');
  }
  return (
    <form onSubmit={enviar} className="space-y-3">
      <div className="grid grid-cols-[5rem_1fr_6.5rem] gap-3">
        <Campo rotulo="Dia"><input className="campo" type="number" name="dia" min={1} max={31} defaultValue={p.nascDia ?? ''} /></Campo>
        <Campo rotulo="Mês"><select className="campo" name="mes" defaultValue={p.nascMes ?? ''}><option value="">Nenhum</option>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></Campo>
        <Campo rotulo="Ano"><input className="campo" type="number" name="ano" min={1900} max={new Date().getFullYear()} defaultValue={p.nascAno ?? ''} placeholder="Opcional" /></Campo>
      </div>
      <p className="text-[0.9375rem] text-lapis">A turma vê o dia e o mês. O ano aparece só para a própria pessoa e quem administra.</p>
      <button className="botao" disabled={ocupado}>Salvar aniversário</button>
    </form>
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

function EditarPessoa({ g, p, aoFechar, pronto, convidar, comNiver }: { comNiver: boolean; g: DadosTurma; p: Pessoa; aoFechar: () => void; pronto: () => Promise<void>; convidar: () => void }) {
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
            if (await confirmar({ titulo: 'Retirar o acesso?', texto: `${p.nome} deixa de ver a turma. O contato e o histórico continuam. Os convites abertos são cancelados. Os links pessoais que a pessoa já recebeu continuam abrindo: troque-os em cada evento, se precisar.`, acao: 'Retirar acesso' })) void fazer('POST', '/desvincular', undefined, 'Acesso retirado.');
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
          {p.boloes === 0 && p.eventos === 0 && !p.temConta ? <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={() => void fazer('DELETE', '', undefined, 'Contato excluído.')}>Excluir contato</button> : <span />}
          <button className="botao botao-principal" disabled={ocupado}>Salvar contato</button>
        </div>
      </form>
      {comNiver && <div className="mt-5 border-t border-linha pt-5"><h3 className="mb-3 text-lg">Aniversário</h3><FormAniversario p={p} pronto={async () => { await pronto(); aoFechar(); }} /></div>}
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
      <form key={g.pix?.pixChave} onSubmit={enviar} className="space-y-6">
        <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
          <div className="space-y-4">
            <h2 className="text-xl">Dados da turma</h2>
            <Campo rotulo="Nome da turma"><input className="campo" name="nome" defaultValue={g.nome} maxLength={80} required /></Campo>
            <Campo rotulo="Descrição"><input className="campo" name="descricao" defaultValue={g.descricao} maxLength={300} /></Campo>
          </div>
          <div className="space-y-4">
            <h2 className="text-xl">Pix para receber as cotas</h2>
            <p className="text-lapis">O dinheiro vai direto para esta conta. O sistema só gera o código e registra o pagamento. A chave aparece apenas no link pessoal de cada participante.</p>
            <CamposPix pix={g.pix} />
          </div>
        </div>
        <div className="flex flex-wrap justify-between gap-2 pt-2">
          <button className="botao botao-principal" disabled={ocupado}>Salvar dados</button>
          {g.criador && !g.boloes.length && !g.eventos.length && !g.campanhas.length && <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={async () => {
            if (await confirmar({ titulo: 'Excluir esta turma?', texto: `${g.nome} e os contatos dela serão apagados.`, acao: 'Excluir turma' })) void executar(async () => { await api('DELETE', `/api/turmas/${g.id}`); await ir('/turmas'); }, 'Turma excluída.');
          }}>Excluir turma</button>}
        </div>
      </form>
    </Papel>
  );
}
