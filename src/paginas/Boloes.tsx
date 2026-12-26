import { ChevronRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { ResumoEvento } from '../../server/eventos.ts';
import type { LoteriaId } from '../../shared/loterias.ts';
import { useDados } from '../api.ts';
import { plural, reais } from '../formato.ts';
import { Abas, Carregando, Dialogo, Papel } from '../ui/base.tsx';
import { passoExtra } from '../ui/evento.tsx';
import { deBolao, quadroDe, TabelaMarcados, type CampanhaResumo } from '../ui/listas.tsx';
import { NomeLinha, Quadro, Tabela } from '../ui/tabela.tsx';
import { SemTurma, TopoModulo } from './Modulo.tsx';
import { CartaoResultado, type ItemResultado } from './Resultados.tsx';

export interface Resumo {
  id: string; titulo: string; loteria: LoteriaId; concurso: number | null; sorteioEm: string; pagarAte: string; valorCota: number;
  status: 'aberto' | 'fechado' | 'apurado' | 'cancelado'; premio: number | null; organizador: string | null; turmaId: string; turma: string;
  token: string; gere: boolean; meuToken: string | null; meuPagamento: 'pendente' | 'em_analise' | 'pago' | null; /** Valor das cotas a mais que pedi e ainda está sem comprovante. */ extra: number;
  pessoas: number; pagos: number; emAnalise: number | null; /** Pedidos de cotas a mais que esperam resposta. */ pedidos: number | null; cotasPagas: number; jogos: number;
}
export interface TurmaResumo { id: string; nome: string; descricao: string; papel: 'admin' | 'membro'; temPix: boolean; pessoas: number; boloes: number; pedidos: number }
export interface Aniversario { pessoaId: string; nome: string; turmaId: string; turma: string; data: string; faltam: number }
export interface DadosInicio { boloes: Resumo[]; eventos: ResumoEvento[]; campanhas: (CampanhaResumo & { turma: string })[]; aniversarios: Aniversario[]; turmas: TurmaResumo[] }

/** O que esta pessoa precisa fazer agora no bolão, como organizadora ou participante. */
export function proximoPasso(b: Resumo): { texto: string; urgente: boolean } {
  const passou = +new Date(b.sorteioEm) <= Date.now();
  if (!b.gere) {
    if (b.status === 'cancelado') return { texto: 'Cancelado', urgente: false };
    if (b.status === 'apurado') return { texto: b.premio === null ? 'Resultado conferido' : b.premio ? `Prêmio de ${reais(b.premio)}` : 'Encerrado, sem prêmio', urgente: false };
    if (!b.meuPagamento) return { texto: b.status === 'aberto' && !passou && +new Date(b.pagarAte) > Date.now() ? 'Toque para participar' : 'Você não está neste bolão', urgente: false };
    if (b.extra) return passoExtra(b.extra);
    if (b.meuPagamento === 'pago') return { texto: 'Sua parte está paga', urgente: false };
    if (b.status === 'fechado') return { texto: 'Você ficou fora', urgente: false };
    return b.meuPagamento === 'em_analise' ? { texto: 'Seu comprovante está em conferência', urgente: false } : { texto: 'Pague a sua parte', urgente: true };
  }
  if (b.status === 'cancelado') return { texto: 'Cancelado', urgente: false };
  if (b.status === 'apurado') return b.premio === null ? { texto: 'Informe se houve prêmio', urgente: true } : { texto: b.premio ? `Prêmio de ${reais(b.premio)}` : 'Encerrado, sem prêmio', urgente: false };
  if (b.status === 'fechado') return passou ? { texto: 'Registre o resultado', urgente: true } : { texto: 'Tudo pronto para o sorteio', urgente: false };
  if (b.emAnalise) return { texto: `Confira ${plural(b.emAnalise, 'comprovante', 'comprovantes')}`, urgente: true };
  if (b.pedidos) return { texto: `Responda ${plural(b.pedidos, 'pedido', 'pedidos')} de cotas`, urgente: true };
  if (!b.pessoas) return { texto: 'Compartilhe para começar', urgente: true };
  if (b.pagos < b.pessoas) return { texto: `Falta receber de ${plural(b.pessoas - b.pagos, 'pessoa', 'pessoas')}`, urgente: false };
  if (!b.jogos) return { texto: 'Registre os jogos', urgente: true };
  return { texto: 'Pronto para fechar', urgente: true };
}

export const emAndamento = (b: Resumo) => b.status === 'aberto' || b.status === 'fechado' || (b.status === 'apurado' && b.premio === null);

/** Escolhe a turma do novo evento. Com uma só, vai direto ao formulário. */
export function BotaoNovo({ turmas, texto, destino }: { turmas: TurmaResumo[]; texto: string; destino: string }) {
  const [aberto, setAberto] = useState(false);
  const rotulo = <><Plus size={18} aria-hidden /> {texto}</>;
  if (turmas.length === 1) return <Link to={`/turmas/${turmas[0]!.id}/${destino}`} className="botao botao-principal">{rotulo}</Link>;
  return (
    <>
      <button type="button" className="botao botao-principal" onClick={() => setAberto(true)}>{rotulo}</button>
      {aberto && (
        <Dialogo titulo="Em qual turma?" aoFechar={() => setAberto(false)}>
          <ul className="space-y-2">{turmas.map((t) => <li key={t.id}><Link to={`/turmas/${t.id}/${destino}`} className="botao w-full justify-between">{t.nome}<ChevronRight size={18} aria-hidden /></Link></li>)}</ul>
        </Dialogo>
      )}
    </>
  );
}

/** Módulo Bolões: todos os bolões das turmas e os resultados das loterias. */
export function Boloes() {
  const { dados, erro, recarregar } = useDados<DadosInicio>('/api/inicio');
  const [aba, setAba] = useState<'abertos' | 'encerrados'>('abertos');
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  const itens = dados.boloes.map(deBolao);
  const abertos = itens.filter((b) => b.ativo);
  const encerrados = itens.filter((b) => !b.ativo).reverse();
  const varias = dados.turmas.length > 1;
  const { proximo, urgentes } = quadroDe(itens);
  const premios = dados.boloes.reduce((t, b) => t + (b.premio ?? 0), 0);
  return (
    <main className="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:py-8">
      <TopoModulo modulo="boloes">{dados.turmas.length > 0 && <BotaoNovo turmas={dados.turmas} texto="Novo bolão" destino="novo-bolao" />}</TopoModulo>
      {!dados.turmas.length ? <SemTurma /> : (
        <>
          <Quadro itens={[{ ...proximo, nome: 'Próximo sorteio' }, urgentes, { nome: 'Prêmios da turma', valor: premios ? reais(premios) : 'Nenhum ainda' }]} />
          <Abas rotulo="Seções de Bolões" atual={aba} trocar={setAba} abas={[{ id: 'abertos', nome: 'Em andamento', conta: abertos.length }, { id: 'encerrados', nome: 'Encerrados', conta: encerrados.length }]} />
          {aba === 'abertos'
            ? abertos.length ? <TabelaMarcados rotulo="Bolões em andamento" itens={abertos} comTurma={varias} boloes /> : <Papel><p>Nenhum bolão em andamento. Crie um novo para gerar o Pix e o link de cada pessoa.</p></Papel>
            : encerrados.length ? <TabelaMarcados rotulo="Bolões encerrados" itens={encerrados} comTurma={varias} boloes /> : <Papel><p>Nenhum bolão encerrado.</p></Papel>}
        </>
      )}
      <ContaPorAno />
      <div className="pt-5"><UltimosResultados /></div>
    </main>
  );
}

/** O que a pessoa pagou e recebeu, somando todas as turmas dela. */
function ContaPorAno() {
  const { dados } = useDados<{ anos: { ano: number; boloes: number; pago: number; recebido: number; aReceber: number }[] }>('/api/boloes/conta');
  if (!dados?.anos.length) return null;
  return (
    <section className="pt-5">
      <h2 className="text-2xl">Sua conta por ano</h2>
      <p className="mt-1 mb-4 text-lapis">As cotas que você pagou e a sua parte dos prêmios. Só você vê.</p>
      <Tabela rotulo="Sua conta nos bolões, por ano" itens={dados.anos} chave={(a) => String(a.ano)} colunas={[
        { titulo: 'Ano', celula: (a) => <NomeLinha titulo={String(a.ano)} abaixo={plural(a.boloes, 'bolão', 'bolões')} /> },
        { titulo: 'Você pagou', celula: (a) => reais(a.pago) },
        { titulo: 'Você recebeu', celula: (a) => reais(a.recebido) },
        { titulo: 'A receber', celula: (a) => a.aReceber > 0 && reais(a.aReceber) },
        { titulo: 'Saldo', celula: (a) => <strong>{reais(a.recebido - a.pago)}</strong> },
      ]} />
    </section>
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
