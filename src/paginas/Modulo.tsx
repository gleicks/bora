import { Cake } from 'lucide-react';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { IDS_JOGOS, JOGOS, novoJogo, type Jogo } from '../../shared/jogos.ts';
import { EVENTOS, INFO_MODULOS, type Modulo } from '../../shared/modulos.ts';
import { ErroApi, useDados } from '../api.ts';
import { diaDe, plural } from '../formato.ts';
import { Abas, Carregando, Papel } from '../ui/base.tsx';
import { ICONES_JOGOS, ICONES_MODULOS } from '../ui/evento.tsx';
import { deEvento, quadroDe, TabelaCampanhas, TabelaMarcados } from '../ui/listas.tsx';
import { IconeLinha, NomeLinha, Quadro, Tabela } from '../ui/tabela.tsx';
import { useUsuario } from './Area.tsx';
import { BotaoNovo, type Aniversario, type DadosInicio } from './Boloes.tsx';

/** Título do módulo com o ícone dele e os botões de criar. */
export function TopoModulo({ modulo, children }: { modulo: Modulo; children?: ReactNode }) {
  const info = INFO_MODULOS.find((m) => m.id === modulo)!;
  const Icone = ICONES_MODULOS[modulo];
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex items-center gap-3 text-3xl"><IconeLinha cor={info.tipos[0] ? EVENTOS[info.tipos[0]].cor : '#0b51ab'}><Icone size={22} aria-hidden /></IconeLinha>{info.nome}</h1>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
export const SemTurma = () => <Papel><p>Os eventos ficam dentro de uma turma, e você ainda não está em nenhuma. <Link className="link" to="/turmas">Ir para Turmas</Link></p></Papel>;

type Aba = 'marcados' | 'campanhas' | 'aniversarios' | 'passados';

/** Tudo de um módulo, somando as turmas da pessoa. Bolões tem página própria. */
export function PaginaModulo() {
  const { modulo } = useParams();
  // O nome do módulo Games até a versão 0.0.2, que ainda pode estar em favoritos.
  if (modulo === 'rpg') return <Navigate to="/modulos/games?jogo=rpg" replace />;
  // Trocar de módulo pelo cabeçalho volta para a primeira aba.
  return <Conteudo key={modulo} modulo={modulo} />;
}

function Conteudo({ modulo }: { modulo: string | undefined }) {
  const { usuario } = useUsuario();
  const { dados, erro, recarregar } = useDados<DadosInicio>('/api/inicio');
  const [aba, setAba] = useState<Aba>('marcados');
  const [busca, setBusca] = useSearchParams();
  const info = INFO_MODULOS.find((m) => m.id === modulo && m.tipos.length > 0 && usuario.modulos.includes(m.id));
  if (!info) return <Carregando erro={new ErroApi('Este módulo não existe ou está desligado neste servidor.', 404)} />;
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  const varias = dados.turmas.length > 1;
  const games = info.id === 'games';
  /** Jogo escolhido no topo do módulo. Fica no endereço, para voltar e atualizar sem perder. */
  const pedido = busca.get('jogo') as Jogo;
  const jogo = games && IDS_JOGOS.includes(pedido) ? pedido : null;
  const itens = dados.eventos.filter((e) => info.tipos.includes(e.modulo) && (!jogo || e.jogo === jogo)).map(deEvento);
  const grupos = dados.campanhas.filter((k) => !jogo || k.jogo === jogo);
  const marcados = itens.filter((m) => m.ativo);
  const passados = itens.filter((m) => !m.ativo).reverse();
  const niver = info.id === 'aniversario';
  const { proximo, urgentes } = quadroDe(itens);
  const abas: { id: Aba; nome: string; conta: number }[] = [
    { id: 'marcados', nome: games ? 'Próximas datas' : 'Marcados', conta: marcados.length },
    ...(games ? [{ id: 'campanhas' as const, nome: 'Campanhas e grupos', conta: grupos.length }] : []),
    ...(niver ? [{ id: 'aniversarios' as const, nome: 'Próximos aniversários', conta: dados.aniversarios.length }] : []),
    ...(games ? [] : [{ id: 'passados' as const, nome: 'Já passaram', conta: passados.length }]),
  ];
  return (
    <main className="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:py-8">
      <TopoModulo modulo={info.id}>{dados.turmas.length > 0 && info.tipos.map((t) => <BotaoNovo key={t} turmas={dados.turmas} texto={jogo ? novoJogo(jogo) : EVENTOS[t].novo} destino={`novo/${t}${jogo ? `?jogo=${jogo}` : ''}`} />)}</TopoModulo>
      {games && <EscolherJogo atual={jogo} trocar={(j) => setBusca(j ? { jogo: j } : {}, { replace: true })} />}
      {!dados.turmas.length ? <SemTurma /> : (
        <>
          <Quadro itens={[
            proximo, urgentes,
            games ? { nome: 'Jogos ativos', valor: grupos.filter((k) => k.status === 'ativa').length }
              : niver ? { nome: 'Próximo aniversário', valor: dados.aniversarios[0]?.nome ?? 'Nenhum em 30 dias', detalhe: dados.aniversarios[0] && quando(dados.aniversarios[0]) }
                : { nome: 'Já realizados', valor: passados.filter((m) => !m.cancelado).length },
          ]} />
          <Abas rotulo={`Seções de ${info.nome}`} atual={aba} trocar={setAba} abas={abas} />
          {aba === 'marcados' && (marcados.length ? <TabelaMarcados rotulo={games ? 'Próximas datas' : 'Eventos marcados'} itens={marcados} comTurma={varias} />
            : <Papel><p>{jogo ? `Nada de ${jogo === 'outro' ? 'outros jogos' : JOGOS[jogo].nome} marcado por enquanto.` : 'Nada marcado por enquanto.'} {info.tipos.map((t) => EVENTOS[t].descricao).join(' ')}</p></Papel>)}
          {aba === 'campanhas' && (grupos.length ? <TabelaCampanhas itens={grupos} comTurma={varias} /> : <Papel><p>Nada criado ainda. Crie um jogo para marcar as datas de uma vez.</p></Papel>)}
          {aba === 'aniversarios' && (dados.aniversarios.length ? <Aniversarios lista={dados.aniversarios} comTurma={varias} /> : <Papel><p>Ninguém faz aniversário nos próximos 30 dias, ou falta informar a data em Pessoas, dentro da turma.</p></Papel>)}
          {aba === 'passados' && (passados.length ? <TabelaMarcados rotulo="Eventos que já passaram" itens={passados} comTurma={varias} /> : <Papel><p>Nenhum evento encerrado.</p></Papel>)}
        </>
      )}
    </main>
  );
}

/** Escolhe o jogo dentro do módulo: filtra as listas e já define o que o botão de criar abre. */
function EscolherJogo({ atual, trocar }: { atual: Jogo | null; trocar: (j: Jogo | null) => void }) {
  const Todos = ICONES_MODULOS.games;
  const opcoes = [{ id: null, nome: 'Todos', Icone: Todos }, ...IDS_JOGOS.map((id) => ({ id, nome: JOGOS[id].nome, Icone: ICONES_JOGOS[id] }))];
  return (
    <div role="group" aria-label="Escolha o jogo" className="fila gap-2 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))]">
      {opcoes.map(({ id, nome, Icone }) => (
        <button key={nome} type="button" aria-pressed={id === atual} onClick={() => trocar(id)} style={{ '--modulo': EVENTOS.jogo.cor } as CSSProperties}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3.5 sm:min-h-20 sm:flex-col sm:px-2 text-center font-semibold transition-colors ${id === atual ? 'border-(--modulo) bg-(--modulo) text-white' : 'border-linha bg-papel text-(--modulo) hover:border-(--modulo)'}`}>
          <Icone aria-hidden className="size-5 sm:size-6.5" />{nome}
        </button>
      ))}
    </div>
  );
}

const quando = (a: Aniversario) => (a.faltam === 0 ? 'É hoje' : a.faltam === 1 ? 'É amanhã' : `Em ${plural(a.faltam, 'dia', 'dias')}`);

function Aniversarios({ lista, comTurma }: { lista: Aniversario[]; comTurma: boolean }) {
  return (
    <Tabela rotulo="Próximos aniversários" itens={lista} chave={(a) => a.pessoaId} colunas={[
      { titulo: 'Pessoa', classe: 'lg:w-[32%]', celula: (a) => <NomeLinha icone={<IconeLinha cor={EVENTOS.festa.cor}><Cake size={20} aria-hidden /></IconeLinha>} titulo={a.nome} /> },
      { titulo: 'Data', celula: (a) => diaDe(a.data).slice(0, 5) },
      { titulo: 'Falta', celula: quando },
      ...(comTurma ? [{ titulo: 'Turma', celula: (a: Aniversario) => a.turma }] : []),
      { titulo: 'Ações', acoes: true, celula: (a) => (
        <div className="flex flex-wrap gap-2 lg:justify-end">
          <Link className="botao botao-pequeno" aria-label={`Marcar festa de ${a.nome}`} to={`/turmas/${a.turmaId}/novo/festa?para=${a.pessoaId}`}>Marcar festa</Link>
          <Link className="botao botao-pequeno" aria-label={`Fazer vaquinha para ${a.nome}`} to={`/turmas/${a.turmaId}/novo/vaquinha?para=${a.pessoaId}`}>Fazer vaquinha</Link>
        </div>
      ) },
    ]} />
  );
}
