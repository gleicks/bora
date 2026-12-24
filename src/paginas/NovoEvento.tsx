import { ArrowLeft, ChevronRight, Ticket } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { EVENTOS, IDS_EVENTOS, moduloDe } from '../../shared/modulos.ts';
import { useDados } from '../api.ts';
import { Carregando } from '../ui/base.tsx';
import { ICONES } from '../ui/evento.tsx';
import { useUsuario } from './Area.tsx';
import type { DadosTurma } from './Turma.tsx';

/** Primeiro passo do "Bora marcar": que tipo de evento é. */
export function NovoEvento() {
  const { turmaId } = useParams();
  /** A enquete de data manda o nome e o dia, que seguem até o formulário. */
  const { search } = useLocation();
  const { usuario } = useUsuario();
  const { dados: g, erro, recarregar } = useDados<DadosTurma>(`/api/turmas/${turmaId}`);
  if (!g) return <Carregando erro={erro} tentar={recarregar} />;
  const opcoes = [
    ...IDS_EVENTOS.filter((t) => usuario.modulos.includes(moduloDe(t))).map((t) => ({ para: `novo/${t}`, Icone: ICONES[t], ...EVENTOS[t] })),
    ...(usuario.modulos.includes('boloes') ? [{ para: 'novo-bolao', Icone: Ticket, nome: 'Bolão', descricao: 'Cotas, pagamentos, jogos e conferência do resultado.', cor: '#1f62c8' }] : []),
  ];
  return (
    <main className="mx-auto max-w-2xl px-4 py-4">
      <Link to={`/turmas/${g.id}`} className="mb-3 inline-flex min-h-11 items-center gap-2 font-semibold text-lapis hover:text-tinta"><ArrowLeft size={20} aria-hidden /> {g.nome}</Link>
      <h1 className="mb-5 text-3xl">Bora marcar o quê?</h1>
      <ul className="space-y-3">
        {opcoes.map(({ para, Icone, nome, descricao, cor }) => (
          <li key={para}>
            <Link to={`/turmas/${g.id}/${para}${search}`} className="group flex items-center gap-4 rounded-2xl border border-linha bg-papel p-4 transition-colors hover:border-caneta">
              <span className="grid size-14 shrink-0 place-items-center rounded-xl text-white" style={{ background: cor }}><Icone size={28} aria-hidden /></span>
              <span className="min-w-0 flex-1"><span className="block text-lg leading-tight font-bold group-hover:text-caneta">{nome}</span><span className="text-lapis">{descricao}</span></span>
              <ChevronRight className="shrink-0 text-lapis" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
