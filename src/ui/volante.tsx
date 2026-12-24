import type { CSSProperties } from 'react';
import { formatarDezena, MESES, trevosDe, type Loteria } from '../../shared/loterias.ts';
import { Campo } from './base.tsx';

export const coresLoteria = (l: Loteria) => ({ '--lot': l.cor, '--lot-texto': l.corTexto }) as CSSProperties;

const colunasDe = (l: Loteria) => (l.colunas ? 7 : l.id === 'lotofacil' ? 5 : l.id === 'diadesorte' ? 7 : 10);
const numeros = (l: Loteria) => Array.from({ length: l.ate - l.de + 1 }, (_, i) => l.de + i);
const larguraDe = (l: Loteria) => (colunasDe(l) === 5 ? 'max-w-72' : colunasDe(l) === 7 ? 'max-w-96' : 'max-w-2xl');

/**
 * Volante com a contagem de jogos por número. Quanto mais jogos usam o número,
 * mais forte fica a casa. Depois do sorteio, os sorteados ganham contorno.
 */
export function MapaVolante({ l, jogos, sorteados }: { l: Loteria; jogos: number[][]; sorteados: number[][] }) {
  const casas = l.colunas
    ? numeros(l).flatMap((n) => Array.from({ length: 7 }, (_, c) => ({ chave: `${n}-${c}`, n, usos: jogos.filter((j) => j[c] === n).length, saiu: sorteados.some((s) => s[c] === n) })))
    : numeros(l).map((n) => ({ chave: String(n), n, usos: jogos.filter((j) => j.includes(n)).length, saiu: sorteados.some((s) => s.includes(n)) }));
  const maior = Math.max(1, ...casas.map((c) => c.usos));
  const temResultado = sorteados.length > 0;
  const apostados = casas.filter((c) => c.usos).length;
  return (
    <figure>
      <div role="img" aria-label={`Volante da ${l.nome} com ${apostados} números apostados pela turma`}
        className={`grid gap-1 ${larguraDe(l)}`} style={{ gridTemplateColumns: `repeat(${colunasDe(l)}, minmax(0, 1fr))` }}>
        {casas.map((c) => {
          // Antes do sorteio, a força conta os jogos. Depois, separa os acertos do resto.
          const forca = !c.usos ? 0 : temResultado ? (c.saiu ? 100 : 16) : c.usos === maior ? 100 : 14 + (30 * c.usos) / maior;
          return (
            <span key={c.chave} className="casa" style={{
              background: forca ? `color-mix(in srgb, ${l.cor} ${forca}%, #fff)` : '#fff',
              color: forca === 100 ? l.corTexto : forca || c.saiu ? '#12233b' : '#5c6c83',
              ...(c.saiu ? { borderColor: '#12233b', boxShadow: 'inset 0 0 0 1px #12233b' } : forca ? { borderColor: 'transparent' } : {}),
            }}>{formatarDezena(l, c.n)}</span>
          );
        })}
      </div>
      <figcaption className="mt-2.5 max-w-prose text-[0.9375rem] text-lapis">
        {temResultado ? 'Cor cheia com contorno: apostado e sorteado. Só contorno: sorteado, sem aposta. Cor suave: apostado, não saiu.' : 'Quanto mais forte a cor, mais jogos do grupo usam o número.'}
      </figcaption>
    </figure>
  );
}

