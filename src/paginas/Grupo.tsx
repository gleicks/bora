import { ArrowLeft, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { TIPOS_PIX } from '../../shared/pix.ts';
import { api, useDados } from '../api.ts';
import { plural, telefone } from '../formato.ts';
import { Abas, Campo, Carregando, Dialogo, Papel, useAcao, useConfirmar } from '../ui/base.tsx';
import { LinhaBolao, type Resumo } from './Painel.tsx';

interface Pessoa { id: string; nome: string; telefone: string; email: string; observacao: string; ativo: boolean; boloes: number }
export interface DadosGrupo {
  id: string; nome: string; descricao: string; pixTipo: string; pixChave: string; pixTitular: string; pixCidade: string;
  pessoas: Pessoa[]; boloes: Resumo[];
}
type Aba = 'boloes' | 'pessoas' | 'dados';

export function Grupo() {
  const { id } = useParams();
  const { dados: g, erro, recarregar } = useDados<DadosGrupo>(`/api/grupos/${id}`);
  const [aba, setAba] = useState<Aba | null>(null);
  const [editando, setEditando] = useState<Pessoa | null>(null);
  const [incluindo, setIncluindo] = useState(false);
  if (!g) return <Carregando erro={erro} tentar={recarregar} />;
  // Em um grupo novo, o primeiro passo é cadastrar as pessoas.
  const atual = aba ?? (g.pessoas.length ? 'boloes' : 'pessoas');
  const novo = <Link to={`/grupos/${g.id}/novo-bolao`} className="botao botao-principal"><Plus size={18} aria-hidden /> Novo bolão</Link>;
  return (
    <>
      <main className="mx-auto max-w-5xl space-y-5 px-4 pt-3 pb-8">
        <div>
          <Link to="/" className="mb-2 inline-flex min-h-11 items-center gap-2 font-semibold text-lapis hover:text-tinta"><ArrowLeft size={20} aria-hidden /> Início</Link>
          <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-3xl [overflow-wrap:anywhere]">{g.nome}</h1>{g.boloes.length > 0 && novo}</div>
          {g.descricao && <p className="mt-1 max-w-prose text-lapis">{g.descricao}</p>}
        </div>
        <Abas rotulo="Seções do grupo" atual={atual} trocar={setAba} abas={[
          { id: 'boloes', nome: 'Bolões', conta: g.boloes.length },
          { id: 'pessoas', nome: 'Pessoas', conta: g.pessoas.length },
          { id: 'dados', nome: 'Dados e Pix' },
        ]} />

        {atual === 'boloes' && (g.boloes.length
          ? <div className="space-y-3">{g.boloes.map((b) => <LinhaBolao key={b.id} b={b} />)}</div>
          : <Papel><p className="mb-4">Este grupo ainda não tem bolões. Abra o primeiro e os participantes ativos já entram nele.</p>{novo}</Papel>)}

        {atual === 'pessoas' && (
          <Papel>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl">Pessoas do grupo</h2>
              <button type="button" className="botao botao-pequeno" onClick={() => { setAba('pessoas'); setIncluindo(true); }}><Plus size={18} aria-hidden /> Incluir pessoas</button>
            </div>
            {g.pessoas.length === 0 && <p className="text-lapis">Inclua a turma de uma vez: um nome por linha, com o telefone ao lado se quiser cobrar pelo WhatsApp.</p>}
            <ul className="divide-y divide-linha">
              {g.pessoas.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{p.nome}{!p.ativo && <span className="font-normal text-lapis"> (inativo)</span>}</p>
                    <p className="text-lapis [overflow-wrap:anywhere]">{p.telefone ? telefone(p.telefone) : 'Sem telefone'}{p.email && `, ${p.email}`}{p.boloes > 0 && `, ${plural(p.boloes, 'bolão', 'bolões')}`}</p>
                    {p.observacao && <p className="text-[0.9375rem]">{p.observacao}</p>}
                  </div>
                  <button type="button" className="botao botao-pequeno" onClick={() => setEditando(p)} aria-label={`Editar ${p.nome}`}>Editar</button>
                </li>
              ))}
            </ul>
          </Papel>
        )}

        {atual === 'dados' && <FormGrupo g={g} pronto={recarregar} />}
      </main>
      {incluindo && <IncluirPessoas grupoId={g.id} aoFechar={() => setIncluindo(false)} pronto={recarregar} />}
      {editando && <EditarPessoa p={editando} aoFechar={() => setEditando(null)} pronto={recarregar} />}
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

function IncluirPessoas({ grupoId, aoFechar, pronto }: { grupoId: string; aoFechar: () => void; pronto: () => Promise<void> }) {
  const [texto, setTexto] = useState('');
  const { ocupado, executar } = useAcao();
  const pessoas = lerPessoas(texto);
  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (await executar(async () => { await api('POST', `/api/grupos/${grupoId}/pessoas`, { pessoas }); await pronto(); }, `${plural(pessoas.length, 'pessoa incluída', 'pessoas incluídas')}.`)) aoFechar();
  }
  return (
    <Dialogo titulo="Incluir pessoas" aoFechar={aoFechar}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo rotulo="Uma pessoa por linha" dica="O telefone é opcional e serve para abrir a conversa no WhatsApp. Só você vê os contatos.">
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

function EditarPessoa({ p, aoFechar, pronto }: { p: Pessoa; aoFechar: () => void; pronto: () => Promise<void> }) {
  const { ocupado, executar } = useAcao();
  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const corpo = { nome: f.get('nome'), telefone: f.get('telefone'), email: f.get('email'), observacao: f.get('observacao'), ativo: f.get('ativo') === 'on' };
    if (await executar(async () => { await api('PUT', `/api/pessoas/${p.id}`, corpo); await pronto(); }, 'Contato salvo.')) aoFechar();
  }
  return (
    <Dialogo titulo="Editar contato" aoFechar={aoFechar}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo rotulo="Nome"><input className="campo" name="nome" defaultValue={p.nome} maxLength={100} required /></Campo>
        <Campo rotulo="WhatsApp" dica="Com DDD."><input className="campo" name="telefone" type="tel" defaultValue={telefone(p.telefone)} /></Campo>
        <Campo rotulo="E-mail"><input className="campo" name="email" type="email" defaultValue={p.email} /></Campo>
        <Campo rotulo="Observação"><input className="campo" name="observacao" defaultValue={p.observacao} maxLength={500} /></Campo>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="ativo" defaultChecked={p.ativo} className="size-5 accent-caneta" /> Entra nos próximos bolões</label>
        <div className="flex justify-between gap-2">
          {p.boloes === 0 ? <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={async () => { if (await executar(async () => { await api('DELETE', `/api/pessoas/${p.id}`); await pronto(); }, 'Contato excluído.')) aoFechar(); }}>Excluir contato</button> : <span />}
          <button className="botao botao-principal" disabled={ocupado}>Salvar contato</button>
        </div>
      </form>
    </Dialogo>
  );
}

function FormGrupo({ g, pronto }: { g: DadosGrupo; pronto: () => Promise<void> }) {
  const ir = useNavigate();
  const confirmar = useConfirmar();
  const { ocupado, executar } = useAcao();
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const corpo = Object.fromEntries(new FormData(e.currentTarget));
    void executar(async () => { await api('PUT', `/api/grupos/${g.id}`, corpo); await pronto(); }, 'Dados do grupo salvos.');
  }
  return (
    <Papel>
      <form key={g.pixChave} onSubmit={enviar} className="max-w-xl space-y-4">
        <h2 className="text-xl">Dados do grupo</h2>
        <Campo rotulo="Nome do grupo"><input className="campo" name="nome" defaultValue={g.nome} maxLength={80} required /></Campo>
        <Campo rotulo="Descrição"><input className="campo" name="descricao" defaultValue={g.descricao} maxLength={300} /></Campo>
        <h2 className="pt-3 text-xl">Pix para receber as cotas</h2>
        <p className="text-lapis">O dinheiro vai direto para esta conta. O sistema só gera o código e registra o pagamento. A chave aparece apenas no link pessoal de cada participante.</p>
        <div className="grid gap-4 sm:grid-cols-[11rem_1fr]">
          <Campo rotulo="Tipo de chave">
            <select className="campo" name="pixTipo" defaultValue={g.pixTipo}><option value="">Sem Pix</option>{TIPOS_PIX.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}</select>
          </Campo>
          <Campo rotulo="Chave"><input className="campo" name="pixChave" defaultValue={g.pixChave} maxLength={100} /></Campo>
        </div>
        <Campo rotulo="Titular da conta" dica="Como aparece no banco, para os amigos conferirem antes de pagar."><input className="campo" name="pixTitular" defaultValue={g.pixTitular} maxLength={80} /></Campo>
        <Campo rotulo="Cidade do titular"><input className="campo" name="pixCidade" defaultValue={g.pixCidade} maxLength={60} /></Campo>
        <div className="flex flex-wrap justify-between gap-2 pt-2">
          <button className="botao botao-principal" disabled={ocupado}>Salvar dados</button>
          {g.boloes.length === 0 && <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={async () => {
            if (await confirmar({ titulo: 'Excluir este grupo?', texto: `${g.nome} e os contatos dele serão apagados.`, acao: 'Excluir grupo' })) void executar(async () => { await api('DELETE', `/api/grupos/${g.id}`); await ir('/'); }, 'Grupo excluído.');
          }}>Excluir grupo</button>}
        </div>
      </form>
    </Papel>
  );
}
