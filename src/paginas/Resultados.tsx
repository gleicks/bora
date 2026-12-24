import { ArrowLeft, ChevronLeft, ChevronRight, ListChecks } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ResultadoCaixa } from '../../server/caixa.ts';
import { acertouExtra, contarAcertos, LOTERIAS, premioEstimado, trevosDe, validarJogo, type Loteria, type LoteriaId } from '../../shared/loterias.ts';
import { ErroApi, useDados } from '../api.ts';
import { diaDe, emLista, plural, reais, reaisCurto } from '../formato.ts';
import { Campo, Carregando, Dialogo, Papel } from '../ui/base.tsx';
import { Trevo } from '../ui/marca.tsx';
import { CampoExtra, Sorteados, VolanteMarcar } from '../ui/volante.tsx';

export interface ItemResultado { loteria: LoteriaId; resultado: ResultadoCaixa | null }
export const NOME_EXTRA = { mes: 'Mês da sorte', time: 'Time do coração', trevos: 'Trevos' } as const;

export const NOME_FONTE = {
  caixa: 'Portal Loterias Caixa',
  aberta: 'API aberta Loterias Caixa (não oficial)',
  manual: 'Digitado pelo organizador',
} as const;

function Dezenas({ l, r, naFaixa }: { l: Loteria; r: ResultadoCaixa; naFaixa?: boolean }) {
  return (
    <div className="space-y-3">
      {r.dezenas2 && <p className="mb-1 text-[0.9375rem] font-semibold">Primeiro sorteio</p>}
      <Sorteados l={l} dezenas={r.dezenas} naFaixa={naFaixa} />
      {r.dezenas2 && <><p className="mb-1 text-[0.9375rem] font-semibold">Segundo sorteio</p><Sorteados l={l} dezenas={r.dezenas2} naFaixa={naFaixa} /></>}
      {r.extra && l.extra && <p className="text-[0.9375rem]">{NOME_EXTRA[l.extra]}: <strong>{r.extra}</strong></p>}
    </div>
  );
}

export function CartaoResultado({ loteria, resultado: r }: ItemResultado) {
  const l = LOTERIAS[loteria];
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-linha bg-papel">
      <header className="flex items-center gap-3 px-4 py-3" style={{ background: l.cor, color: l.corTexto }}>
        <Trevo loteria={loteria} tamanho={34} fundo={l.cor} />
        <h2 className="flex-1 text-lg">{l.nome}</h2>
        {r && <p className="text-right text-[0.9375rem] leading-tight font-medium">{r.concurso}{r.data && <span className="block">{diaDe(r.data)}</span>}</p>}
      </header>
      {r ? (
        <>
          <div className="flex-1 p-4"><Dezenas l={l} r={r} /></div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-linha px-4 py-3">
            <p>{r.acumulou ? <strong>Acumulou</strong> : <strong>{plural(r.faixas[0]?.ganhadores ?? 0, 'ganhador', 'ganhadores')}</strong>}
              {r.proximo?.estimativa && <span className="block text-[0.9375rem] text-lapis">Próximo, {diaDe(r.proximo.data).slice(0, 5)}: {reaisCurto(r.proximo.estimativa)}</span>}</p>
            <Link className="link inline-flex min-h-11 items-center" to={`/resultados/${loteria}`} aria-label={`Ver premiação da ${l.nome}`}>Ver premiação</Link>
          </div>
        </>
      ) : <p className="p-4 text-lapis">Sem resposta das fontes agora. Tente de novo em instantes.</p>}
    </article>
  );
}

export function Resultados() {
  const { dados, erro, recarregar } = useDados<ItemResultado[]>('/api/loterias');
  return (
    <main className="mx-auto max-w-6xl px-4 py-5 sm:py-8">
      <h1 className="text-3xl">Resultados</h1>
      <p className="mt-1 mb-6 text-lapis">Último concurso de cada loteria.</p>
      {!dados ? <Carregando erro={erro} tentar={recarregar} />
        : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{dados.map((i) => <CartaoResultado key={i.loteria} {...i} />)}</div>}
    </main>
  );
}

