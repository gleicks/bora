import { ChevronRight, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, useDados } from '../api.ts';
import { plural } from '../formato.ts';
import { Campo, Carregando, Dialogo, Papel, useAcao } from '../ui/base.tsx';
import { Simbolo } from '../ui/marca.tsx';
import { useUsuario } from './Area.tsx';
import { BotaoNovo, LinhaBolao, emAndamento, proximoPasso, type DadosInicio, type Resumo } from './Boloes.tsx';

const DIA = 86_400_000;
/** O que pede uma ação vem primeiro. O resto segue pela data. */
function agrupar(eventos: Resumo[]) {
  const grupos: [string, Resumo[]][] = [['Precisa de você', []], ['Nos próximos 7 dias', []], ['Nos próximos 30 dias', []], ['Mais adiante', []], ['Aguardando encerramento', []]];
  for (const e of eventos) {
    const falta = +new Date(e.sorteioEm) - Date.now();
    grupos[proximoPasso(e).urgente ? 0 : falta < 0 ? 4 : falta < 7 * DIA ? 1 : falta < 30 * DIA ? 2 : 3]![1].push(e);
  }
  return grupos.filter(([, lista]) => lista.length);
}

/** Agenda única de todas as turmas da pessoa. */
export function Inicio() {
  const { usuario } = useUsuario();
  const { dados, erro, recarregar } = useDados<DadosInicio>('/api/inicio');
  const [criando, setCriando] = useState(false);
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  const { turmas } = dados;
  const grupos = agrupar(dados.boloes.filter(emAndamento));
  const criar = usuario.podeCriarTurma && <button type="button" className={`botao ${turmas.length ? 'botao-pequeno' : 'botao-principal'}`} onClick={() => setCriando(true)}><Plus size={18} aria-hidden /> Criar turma</button>;
  return (
    <main className="mx-auto max-w-5xl space-y-12 px-4 py-8">
      {turmas.length === 0 ? (
        <Papel className="py-12 text-center">
          <div className="mb-5 flex justify-center"><Simbolo tamanho={64} /></div>
          <h1 className="text-2xl">{usuario.podeCriarTurma ? 'Comece criando a sua turma' : 'Você ainda não está em uma turma'}</h1>
          <p className="mx-auto mt-2 mb-6 max-w-md text-lapis">{usuario.podeCriarTurma ? 'A turma reúne as pessoas e os eventos. Depois é só convidar todo mundo e marcar o primeiro.' : 'Peça um convite a quem organiza a sua e abra o link que receber.'}</p>
          {criar}
        </Papel>
      ) : (
        <>
          <section className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-3xl">O que vem por aí</h1>
              <BotaoNovo turmas={turmas} texto="Bora marcar" />
            </div>
            {grupos.map(([nome, lista]) => (
              <div key={nome}>
                <h2 className="mb-3 text-xl">{nome}</h2>
                <div className="space-y-3">{lista.map((b) => <LinhaBolao key={b.id} b={b} comTurma={turmas.length > 1} />)}</div>
              </div>
            ))}
            {!grupos.length && <Papel><p>Nada marcado por enquanto. Marque um bolão e mande o link para a turma.</p></Papel>}
          </section>
          <section>
            <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-2xl">Suas turmas</h2>{criar}</div>
            <Papel className="py-1! sm:py-1!">
              <ul className="divide-y divide-linha">
                {turmas.map((t) => (
                  <li key={t.id}>
                    <Link to={`/turmas/${t.id}`} className="group flex items-center justify-between gap-3 py-4">
                      <span className="min-w-0"><span className="block text-lg leading-tight font-bold [overflow-wrap:anywhere] group-hover:text-caneta">{t.nome}</span>
                        <span className="text-lapis">{plural(t.pessoas, 'pessoa', 'pessoas')}, {plural(t.boloes, 'evento', 'eventos')}{t.papel === 'admin' && !t.temPix && ', sem chave Pix'}</span></span>
                      <ChevronRight className="shrink-0 text-lapis" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </Papel>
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
        <Campo rotulo="Nome da turma" dica="Como Família Souza ou Amigos do RPG."><input className="campo" name="nome" maxLength={80} required data-foco /></Campo>
        <Campo rotulo="Descrição (opcional)"><input className="campo" name="descricao" maxLength={300} /></Campo>
        <button className="botao botao-principal w-full" disabled={ocupado}>Criar turma</button>
      </form>
    </Dialogo>
  );
}
