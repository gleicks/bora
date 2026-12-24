import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { EVENTOS, INFO_MODULOS } from '../../shared/modulos.ts';
import { ICONES_MODULOS, rotaModulo } from '../ui/evento.tsx';
import { useUsuario } from './Area.tsx';

/** Primeira tela de quem entrou: escolher o módulo. */
export function Inicio() {
  const { usuario } = useUsuario();
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-7.75rem-env(safe-area-inset-bottom))] md:min-h-[calc(100dvh-4.5rem)] max-w-4xl flex-col justify-center px-4 py-5 sm:py-8">
      <h1 className="mb-6 text-center text-2xl sm:mb-8 sm:text-3xl">Escolha um módulo</h1>
      <nav aria-label="Módulos" className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
        {INFO_MODULOS.filter((m) => usuario.modulos.includes(m.id)).map((m) => {
          const Icone = ICONES_MODULOS[m.id];
          // Os tons dos eventos são mais escuros que os da logo, para o texto branco ficar legível.
          return (
            <Link key={m.id} to={rotaModulo(m.id)} style={{ '--modulo': m.tipos[0] ? EVENTOS[m.tipos[0]].cor : '#0b51ab' } as CSSProperties}
              className="flex min-h-36 flex-col items-center justify-center gap-3 rounded-2xl bg-(--modulo) p-4 text-center text-lg font-bold text-white transition-[filter] hover:brightness-90 sm:min-h-44 sm:text-xl">
              <Icone size={48} strokeWidth={1.75} aria-hidden />{m.nome}
            </Link>
          );
        })}
      </nav>
    </main>
  );
}