/** Volante para marcar um jogo. No Super Sete, cada coluna aceita um número. */
export function VolanteMarcar({ l, marcados, mudar }: { l: Loteria; marcados: (number | null)[]; mudar: (m: (number | null)[]) => void }) {
  const casa = (chave: string, n: number, marcado: boolean, rotulo: string, clicar: () => void, cheio: boolean) => (
    <button key={chave} type="button" aria-pressed={marcado} aria-label={rotulo} disabled={cheio && !marcado} onClick={clicar}
      className={`casa aspect-auto min-h-11 transition-colors ${marcado ? 'border-(--lot) bg-(--lot) text-(--lot-texto)' : 'border-contorno bg-white hover:bg-balcao disabled:opacity-40'}`}>
      {formatarDezena(l, n)}
    </button>
  );
  const estilo = { gridTemplateColumns: `repeat(${colunasDe(l)}, minmax(0, 1fr))`, ...coresLoteria(l) };
  if (l.colunas) {
    return (
      <div className="grid max-w-96 gap-1" style={estilo}>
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
    <div className={`grid gap-1 ${colunasDe(l) < 10 ? 'max-w-96' : ''}`} style={estilo}>
      {numeros(l).map((n) => casa(String(n), n, marcados.includes(n), `Número ${n}`, () => mudar(marcados.includes(n) ? marcados.filter((m) => m !== n) : [...marcados, n]), cheio))}
    </div>
  );
}

/** Mês da sorte, time do coração ou trevos, nas loterias que têm. */
export function CampoExtra({ l, extra, mudar }: { l: Loteria; extra: string; mudar: (extra: string) => void }) {
  if (l.extra === 'mes') return <Campo rotulo="Mês da sorte"><select className="campo" value={extra} onChange={(e) => mudar(e.target.value)}><option value="">Escolha o mês</option>{MESES.map((m) => <option key={m}>{m}</option>)}</select></Campo>;
  if (l.extra === 'time') return <Campo rotulo="Time do coração"><input className="campo" value={extra} onChange={(e) => mudar(e.target.value)} maxLength={40} /></Campo>;
  if (l.extra !== 'trevos') return null;
  const trevos = trevosDe(extra);
  return (
    <fieldset><legend className="mb-1 font-semibold">Trevos</legend><div className="grid max-w-xs grid-cols-6 gap-1" style={coresLoteria(l)}>
      {[1, 2, 3, 4, 5, 6].map((t) => <button key={t} type="button" aria-pressed={trevos.includes(t)} className={`casa aspect-auto min-h-11 ${trevos.includes(t) ? 'border-(--lot) bg-(--lot) text-(--lot-texto)' : 'border-contorno hover:bg-balcao'}`} onClick={() => mudar((trevos.includes(t) ? trevos.filter((x) => x !== t) : [...trevos, t]).sort().join(' '))}>{t}</button>)}
    </div></fieldset>
  );
}

/** Números de um jogo, em bolas. Os acertos aparecem preenchidos com a cor da loteria. */
export function Dezenas({ l, dezenas, sorteio }: { l: Loteria; dezenas: number[]; sorteio?: number[] | null }) {
  return (
    <span className="flex flex-wrap gap-1" style={coresLoteria(l)}>
      {dezenas.map((n, i) => {
        const acerto = sorteio ? (l.colunas ? sorteio[i] === n : sorteio.includes(n)) : false;
        return <span key={i} className={`bola ${dezenas.length > 20 ? 'bola-pequena' : ''} ${acerto ? 'bola-cheia' : ''}`}>{formatarDezena(l, n)}{acerto && <span className="sr-only"> acertou</span>}</span>;
      })}
    </span>
  );
}

/** Números sorteados, sempre preenchidos. Sobre a cor da loteria (`naFaixa`), as bolas ficam brancas. */
export function Sorteados({ l, dezenas, naFaixa }: { l: Loteria; dezenas: number[]; naFaixa?: boolean }) {
  const pequena = dezenas.length > 15 ? 'bola-pequena' : '';
  return (
    <span className={`flex flex-wrap ${naFaixa ? 'gap-1.5' : 'gap-1'}`} style={coresLoteria(l)}>
      {dezenas.map((n, i) => naFaixa
        ? <span key={i} className={`bola ${pequena || 'bola-faixa'}`} style={{ color: l.corTexto === '#ffffff' ? l.cor : l.corTexto }}>{formatarDezena(l, n)}</span>
        : <span key={i} className={`bola bola-cheia ${pequena}`}>{formatarDezena(l, n)}</span>)}
    </span>
  );
}
