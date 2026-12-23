import type { ReactNode } from 'react';
import type { BolaoCompleto, BolaoPublico } from '../../server/boloes.ts';
import { LOTERIAS, formatarDezena, trevosDe } from '../../shared/loterias.ts';
import { diaHora, diaLongo, falta, hora, plural, reais } from '../formato.ts';
import { NOME_STATUS, Papel } from './base.tsx';
import { Dezenas, MapaVolante, coresLoteria } from './volante.tsx';

type B = BolaoCompleto | BolaoPublico;
export const encerrado = (b: { status: string }) => b.status !== 'aberto';

export function FaixaBolao({ b, topo, acoes }: { b: B; topo: ReactNode; acoes?: ReactNode }) {
  const l = LOTERIAS[b.loteria];
  const r = b.resultado;
  return (
    <header style={{ background: l.cor, color: l.corTexto }}>
      <div className="mx-auto max-w-5xl px-4 pt-3 pb-8">
        <div className="mb-5 flex min-h-11 items-center justify-between gap-3">{topo}</div>
        <div className="grid gap-7 md:grid-cols-[1fr_minmax(0,23rem)] md:gap-12">
          <div>
            <h1 className="text-3xl [overflow-wrap:anywhere] sm:text-[2.6rem]">{b.titulo}</h1>
            <p className="mt-2 text-lg font-semibold">{l.nome}{b.concurso ? `, concurso ${b.concurso}` : ''}</p>
            <p className="mt-4 text-lg first-letter:uppercase">{diaLongo(b.sorteioEm)}, às {hora(b.sorteioEm)}</p>
            <p className="font-semibold">{b.status === 'aberto' || b.status === 'fechado' ? `${NOME_STATUS[b.status]}${b.status === 'aberto' ? `, ${falta(b.sorteioEm)}` : ''}` : NOME_STATUS[b.status]}</p>
            {r && (
              <div className="mt-5">
                <p className="mb-1.5 font-semibold">{r.dezenas2 ? 'Primeiro sorteio' : 'Números sorteados'}</p>
                <Sorteio b={b} dezenas={r.dezenas} />
                {r.dezenas2 && <><p className="mt-3 mb-1.5 font-semibold">Segundo sorteio</p><Sorteio b={b} dezenas={r.dezenas2} /></>}
                {r.extra && <p className="mt-2">{l.extra === 'mes' ? 'Mês da sorte' : l.extra === 'time' ? 'Time do coração' : 'Trevos'}: <strong>{r.extra}</strong></p>}
              </div>
            )}
            {acoes && <div className="mt-6 flex flex-wrap gap-2">{acoes}</div>}
          </div>
          <div>
            <MapaVolante l={l} jogos={b.jogos.map((j) => j.dezenas)} sorteados={r ? [r.dezenas, ...(r.dezenas2 ? [r.dezenas2] : [])] : []} />
            <p className="mt-2 text-[0.9375rem]">
              {!b.jogos.length ? 'Os números preenchidos aparecem aqui quando os jogos forem registrados.'
                : r ? 'Casa cheia: apostado e sorteado. Só contorno grosso: sorteado, sem aposta. Casa suave: apostado, não saiu.' : 'Quanto mais preenchida a casa, mais jogos do grupo usam o número.'}
            </p>
          </div>
        </div>
      </div>
      <div className="picote" aria-hidden />
    </header>
  );
}
function Sorteio({ b, dezenas }: { b: B; dezenas: number[] }) {
  const l = LOTERIAS[b.loteria];
  return <p className="flex flex-wrap gap-1.5">{dezenas.map((n, i) => <span key={i} className="grid h-11 min-w-11 place-items-center rounded-md px-1 text-xl font-bold" style={{ background: l.corTexto, color: l.corTexto === '#ffffff' ? l.cor : '#fff' }}>{formatarDezena(l, n)}</span>)}</p>;
}

