import { ChevronRight, CircleAlert, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { LOTERIAS, type LoteriaId } from '../../shared/loterias.ts';
import { api, useDados } from '../api.ts';
import { diaHora, falta, plural, reais } from '../formato.ts';
import { Campo, Carregando, Dialogo, Papel, useAcao } from '../ui/base.tsx';
import { Trevo } from '../ui/marca.tsx';
import { CartaoResultado, type ItemResultado } from './Resultados.tsx';

export interface Resumo {
  id: string; titulo: string; loteria: LoteriaId; concurso: number | null; sorteioEm: string; pagarAte: string; valorCota: number;
  status: 'aberto' | 'fechado' | 'apurado' | 'cancelado'; premio: number | null; grupoId: string; grupo: string;
  pessoas: number; pagos: number; emAnalise: number; cotasPagas: number; jogos: number;
}
interface GrupoResumo { id: string; nome: string; descricao: string; temPix: boolean; pessoas: number; boloes: number }

/** O que o organizador precisa fazer agora neste bolão. */
function proximoPasso(b: Resumo): { texto: string; urgente: boolean } {
  const passou = +new Date(b.sorteioEm) <= Date.now();
  if (b.status === 'cancelado') return { texto: 'Cancelado', urgente: false };
  if (b.status === 'apurado') return b.premio === null ? { texto: 'Informe se houve prêmio', urgente: true } : { texto: b.premio ? `Prêmio de ${reais(b.premio)}` : 'Encerrado, sem prêmio', urgente: false };
  if (b.status === 'fechado') return passou ? { texto: 'Registre o resultado', urgente: true } : { texto: 'Tudo pronto para o sorteio', urgente: false };
  if (b.emAnalise) return { texto: `Confira ${plural(b.emAnalise, 'comprovante', 'comprovantes')}`, urgente: true };
  if (!b.pessoas) return { texto: 'Inclua os participantes', urgente: true };
  if (b.pagos < b.pessoas) return { texto: `Falta receber de ${plural(b.pessoas - b.pagos, 'pessoa', 'pessoas')}`, urgente: false };
  if (!b.jogos) return { texto: 'Registre os jogos', urgente: true };
  return { texto: 'Pronto para fechar', urgente: true };
}

export function LinhaBolao({ b, comGrupo }: { b: Resumo; comGrupo?: boolean }) {
  const l = LOTERIAS[b.loteria];
  const passo = proximoPasso(b);
  const ativo = b.status === 'aberto' || b.status === 'fechado';
  return (
    <Link to={`/boloes/${b.id}`} className="group flex items-stretch overflow-hidden rounded-2xl border border-linha bg-papel transition-colors hover:border-caneta">
      <span className="flex w-24 shrink-0 flex-col items-center justify-center gap-1.5 p-2 text-center text-sm leading-tight font-semibold sm:w-32" style={{ background: l.cor, color: l.corTexto }}>
        <Trevo loteria={b.loteria} tamanho={40} fundo={l.cor} />
        <span>{l.nome}{b.concurso && <span className="block font-medium">{b.concurso}</span>}</span>
      </span>
      <span className="grid min-w-0 flex-1 gap-x-8 gap-y-3 p-4 sm:grid-cols-[1fr_15rem] sm:items-center sm:p-5">
        <span className="min-w-0">
          <span className="block text-lg leading-tight font-bold [overflow-wrap:anywhere] group-hover:text-caneta">{b.titulo}</span>
          <span className="mt-0.5 block text-lapis">{comGrupo && `${b.grupo}. `}{diaHora(b.sorteioEm)}{ativo && `, ${falta(b.sorteioEm)}`}</span>
          <span className={`mt-2 inline-flex items-center gap-1.5 text-[0.9375rem] font-semibold ${passo.urgente ? 'rounded-full bg-analise-claro px-3 py-1 text-analise' : 'text-tinta'}`}>{passo.urgente && <CircleAlert size={16} aria-hidden />}{passo.texto}</span>
        </span>
        {b.status !== 'cancelado' && (
          <span>
            <span className="flex items-baseline justify-between gap-3"><span className="text-[0.9375rem] text-lapis">{b.pagos} de {b.pessoas} pagaram</span><strong>{reais(b.cotasPagas * b.valorCota)}</strong></span>
            <span aria-hidden className="mt-1.5 block h-2 overflow-hidden rounded-full bg-[#e3e9f1]"><span className="block h-full rounded-full bg-pago" style={{ width: `${b.pessoas ? (100 * b.pagos) / b.pessoas : 0}%` }} /></span>
          </span>
        )}
      </span>
    </Link>
  );
}

export function Painel() {
  const { dados, erro, recarregar } = useDados<{ boloes: Resumo[]; grupos: GrupoResumo[] }>('/api/painel');
  const [criando, setCriando] = useState(false);
  const [escolhendo, setEscolhendo] = useState(false);
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  const { grupos } = dados;
  const abertos = dados.boloes.filter((b) => b.status === 'aberto' || b.status === 'fechado' || (b.status === 'apurado' && b.premio === null));
  const encerrados = dados.boloes.filter((b) => !abertos.includes(b)).reverse();
  const novo = <><Plus size={18} aria-hidden /> Novo bolão</>;
  return (
    <main className="mx-auto max-w-5xl space-y-12 px-4 py-8">
      {grupos.length === 0 ? (
        <Papel className="py-12 text-center">
          <div aria-hidden className="mb-5 flex justify-center gap-3">{(['megasena', 'lotofacil', 'quina'] as const).map((id) => <span key={id} style={{ color: LOTERIAS[id].cor }}><Trevo loteria={id} tamanho={48} /></span>)}</div>
          <h1 className="text-2xl">Comece criando o grupo da turma</h1>
          <p className="mx-auto mt-2 mb-6 max-w-md text-lapis">O grupo guarda os contatos e a chave Pix. Depois é só abrir um bolão e mandar o link para os amigos.</p>
          <button type="button" className="botao botao-principal" onClick={() => setCriando(true)}><Plus size={18} aria-hidden /> Criar grupo</button>
        </Papel>
      ) : (
        <section>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-3xl">Seus bolões</h1>
            {grupos.length === 1 ? <Link to={`/grupos/${grupos[0]!.id}/novo-bolao`} className="botao botao-principal">{novo}</Link>
              : <button type="button" className="botao botao-principal" onClick={() => setEscolhendo(true)}>{novo}</button>}
          </div>
          {abertos.length ? <div className="space-y-3">{abertos.map((b) => <LinhaBolao key={b.id} b={b} comGrupo={grupos.length > 1} />)}</div>
            : <Papel><p>Nenhum bolão em andamento. Crie um novo para gerar o Pix e o link de cada pessoa.</p></Papel>}
        </section>
      )}
      <UltimosResultados />
      {grupos.length > 0 && (
        <section>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-2xl">Grupos</h2>
            <button type="button" className="botao botao-pequeno" onClick={() => setCriando(true)}><Plus size={18} aria-hidden /> Criar grupo</button>
          </div>
          <Papel className="py-1! sm:py-1!">
            <ul className="divide-y divide-linha">
              {grupos.map((g) => (
                <li key={g.id}>
                  <Link to={`/grupos/${g.id}`} className="group flex items-center justify-between gap-3 py-4">
                    <span><span className="block text-lg leading-tight font-bold group-hover:text-caneta">{g.nome}</span>
                      <span className="text-lapis">{plural(g.pessoas, 'pessoa', 'pessoas')}, {plural(g.boloes, 'bolão', 'bolões')}{!g.temPix && ', sem chave Pix'}</span></span>
                    <ChevronRight className="shrink-0 text-lapis" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </Papel>
        </section>
      )}
      {encerrados.length > 0 && (
        <section>
          <h2 className="mb-4 text-2xl">Bolões encerrados</h2>
          <div className="space-y-3">{encerrados.map((b) => <LinhaBolao key={b.id} b={b} comGrupo={grupos.length > 1} />)}</div>
        </section>
      )}
      {criando && <CriarGrupo aoFechar={() => setCriando(false)} />}
      {escolhendo && (
        <Dialogo titulo="Novo bolão em qual grupo?" aoFechar={() => setEscolhendo(false)}>
          <ul className="space-y-2">{grupos.map((g) => <li key={g.id}><Link to={`/grupos/${g.id}/novo-bolao`} className="botao w-full justify-between">{g.nome}<ChevronRight size={18} aria-hidden /></Link></li>)}</ul>
        </Dialogo>
      )}
    </main>
  );
}

/** Carrega à parte: se as fontes de resultado demorarem, os bolões já estão na tela. */
function UltimosResultados() {
  const { dados, erro } = useDados<ItemResultado[]>('/api/loterias');
  if (erro && !dados) return null;
  const destaque = dados?.filter((i) => i.loteria === 'megasena' || i.loteria === 'lotofacil');
  return (
    <section aria-busy={!dados}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-2xl">Últimos resultados</h2>
        <Link to="/resultados" className="link inline-flex min-h-11 items-center">Ver todos</Link>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {destaque ? destaque.map((i) => <CartaoResultado key={i.loteria} {...i} />) : <><div className="esqueleto h-52" /><div className="esqueleto h-52" /></>}
      </div>
    </section>
  );
}

function CriarGrupo({ aoFechar }: { aoFechar: () => void }) {
  const ir = useNavigate();
  const { ocupado, executar } = useAcao();
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void executar(async () => {
      const g = await api('POST', '/api/grupos', { nome: f.get('nome'), descricao: f.get('descricao') });
      await ir(`/grupos/${g.id}`);
    }, 'Grupo criado.');
  }
  return (
    <Dialogo titulo="Criar grupo" aoFechar={aoFechar}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo rotulo="Nome do grupo" dica="Aparece para os amigos na página do bolão."><input className="campo" name="nome" maxLength={80} required data-foco /></Campo>
        <Campo rotulo="Descrição (opcional)"><input className="campo" name="descricao" maxLength={300} /></Campo>
        <button className="botao botao-principal w-full" disabled={ocupado}>Criar grupo</button>
      </form>
    </Dialogo>
  );
}
