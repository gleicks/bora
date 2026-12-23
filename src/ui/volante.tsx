import type { CSSProperties } from 'react';
import { formatarDezena, type Loteria } from '../../shared/loterias.ts';

export const coresLoteria = (l: Loteria) => ({ '--lot': l.cor, '--lot-texto': l.corTexto }) as CSSProperties;

const colunasDe = (l: Loteria) => (l.colunas ? 7 : l.id === 'lotofacil' ? 5 : l.id === 'diadesorte' ? 7 : 10);
const numeros = (l: Loteria) => Array.from({ length: l.ate - l.de + 1 }, (_, i) => l.de + i);

/**
 * Volante com a contagem de jogos por número. Quanto mais jogos usam o número,
 * mais preenchida fica a casa. Depois do sorteio, os sorteados ganham contorno.
 */
export function MapaVolante({ l, jogos, sorteados }: { l: Loteria; jogos: number[][]; sorteados: number[][] }) {
  const casas = l.colunas
    ? numeros(l).flatMap((n) => Array.from({ length: 7 }, (_, c) => ({ chave: `${n}-${c}`, n, usos: jogos.filter((j) => j[c] === n).length, saiu: sorteados.some((s) => s[c] === n) })))
    : numeros(l).map((n) => ({ chave: String(n), n, usos: jogos.filter((j) => j.includes(n)).length, saiu: sorteados.some((s) => s.includes(n)) }));
  const maior = Math.max(1, ...casas.map((c) => c.usos));
  const temResultado = sorteados.length > 0;
  const apostados = casas.filter((c) => c.usos).length;
  return (
    <div role="img" aria-label={jogos.length ? `Volante da ${l.nome} com ${apostados} números apostados pelo grupo` : `Volante da ${l.nome}, ainda sem jogos`}
      className="grid gap-1" style={{ gridTemplateColumns: `repeat(${colunasDe(l)}, minmax(0, 1fr))`, color: l.corTexto }}>
      {casas.map((c) => {
        const fundoClaro = l.corTexto === '#ffffff';
        // Antes do sorteio, a intensidade conta os jogos. Depois, separa os acertos do resto.
        const forca = !c.usos ? 0 : temResultado ? (c.saiu ? 100 : 30) : 35 + (65 * c.usos) / maior;
        return (
          <span key={c.chave} className="casa" style={{
            background: forca ? `color-mix(in srgb, ${l.corTexto} ${forca}%, ${l.cor})` : 'transparent',
            color: !forca ? l.corTexto : fundoClaro ? (forca === 100 ? l.cor : '#0b1218') : forca > 45 ? '#ffffff' : l.corTexto,
            borderColor: c.saiu ? l.corTexto : forca ? 'transparent' : `color-mix(in srgb, ${l.corTexto} 45%, ${l.cor})`,
            borderWidth: c.saiu ? '3px' : undefined,
          }}>{formatarDezena(l, c.n)}</span>
        );
      })}
    </div>
  );
}

/** Volante para marcar um jogo. No Super Sete, cada coluna aceita um número. */
export function VolanteMarcar({ l, marcados, mudar }: { l: Loteria; marcados: (number | null)[]; mudar: (m: (number | null)[]) => void }) {
  const casa = (chave: string, n: number, marcado: boolean, rotulo: string, clicar: () => void, cheio: boolean) => (
    <button key={chave} type="button" aria-pressed={marcado} aria-label={rotulo} disabled={cheio && !marcado} onClick={clicar}
      className={`casa aspect-auto min-h-10 ${marcado ? 'border-caneta bg-caneta text-white' : 'border-[#8596a3] bg-white hover:bg-caneta-clara disabled:opacity-45'}`}>
      {formatarDezena(l, n)}
    </button>
  );
  const estilo = { gridTemplateColumns: `repeat(${colunasDe(l)}, minmax(0, 1fr))` };
  if (l.colunas) {
    return (
      <div className="grid max-w-md gap-1" style={estilo}>
        {numeros(l).flatMap((n) => Array.from({ length: 7 }, (_, c) => casa(`${n}-${c}`, n, marcados[c] === n, `Coluna ${c + 1}, número ${n}`, () => {
          const novo = Array.from({ length: 7 }, (_, i) => marcados[i] ?? null);
          novo[c] = novo[c] === n ? null : n;
          mudar(novo);
        }, false)))}
      </div>
    );
  }
  const cheio = marcados.length >= l.max;
  return (
    <div className={`grid gap-1 ${colunasDe(l) < 10 ? 'max-w-sm' : ''}`} style={estilo}>
      {numeros(l).map((n) => casa(String(n), n, marcados.includes(n), `Número ${n}`, () => mudar(marcados.includes(n) ? marcados.filter((m) => m !== n) : [...marcados, n]), cheio))}
    </div>
  );
}

/** As dezenas de um jogo ou sorteio, em linha. Os acertos aparecem preenchidos. */
export function Dezenas({ l, dezenas, sorteio }: { l: Loteria; dezenas: number[]; sorteio?: number[] | null }) {
  return (
    <span className="flex flex-wrap gap-1">
      {dezenas.map((n, i) => {
        const acerto = sorteio ? (l.colunas ? sorteio[i] === n : sorteio.includes(n)) : false;
        return <span key={i} className={`dezena ${acerto ? 'dezena-acerto' : ''}`}>{formatarDezena(l, n)}{acerto && <span className="sr-only"> acertou</span>}</span>;
      })}
    </span>
  );
}