/** Prestação de contas em linhas somadas, como em um extrato. */
export function Contas({ b }: { b: B }) {
  const t = b.totais;
  const linha = (nome: string, valor: string, detalhe?: string, forte?: boolean) => (
    <div className={`flex items-baseline justify-between gap-4 py-2 ${forte ? 'border-t-[1.5px] border-tinta font-bold' : 'border-t border-linha first:border-0'}`}>
      <dt>{nome}{detalhe && <span className="block text-[0.9375rem] font-normal text-lapis">{detalhe}</span>}</dt>
      <dd className="whitespace-nowrap">{valor}</dd>
    </div>
  );
  return (
    <Papel>
      <h2 className="mb-2 text-xl">Contas do bolão</h2>
      <dl>
        {linha('Arrecadado', reais(t.arrecadado), `${plural(t.cotasPagas, 'cota paga', 'cotas pagas')} de ${reais(b.valorCota)}${b.status === 'aberto' && t.cotas > t.cotasPagas ? `, de ${t.cotas} reservadas` : ''}`)}
        {linha('Custo dos jogos', `− ${reais(t.custoJogos)}`, plural(b.jogos.length, 'jogo registrado', 'jogos registrados'))}
        {b.outrosCustos > 0 && linha('Outros custos', `− ${reais(b.outrosCustos)}`)}
        {linha(t.saldo < 0 ? 'Falta para cobrir os jogos' : 'Saldo', reais(Math.abs(t.saldo)), undefined, true)}
      </dl>
      {b.status === 'apurado' && b.premio !== null && (
        <div className="mt-4 rounded-lg bg-caneta-clara p-4">
          {b.premio > 0 ? (
            <>
              <p className="text-lg font-bold">Prêmio de {reais(b.premio)}</p>
              <p>{reais(t.premioPorCota)} para cada cota paga.{t.premioSobra > 0 && ` Sobram ${reais(t.premioSobra)} que não dividem por igual.`}</p>
            </>
          ) : <p className="font-semibold">Este bolão não teve prêmio.</p>}
        </div>
      )}
    </Papel>
  );
}

export function ListaJogos({ b, acao }: { b: B; acao?: (id: string) => ReactNode }) {
  const l = LOTERIAS[b.loteria];
  const r = b.resultado;
  const nomeExtra = l.extra === 'mes' ? 'Mês' : l.extra === 'time' ? 'Time' : 'Trevos';
  const premiado = (n: number | null) => n !== null && l.faixas.includes(n);
  return (
    <ol className="divide-y divide-linha">
      {b.jogos.map((j, i) => (
        <li key={j.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
          <span className="w-7 shrink-0 pt-1 text-lapis" aria-label={`Jogo ${i + 1}`}>{i + 1}.</span>
          <div className="min-w-0 flex-1 space-y-2" style={coresLoteria(l)}>
            <Dezenas l={l} dezenas={j.dezenas} sorteio={r?.dezenas} />
            {r?.dezenas2 && <div><span className="text-[0.9375rem] text-lapis">Segundo sorteio</span><Dezenas l={l} dezenas={j.dezenas} sorteio={r.dezenas2} /></div>}
            <p className="flex flex-wrap gap-x-4 text-[0.9375rem] text-lapis">
              <span>{plural(j.dezenas.length, 'número', 'números')}, {reais(j.preco)}</span>
              {j.extra && <span className={j.acertouExtra ? 'font-bold text-pago' : ''}>{nomeExtra}: {l.extra === 'trevos' ? trevosDe(j.extra).join(', ') : j.extra}{j.acertouExtra && ', acertou'}</span>}
              {j.acertos !== null && (
                <span className={premiado(j.acertos) || premiado(j.acertos2) ? 'font-bold text-pago' : 'font-semibold text-tinta'}>
                  {plural(j.acertos, 'acerto', 'acertos')}{j.acertos2 !== null && ` e ${j.acertos2} no segundo`}{(premiado(j.acertos) || premiado(j.acertos2)) && l.extra !== 'trevos' && ', faixa premiada'}
                </span>
              )}
              {j.aposSorteio && <span className="font-bold text-falta">Registrado depois do sorteio</span>}
            </p>
          </div>
          {acao?.(j.id)}
        </li>
      ))}
    </ol>
  );
}

export function Bilhetes({ b, url, acao }: { b: B; url: (id: string) => string; acao?: (id: string) => ReactNode }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {b.bilhetes.map((a, i) => (
        <li key={a.id}>
          <a href={url(a.id)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-linha bg-balcao">
            {a.mime === 'application/pdf'
              ? <span className="grid aspect-[3/4] place-items-center font-semibold">Abrir PDF {i + 1}</span>
              : <img src={url(a.id)} alt={`Foto ${i + 1} do bilhete oficial`} loading="lazy" className="aspect-[3/4] w-full object-cover" />}
          </a>
          {a.aposSorteio && <p className="mt-1 text-[0.9375rem] font-bold text-falta">Publicada depois do sorteio</p>}
          {acao?.(a.id)}
        </li>
      ))}
    </ul>
  );
}

export function Historico({ b }: { b: B }) {
  return (
    <ol className="divide-y divide-linha">
      {b.historico.map((h, i) => (
        <li key={i} className="py-3 first:pt-0 last:pb-0">
          <p className="[overflow-wrap:anywhere]">{h.texto}</p>
          <p className="text-[0.9375rem] text-lapis">{h.autor}, {diaHora(h.em)}</p>
        </li>
      ))}
    </ol>
  );
}
