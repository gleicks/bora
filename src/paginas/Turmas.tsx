import { Plus, UsersRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, useDados } from '../api.ts';
import { plural } from '../formato.ts';
import { Campo, Carregando, Dialogo, Papel, useAcao } from '../ui/base.tsx';
import { deBolao, deEvento, porData, TabelaMarcados } from '../ui/listas.tsx';
import { Simbolo } from '../ui/marca.tsx';
import { IconeLinha, NomeLinha, Tabela } from '../ui/tabela.tsx';
import { useUsuario } from './Area.tsx';
import { BotaoNovo, type DadosInicio, type TurmaResumo } from './Boloes.tsx';

/** As turmas da pessoa e a agenda que junta todos os módulos. */
export function Turmas() {
  const { usuario } = useUsuario();
  const { dados, erro, recarregar } = useDados<DadosInicio>('/api/inicio');
  const [criando, setCriando] = useState(false);
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  const { turmas } = dados;
  const agenda = [...dados.boloes.map(deBolao), ...dados.eventos.map(deEvento)].filter((m) => m.ativo).sort(porData);
  const quantos = (t: TurmaResumo) => t.boloes + dados.eventos.filter((e) => e.turmaId === t.id).length;
  const criar = usuario.podeCriarTurma && <button type="button" className={`botao ${turmas.length ? '' : 'botao-principal'}`} onClick={() => setCriando(true)}><Plus size={18} aria-hidden /> Criar turma</button>;
  return (
    <main className="mx-auto max-w-6xl space-y-10 px-4 py-5 sm:py-8">
      {turmas.length === 0 ? (
        <Papel className="py-12 text-center">
          <div className="mb-5 flex justify-center"><Simbolo tamanho={64} /></div>
          <h1 className="text-2xl">{usuario.podeCriarTurma ? 'Comece criando a sua turma' : 'Você ainda não está em uma turma'}</h1>
          <p className="mx-auto mt-2 mb-6 max-w-md text-lapis">{usuario.podeCriarTurma ? 'A turma reúne as pessoas e os eventos. Depois é só convidar todo mundo e marcar o primeiro.' : 'Peça um convite a quem organiza a sua e abra o link que receber.'}</p>
          {criar}
        </Papel>
      ) : (
        <>
          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h1 className="text-3xl">Turmas</h1>{criar}</div>
            <Tabela rotulo="Suas turmas" itens={turmas} chave={(t) => t.id} colunas={[
              { titulo: 'Turma', classe: 'lg:w-[40%]', celula: (t) => <NomeLinha icone={<IconeLinha cor="#0b51ab"><UsersRound size={20} aria-hidden /></IconeLinha>} para={`/turmas/${t.id}`} titulo={t.nome} abaixo={t.pedidos ? <span className="font-semibold text-analise">{plural(t.pedidos, 'pedido para entrar', 'pedidos para entrar')}</span> : t.descricao} /> },
              { titulo: 'Seu papel', celular: false, celula: (t) => (t.papel === 'admin' ? 'Administra' : 'Participa') },
              { titulo: 'Pessoas', celular: 'max-lg:pl-13 max-lg:text-lapis', celula: (t) => <>{t.pessoas}<span className="lg:hidden"> {t.pessoas === 1 ? 'pessoa' : 'pessoas'}, {plural(quantos(t), 'evento', 'eventos')}</span></> },
              { titulo: 'Eventos', celular: false, celula: (t) => quantos(t) },
              { titulo: 'Chave Pix', celular: false, celula: (t) => (t.temPix ? 'Cadastrada' : 'Não cadastrada') },
            ]} />
          </section>
          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl">Agenda{agenda.length > 0 && <span className="ml-3 text-base font-normal text-lapis">{plural(agenda.length, 'evento', 'eventos')}</span>}</h2>
              <BotaoNovo turmas={turmas} texto="Bora marcar" destino="novo" />
            </div>
            {agenda.length ? <TabelaMarcados rotulo="Agenda de todas as turmas" itens={agenda} comTurma={turmas.length > 1} geral />
              : <Papel><p>Nada marcado por enquanto. Toque em Bora marcar, escolha o que vai ser e mande o link para a turma.</p></Papel>}
          </section>
        </>
      )}
      {criando && <CriarTurma aoFechar={() => setCriando(false)} />}
    </main>
  );
}

function CriarTurma({ aoFechar }: { aoFechar: () => void }) {
  const ir = useNavigate();
  const { ocupado, executar } = useAcao();
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void executar(async () => {
      const t = await api('POST', '/api/turmas', { nome: f.get('nome'), descricao: f.get('descricao') });
      await ir(`/turmas/${t.id}`);
    }, 'Turma criada.');
  }
  return (
    <Dialogo titulo="Criar turma" aoFechar={aoFechar}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo rotulo="Nome da turma" dica="Como Família Souza ou Amigos do futebol."><input className="campo" name="nome" maxLength={80} required data-foco /></Campo>
        <Campo rotulo="Descrição (opcional)"><input className="campo" name="descricao" maxLength={300} /></Campo>
        <button className="botao botao-principal w-full" disabled={ocupado}>Criar turma</button>
      </form>
    </Dialogo>
  );
}