export function Resultado() {
  const { loteria, concurso } = useParams();
  const l = Object.hasOwn(LOTERIAS, loteria ?? '') ? LOTERIAS[loteria as LoteriaId] : null;
  if (!l) return <Carregando erro={new ErroApi('Esta loteria não existe.', 404)} />;
  return <Concurso key={l.id} l={l} concurso={concurso} />;
}

/** O que um jogo fez neste sorteio, em uma frase. */
function acertosDe(l: Loteria, jogo: { dezenas: number[]; extra: string | null }, r: ResultadoCaixa): string {
  const em = (sorteio: number[]) => plural(contarAcertos(l, jogo.dezenas, sorteio), 'acerto', 'acertos');
  const trevos = trevosDe(r.extra).filter((t) => trevosDe(jogo.extra).includes(t)).length;
  return emLista([
    r.dezenas2 ? `${em(r.dezenas)} no primeiro sorteio` : em(r.dezenas),
    ...(r.dezenas2 ? [`${em(r.dezenas2)} no segundo`] : []),
    ...(l.extra === 'trevos' ? [plural(trevos, 'trevo certo', 'trevos certos')] : []),
    ...(acertouExtra(l, jogo.extra, r.extra) ? [l.extra === 'mes' ? 'o mês da sorte' : 'o time do coração'] : []),
  ]);
}

/** Confere na tela um jogo que não está em nenhum bolão. */
function ConferirJogo({ l, r, aoFechar }: { l: Loteria; r: ResultadoCaixa; aoFechar: () => void }) {
  const [marcados, setMarcados] = useState<(number | null)[]>([]);
  const [extra, setExtra] = useState('');
  const dezenas = marcados.filter((n): n is number => n !== null);
  let jogo: ReturnType<typeof validarJogo> | null = null;
  let falta = '';
  try { jogo = validarJogo(l, { dezenas, extra }); } catch (e) { falta = (e as Error).message; }
  const premio = jogo && premioEstimado(l, [jogo], r);
  return (
    <Dialogo titulo={`Conferir um jogo da ${l.nome}`} aoFechar={aoFechar} largo>
      <div className="space-y-5">
        <p>Marque os números do seu bilhete para o concurso {r.concurso}. Nada fica salvo.</p>
        <VolanteMarcar l={l} marcados={marcados} mudar={setMarcados} />
        <CampoExtra l={l} extra={extra} mudar={setExtra} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-linha pt-4">
          <p aria-live="polite" className="min-w-52 flex-1">
            {!dezenas.length ? `Marque ${l.min === l.max ? l.min : `de ${l.min} a ${l.max}`} números.` : !jogo ? falta
              : <><strong>{acertosDe(l, jogo, r)}.</strong> {premio === null ? 'Compare com a tabela de premiação deste concurso.' : premio ? <>Pela tabela da Caixa, este jogo paga <strong>{reais(premio)}</strong>.</> : 'Este jogo não foi premiado.'}</>}
          </p>
          {dezenas.length > 0 && <button type="button" className="botao" onClick={() => { setMarcados([]); setExtra(''); }}>Limpar</button>}
        </div>
        <p className="text-[0.9375rem] text-lapis">Confira sempre o bilhete na lotérica ou no site da Caixa.</p>
      </div>
    </Dialogo>
  );
}

