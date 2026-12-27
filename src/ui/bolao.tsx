import type { ReactNode } from 'react';
import type { BolaoCompleto, BolaoPublico } from '../../server/boloes.ts';
import { LOTERIAS, trevosDe } from '../../shared/loterias.ts';
import { arquivo } from '../links.ts';
import { diaHora, diaLongo, falta, hora, plural, reais } from '../formato.ts';
import { NOME_STATUS, Papel } from './base.tsx';
import { NOME_EXTRA } from '../paginas/Resultados.tsx';
import { Trevo } from './marca.tsx';
import { Dezenas, MapaVolante, Sorteados } from './volante.tsx';

type B = BolaoCompleto | BolaoPublico;

/** Próximo concurso de uma loteria, como a consulta devolve. `especial` traz o nome da Mega da Virada. */
export interface ProximoConcurso { concurso: number; data: string; especial: string | null }
/** Concurso e data do sorteio, prontos para os campos do formulário. No domingo e na virada do ano, o sorteio é de manhã. */
export const camposDoProximo = ({ concurso, data }: ProximoConcurso) => ({
  concurso: String(concurso), sorteio: `${data}T${data.endsWith('-01-01') || new Date(`${data}T12:00:00-03:00`).getUTCDay() === 0 ? '11:00' : '21:00'}`,
});
export const encerrado = (b: { status: string }) => b.status !== 'aberto';

export function FaixaBolao({ b, topo, acoes }: { b: B; topo: ReactNode; acoes?: ReactNode }) {
  const l = LOTERIAS[b.loteria];
  const r = b.resultado;
  const situacao = b.status === 'aberto' ? `${NOME_STATUS.aberto}, ${falta(b.sorteioEm)}` : NOME_STATUS[b.status];
  return (
    <header className="relative overflow-hidden" style={{ background: l.cor, color: l.corTexto }}>
      <Trevo loteria={b.loteria} tamanho={420} fundo={l.cor} className="pointer-events-none absolute -top-14 -right-24 opacity-10 max-sm:hidden" />
      <div className="relative mx-auto max-w-6xl px-4 pt-3 pb-8">
        <div className="mb-5 flex min-h-11 items-center justify-between gap-3">{topo}</div>
        <p className="flex items-center gap-2.5 text-lg font-semibold"><Trevo loteria={b.loteria} tamanho={32} fundo={l.cor} />{l.nome}{b.concurso ? `, concurso ${b.concurso}` : ''}</p>
        <h1 className="mt-2 max-w-3xl text-3xl [overflow-wrap:anywhere] sm:text-[2.5rem]">{b.titulo}</h1>
        <p className="mt-3 text-lg"><span className="inline-block first-letter:uppercase">{diaLongo(b.sorteioEm)}, às {hora(b.sorteioEm)}</span><br /><strong className="font-semibold">{situacao}</strong></p>
        {r && (
          <div className="mt-5">
            <p className="mb-2 font-semibold">{r.dezenas2 ? 'Primeiro sorteio' : 'Números sorteados'}</p>
            <Sorteados l={l} dezenas={r.dezenas} naFaixa />
            {r.dezenas2 && <><p className="mt-3 mb-2 font-semibold">Segundo sorteio</p><Sorteados l={l} dezenas={r.dezenas2} naFaixa /></>}
            {r.extra && l.extra && <p className="mt-3">{NOME_EXTRA[l.extra]}: <strong>{r.extra}</strong></p>}
          </div>
        )}
        {acoes && <div className="mt-6 flex flex-wrap gap-2">{acoes}</div>}
      </div>
    </header>
  );
}

/** Volante com todos os jogos da turma somados. */
export function Mapa({ b }: { b: B }) {
  const r = b.resultado;
  return <MapaVolante l={LOTERIAS[b.loteria]} jogos={b.jogos.map((j) => j.dezenas)} sorteados={r ? [r.dezenas, ...(r.dezenas2 ? [r.dezenas2] : [])] : []} />;
}

/** Prestação de contas em linhas somadas, como em um extrato. */
export function Contas({ b }: { b: B }) {
  const t = b.totais;
  const linha = (nome: string, valor: string, detalhe?: string, forte?: boolean) => (
    <div className={`flex items-baseline justify-between gap-4 py-2 ${forte ? 'border-t border-tinta text-lg font-bold' : 'border-t border-linha first:border-0'}`}>
      <dt>{nome}{detalhe && <span className="block text-[0.9375rem] font-normal text-lapis">{detalhe}</span>}</dt>
      <dd className="whitespace-nowrap">{valor}</dd>
    </div>
  );
  return (
    <Papel>
      <h2 className="mb-2 text-xl">Contas do bolão</h2>
      <dl>
        {linha('Arrecadado', reais(t.arrecadado), `${plural(t.cotasPagas, 'cota paga', 'cotas pagas')} de ${reais(b.valorCota)}${b.status === 'aberto' && t.cotas > t.cotasPagas ? `, de ${t.cotas} reservadas` : ''}`)}
        {t.aDevolver > 0 && linha('A devolver', `− ${reais(t.aDevolver)}`, 'cotas pagas que alguém tirou')}
        {linha('Custo dos jogos', `− ${reais(t.custoJogos)}`, plural(b.jogos.length, 'jogo registrado', 'jogos registrados'))}
        {b.outrosCustos > 0 && linha('Outros custos', `− ${reais(b.outrosCustos)}`)}
        {linha(t.saldo < 0 ? 'Falta para cobrir os jogos' : 'Saldo', reais(Math.abs(t.saldo)), undefined, true)}
      </dl>
      {b.status === 'apurado' && b.premio !== null && (
        <div className="nota mt-4">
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
        <li key={j.id} className="flex items-start gap-2 py-4 first:pt-0 last:pb-0">
          <span className="w-7 shrink-0 pt-1.5 text-lapis" aria-label={`Jogo ${i + 1}`}>{i + 1}.</span>
          <div className="min-w-0 flex-1 space-y-2">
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
          <a href={arquivo(url(a.id))} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-linha bg-balcao">
            {a.mime === 'application/pdf'
              ? <span className="grid aspect-[3/4] place-items-center font-semibold">Abrir PDF {i + 1}</span>
              : <img src={arquivo(url(a.id))} alt={`Foto ${i + 1} do bilhete oficial`} loading="lazy" className="aspect-[3/4] w-full object-cover" />}
          </a>
          {a.aposSorteio && <p className="mt-1 text-[0.9375rem] font-bold text-falta">Publicada depois do sorteio</p>}
          {acao?.(a.id)}
        </li>
      ))}
    </ul>
  );
}

export function Historico({ b }: { b: Pick<B, 'historico'> }) {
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
