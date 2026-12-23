import { ChevronRight, CircleAlert, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { LOTERIAS, type LoteriaId } from '../../shared/loterias.ts';
import { useDados } from '../api.ts';
import { diaHora, falta, plural, reais } from '../formato.ts';
import { Carregando, Dialogo, Papel } from '../ui/base.tsx';
import { Trevo } from '../ui/marca.tsx';
import { CartaoResultado, type ItemResultado } from './Resultados.tsx';

export interface Resumo {
  id: string; titulo: string; loteria: LoteriaId; concurso: number | null; sorteioEm: string; pagarAte: string; valorCota: number;
  status: 'aberto' | 'fechado' | 'apurado' | 'cancelado'; premio: number | null; turmaId: string; turma: string;
  token: string; gere: boolean; meuToken: string | null; meuPagamento: 'pendente' | 'em_analise' | 'pago' | null;
  pessoas: number; pagos: number; emAnalise: number | null; cotasPagas: number; jogos: number;
}
export interface TurmaResumo { id: string; nome: string; descricao: string; papel: 'admin' | 'membro'; temPix: boolean; pessoas: number; boloes: number }
export interface DadosInicio { boloes: Resumo[]; turmas: TurmaResumo[] }

/** O que esta pessoa precisa fazer agora no bolão, como organizadora ou participante. */
export function proximoPasso(b: Resumo): { texto: string; urgente: boolean } {
  const passou = +new Date(b.sorteioEm) <= Date.now();
  if (!b.gere) {
    if (b.status === 'cancelado') return { texto: 'Cancelado', urgente: false };
    if (b.status === 'apurado') return { texto: b.premio === null ? 'Resultado conferido' : b.premio ? `Prêmio de ${reais(b.premio)}` : 'Encerrado, sem prêmio', urgente: false };
    if (!b.meuPagamento) return { texto: 'Você não está neste bolão', urgente: false };
    if (b.meuPagamento === 'pago') return { texto: 'Sua parte está paga', urgente: false };
    if (b.status === 'fechado') return { texto: 'Você ficou fora', urgente: false };
    return b.meuPagamento === 'em_analise' ? { texto: 'Seu comprovante está em conferência', urgente: false } : { texto: 'Pague a sua parte', urgente: true };
  }
  if (b.status === 'cancelado') return { texto: 'Cancelado', urgente: false };
  if (b.status === 'apurado') return b.premio === null ? { texto: 'Informe se houve prêmio', urgente: true } : { texto: b.premio ? `Prêmio de ${reais(b.premio)}` : 'Encerrado, sem prêmio', urgente: false };
  if (b.status === 'fechado') return passou ? { texto: 'Registre o resultado', urgente: true } : { texto: 'Tudo pronto para o sorteio', urgente: false };
  if (b.emAnalise) return { texto: `Confira ${plural(b.emAnalise, 'comprovante', 'comprovantes')}`, urgente: true };
  if (!b.pessoas) return { texto: 'Inclua os participantes', urgente: true };
  if (b.pagos < b.pessoas) return { texto: `Falta receber de ${plural(b.pessoas - b.pagos, 'pessoa', 'pessoas')}`, urgente: false };
  if (!b.jogos) return { texto: 'Registre os jogos', urgente: true };
  return { texto: 'Pronto para fechar', urgente: true };
}

export function LinhaBolao({ b, comTurma }: { b: Resumo; comTurma?: boolean }) {
  const l = LOTERIAS[b.loteria];
  const passo = proximoPasso(b);
  const ativo = b.status === 'aberto' || b.status === 'fechado';
  return (
    <Link to={b.gere ? `/boloes/${b.id}` : b.meuToken ? `/p/${b.meuToken}` : `/b/${b.token}`} state={{ app: true }} className="group flex items-stretch overflow-hidden rounded-2xl border border-linha bg-papel transition-colors hover:border-caneta">
      <span className="flex w-24 shrink-0 flex-col items-center justify-center gap-1.5 p-2 text-center text-sm leading-tight font-semibold sm:w-32" style={{ background: l.cor, color: l.corTexto }}>
        <Trevo loteria={b.loteria} tamanho={40} fundo={l.cor} />
        <span>{l.nome}{b.concurso && <span className="block font-medium">{b.concurso}</span>}</span>
      </span>
      <span className="grid min-w-0 flex-1 gap-x-8 gap-y-3 p-4 sm:grid-cols-[1fr_15rem] sm:items-center sm:p-5">
        <span className="min-w-0">
          <span className="block text-lg leading-tight font-bold [overflow-wrap:anywhere] group-hover:text-caneta">{b.titulo}</span>
          <span className="mt-0.5 block text-lapis">{comTurma && `${b.turma}. `}{diaHora(b.sorteioEm)}{ativo && `, ${falta(b.sorteioEm)}`}</span>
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

export const emAndamento = (b: Resumo) => b.status === 'aberto' || b.status === 'fechado' || (b.status === 'apurado' && b.premio === null);

/** Escolhe a turma do novo evento. Com uma só, vai direto ao formulário. */
export function BotaoNovo({ turmas, texto }: { turmas: TurmaResumo[]; texto: string }) {
  const [aberto, setAberto] = useState(false);
  const rotulo = <><Plus size={18} aria-hidden /> {texto}</>;
  if (turmas.length === 1) return <Link to={`/turmas/${turmas[0]!.id}/novo-bolao`} className="botao botao-principal">{rotulo}</Link>;
  return (
    <>
      <button type="button" className="botao botao-principal" onClick={() => setAberto(true)}>{rotulo}</button>
      {aberto && (
        <Dialogo titulo="Novo bolão em qual turma?" aoFechar={() => setAberto(false)}>
          <ul className="space-y-2">{turmas.map((t) => <li key={t.id}><Link to={`/turmas/${t.id}/novo-bolao`} className="botao w-full justify-between">{t.nome}<ChevronRight size={18} aria-hidden /></Link></li>)}</ul>
        </Dialogo>
      )}
    </>
  );
}

/** Módulo Bolões: todos os bolões das turmas e os resultados das loterias. */
export function Boloes() {
  const { dados, erro, recarregar } = useDados<DadosInicio>('/api/inicio');
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  const abertos = dados.boloes.filter(emAndamento);
  const encerrados = dados.boloes.filter((b) => !emAndamento(b)).reverse();
  const varias = dados.turmas.length > 1;
  return (
    <main className="mx-auto max-w-5xl space-y-12 px-4 py-8">
      <section>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl">Bolões</h1>
          {dados.turmas.length > 0 && <BotaoNovo turmas={dados.turmas} texto="Novo bolão" />}
        </div>
        {abertos.length ? <div className="space-y-3">{abertos.map((b) => <LinhaBolao key={b.id} b={b} comTurma={varias} />)}</div>
          : <Papel><p>Nenhum bolão em andamento. Crie um novo para gerar o Pix e o link de cada pessoa.</p></Papel>}
      </section>
      <UltimosResultados />
      {encerrados.length > 0 && (
        <section>
          <h2 className="mb-4 text-2xl">Bolões encerrados</h2>
          <div className="space-y-3">{encerrados.map((b) => <LinhaBolao key={b.id} b={b} comTurma={varias} />)}</div>
        </section>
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
