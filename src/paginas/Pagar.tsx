import { useDados } from '../api.ts';
import { Carregando, Papel } from '../ui/base.tsx';
import { passoExtra } from '../ui/evento.tsx';
import { deBolao, deEvento, porData, TabelaMarcados } from '../ui/listas.tsx';
import type { DadosInicio } from './Boloes.tsx';

/** Tudo que falta a pessoa pagar, somando as turmas. O aplicativo abre aqui quando recebe um comprovante do banco. */
export function Pagar() {
  const { dados, erro, recarregar } = useDados<DadosInicio>('/api/inicio');
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  const itens = [
    ...dados.eventos.filter((e) => e.devo > 0 && e.status !== 'cancelado').map(deEvento),
    // Quem organiza o bolão vê outra coisa nas listas, mas aqui interessa a parte da própria pessoa.
    ...dados.boloes.filter((b) => b.status === 'aberto' && b.meuPagamento === 'pendente').map((b) => ({ ...deBolao(b), para: `/p/${b.meuToken}`, passo: { texto: 'Pague a sua parte', urgente: true } })),
    // Cotas a mais, pedidas e ainda sem comprovante.
    ...dados.eventos.filter((e) => !e.devo && e.extra).map((e) => ({ ...deEvento(e), para: `/v/${e.tokenNaData}`, passo: passoExtra(e.extra) })),
    ...dados.boloes.filter((b) => b.extra).map((b) => ({ ...deBolao(b), para: `/p/${b.meuToken}`, passo: passoExtra(b.extra) })),
  ].sort(porData);
  return (
    <main className="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:py-8">
      <h1 className="text-3xl">O que falta pagar</h1>
      {itens.length ? <TabelaMarcados rotulo="O que falta pagar" itens={itens} comTurma={dados.turmas.length > 1} geral /> : <Papel><p>Tudo em dia. Você não tem nada para pagar agora.</p></Papel>}
      <p className="text-lapis">Quer mais cotas de algo que você já pagou? Abra o bolão ou o evento e toque em <strong>Adicionar cotas</strong>.</p>
    </main>
  );
}
