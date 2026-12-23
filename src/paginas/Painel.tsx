import { ChevronRight, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { LOTERIAS, type LoteriaId } from '../../shared/loterias.ts';
import { api, useDados } from '../api.ts';
import { diaHora, falta, plural, reais } from '../formato.ts';
import { Campo, Carregando, Dialogo, Papel, useAcao } from '../ui/base.tsx';
import { Marca, useUsuario } from './Area.tsx';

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
    <Link to={`/boloes/${b.id}`} className="group flex items-stretch overflow-hidden rounded-xl bg-papel">
      <span className="grid w-24 shrink-0 place-items-center p-2 text-center text-[0.9375rem] leading-tight font-bold [font-stretch:90%] sm:w-32 sm:text-base" style={{ background: l.cor, color: l.corTexto }}>
        <span>{l.nome}{b.concurso && <span className="mt-1 block font-medium">{b.concurso}</span>}</span>
      </span>
      <span className="grid min-w-0 flex-1 gap-x-6 gap-y-1 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
        <span className="min-w-0">
          <span className="block text-lg leading-tight font-bold group-hover:underline">{b.titulo}</span>
          <span className="block text-lapis">{comGrupo && `${b.grupo}. `}{diaHora(b.sorteioEm)}{ativo && `, ${falta(b.sorteioEm)}`}</span>
        </span>
        <span className="sm:text-right">
          <span className={`block font-semibold ${passo.urgente ? 'text-caneta' : ''}`}>{passo.texto}</span>
          {b.status !== 'cancelado' && <span className="block text-lapis">{b.pagos} de {b.pessoas} pagaram, {reais(b.cotasPagas * b.valorCota)}</span>}
        </span>
      </span>
      <ChevronRight className="my-auto mr-3 hidden shrink-0 text-lapis sm:block" aria-hidden />
    </Link>
  );
}

export function Painel() {
  const { abrirConta } = useUsuario();
  const { dados, erro, recarregar } = useDados<{ boloes: Resumo[]; grupos: GrupoResumo[] }>('/api/painel');
  const [criando, setCriando] = useState(false);
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  const abertos = dados.boloes.filter((b) => b.status === 'aberto' || b.status === 'fechado' || (b.status === 'apurado' && b.premio === null));
  const encerrados = dados.boloes.filter((b) => !abertos.includes(b)).reverse();
  return (
    <>
      <header className="bg-tinta text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Marca />
          <button type="button" className="botao botao-faixa botao-pequeno" onClick={abrirConta}>Sua conta</button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-10 px-4 py-8">
        {dados.grupos.length === 0 ? (
          <Papel className="py-10 text-center">
            <h1 className="text-2xl">Comece criando o grupo da turma</h1>
            <p className="mx-auto mt-2 mb-5 max-w-md text-lapis">O grupo guarda os contatos e a chave Pix. Depois é só abrir um bolão e mandar o link para os amigos.</p>
            <button type="button" className="botao botao-principal" onClick={() => setCriando(true)}><Plus size={18} aria-hidden /> Criar grupo</button>
          </Papel>
        ) : (
          <>
            <section>
              <h1 className="mb-4 text-2xl">Próximos sorteios</h1>
              {abertos.length ? <div className="space-y-3">{abertos.map((b) => <LinhaBolao key={b.id} b={b} comGrupo={dados.grupos.length > 1} />)}</div>
                : <Papel><p>Nenhum bolão em andamento. Escolha um grupo abaixo para abrir o próximo.</p></Papel>}
            </section>
            <section>
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-2xl">Grupos</h2>
                <button type="button" className="botao botao-pequeno" onClick={() => setCriando(true)}><Plus size={18} aria-hidden /> Criar grupo</button>
              </div>
              <Papel className="py-2! sm:py-2!">
                <ul className="divide-y divide-linha">
                  {dados.grupos.map((g) => (
                    <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                      <div>
                        <Link to={`/grupos/${g.id}`} className="text-lg font-bold hover:underline">{g.nome}</Link>
                        <p className="text-lapis">{plural(g.pessoas, 'pessoa', 'pessoas')}, {plural(g.boloes, 'bolão', 'bolões')}{!g.temPix && ', sem chave Pix'}</p>
                      </div>
                      <Link to={`/grupos/${g.id}/novo-bolao`} className="botao botao-principal botao-pequeno"><Plus size={18} aria-hidden /> Novo bolão</Link>
                    </li>
                  ))}
                </ul>
              </Papel>
            </section>
            {encerrados.length > 0 && (
              <section>
                <h2 className="mb-4 text-2xl">Bolões encerrados</h2>
                <div className="space-y-3">{encerrados.map((b) => <LinhaBolao key={b.id} b={b} comGrupo={dados.grupos.length > 1} />)}</div>
              </section>
            )}
          </>
        )}
      </main>
      {criando && <CriarGrupo aoFechar={() => setCriando(false)} />}
    </>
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
        <Campo rotulo="Nome do grupo" dica="Aparece para os amigos na página do bolão."><input className="campo" name="nome" maxLength={80} required autoFocus /></Campo>
        <Campo rotulo="Descrição (opcional)"><input className="campo" name="descricao" maxLength={300} /></Campo>
        <button className="botao botao-principal w-full" disabled={ocupado}>Criar grupo</button>
      </form>
    </Dialogo>
  );
}