function Concurso({ l, concurso }: { l: Loteria; concurso?: string }) {
  const ir = useNavigate();
  const [conferindo, setConferindo] = useState(false);
  const base = `/resultados/${l.id}`;
  const { dados: r, erro, recarregar } = useDados<ResultadoCaixa>(`/api/loterias/${l.id}/resultado${concurso ? `/${concurso}` : ''}`);
  const buscar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void ir(`${base}/${Number(new FormData(e.currentTarget).get('concurso'))}`);
  };
  const temProximo = r?.proximo && +new Date(`${r.proximo.data}T23:59:00-03:00`) < Date.now();
  return (
    <>
      <header style={{ background: l.cor, color: l.corTexto }}>
        <div className="mx-auto max-w-6xl px-4 pt-3 pb-8">
          <Link to="/resultados" className="mb-4 inline-flex min-h-11 items-center gap-2 font-semibold"><ArrowLeft size={20} aria-hidden /> Resultados</Link>
          <div className="flex items-center gap-4">
            <Trevo loteria={l.id} tamanho={56} fundo={l.cor} />
            <div><h1 className="text-3xl">{l.nome}</h1>{r && <p className="font-medium">Concurso {r.concurso}{r.data && `, ${diaDe(r.data)}`}</p>}</div>
          </div>
          {r && <div className="mt-6"><Dezenas l={l} r={r} naFaixa /></div>}
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <form key={concurso} onSubmit={buscar} className="flex items-end gap-2">
            <div className="w-36"><Campo rotulo="Concurso"><input className="campo" name="concurso" inputMode="numeric" pattern="[1-9][0-9]{0,4}" title="Só o número do concurso" defaultValue={r?.concurso ?? concurso} required /></Campo></div>
            <button className="botao">Buscar</button>
          </form>
          {r && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="botao" onClick={() => setConferindo(true)}><ListChecks size={18} aria-hidden /> Conferir um jogo</button>
              {r.concurso > 1 && <Link className="botao" to={`${base}/${r.concurso - 1}`}><ChevronLeft size={18} aria-hidden /> Anterior</Link>}
              {concurso && temProximo && <Link className="botao" to={`${base}/${r.concurso + 1}`}>Seguinte <ChevronRight size={18} aria-hidden /></Link>}
            </div>
          )}
        </div>
        {!r ? <Carregando erro={erro} tentar={recarregar} /> : (
          <Papel>
            <h2 className="mb-3 text-xl">Premiação</h2>
            <table className="w-full text-left max-[359px]:text-sm">
              <thead className="text-[0.9375rem] text-lapis max-[359px]:text-[0.8125rem]"><tr><th className="py-2 font-medium">Faixa</th><th className="py-2 text-right font-medium">Ganhadores</th><th className="py-2 text-right font-medium">Prêmio de cada um</th></tr></thead>
              <tbody className="divide-y divide-linha border-t border-linha">
                {r.faixas.map((f, i) => (
                  <tr key={i}>
                    <td className="py-3 pr-3 font-semibold">{f.nome}{r.dezenas2 && <span className="block text-[0.9375rem] font-normal text-lapis">{f.sorteio === 1 ? 'Primeiro sorteio' : 'Segundo sorteio'}</span>}</td>
                    <td className="py-3 text-right">{f.ganhadores.toLocaleString('pt-BR')}</td>
                    <td className={`py-3 pl-3 text-right max-[359px]:pl-2 ${f.ganhadores ? 'whitespace-nowrap' : ''}`}>{f.ganhadores ? reais(f.valor) : 'Sem ganhador'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {r.proximo && <p className="nota mt-5">{r.acumulou && <><strong>Acumulou.</strong> </>}Próximo concurso em {diaDe(r.proximo.data)}{r.proximo.estimativa && <>, com prêmio estimado de <strong>{reaisCurto(r.proximo.estimativa)}</strong></>}.</p>}
            <p className="mt-4 text-[0.9375rem] text-lapis">{r.local && `Sorteio em ${r.local}. `}Fonte: {NOME_FONTE[r.fonte]}. Confira sempre o bilhete na lotérica ou no site da Caixa.</p>
          </Papel>
        )}
      </main>
      {conferindo && r && <ConferirJogo l={l} r={r} aoFechar={() => setConferindo(false)} />}
    </>
  );
}
