import { useState } from 'react';
import type { BolaoCompleto } from '../../server/boloes.ts';
import { LOTERIAS, MESES, gerarJogo, precoJogo, trevosDe, validarJogo } from '../../shared/loterias.ts';
import { api } from '../api.ts';
import { plural, reais } from '../formato.ts';
import { Abas, Campo, Dialogo, useAcao } from '../ui/base.tsx';
import { VolanteMarcar, coresLoteria } from '../ui/volante.tsx';

type Modo = 'volante' | 'lista' | 'aleatorio';

/** Sorteio sem viés, com o gerador seguro do navegador. */
function sortear(n: number): number {
  const limite = Math.floor(0x1_0000_0000 / n) * n;
  const v = new Uint32Array(1);
  do crypto.getRandomValues(v); while (v[0]! >= limite);
  return v[0]! % n;
}

export function DialogoJogos({ b, aoFechar, setDados }: { b: BolaoCompleto; aoFechar: () => void; setDados: (b: BolaoCompleto) => void }) {
  const l = LOTERIAS[b.loteria];
  const { ocupado, executar } = useAcao();
  const [modo, setModo] = useState<Modo>('volante');
  const [marcados, setMarcados] = useState<(number | null)[]>([]);
  const [texto, setTexto] = useState('');
  const [quantos, setQuantos] = useState(1);
  const [tamanho, setTamanho] = useState(l.min);
  const [extra, setExtra] = useState(l.extra === 'trevos' ? '1 2' : '');

  const cheios = marcados.filter((n): n is number => n !== null);
  const linhas = texto.split('\n').filter((x) => /\d/.test(x)).map((x) => x.split(/[^0-9]+/).filter(Boolean).map(Number));
  const jogos = modo === 'volante' ? (cheios.length ? [cheios] : []) : linhas;

  let problema = '';
  let custo = 0;
  for (const [i, dezenas] of jogos.entries()) {
    try {
      const j = validarJogo(l, { dezenas, extra });
      custo += precoJogo(l, j.dezenas.length, j.extra);
    } catch (e) {
      problema = `${modo === 'lista' ? `Linha ${i + 1}: ` : ''}${(e as Error).message}`;
      break;
    }
  }
  async function salvar(continuar: boolean) {
    const ok = await executar(async () => setDados(await api('POST', `/api/boloes/${b.id}/jogos`, { jogos: jogos.map((dezenas) => ({ dezenas, extra: extra || null })) })), `${plural(jogos.length, 'jogo registrado', 'jogos registrados')}.`);
    if (!ok) return;
    setMarcados([]);
    setTexto('');
    if (!continuar) aoFechar();
  }
  const trevos = trevosDe(extra);
  return (
    <Dialogo titulo={`Registrar jogos da ${l.nome}`} aoFechar={aoFechar} largo>
      <div className="space-y-5">
        <Abas rotulo="Como registrar" atual={modo} trocar={setModo} abas={[{ id: 'volante', nome: 'Volante' }, { id: 'lista', nome: 'Colar lista' }, { id: 'aleatorio', nome: 'Aleatórios' }]} />

        {modo === 'volante' && <VolanteMarcar l={l} marcados={marcados} mudar={setMarcados} />}
        {modo === 'aleatorio' && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-32"><Campo rotulo="Jogos"><input className="campo" type="number" min={1} max={100} value={quantos} onChange={(e) => setQuantos(Number(e.target.value))} /></Campo></div>
            {l.min !== l.max && <div className="w-44"><Campo rotulo="Números por jogo"><select className="campo" value={tamanho} onChange={(e) => setTamanho(Number(e.target.value))}>{Array.from({ length: l.max - l.min + 1 }, (_, i) => l.min + i).map((n) => <option key={n} value={n}>{n}</option>)}</select></Campo></div>}
            <button type="button" className="botao" onClick={() => {
              const total = Math.min(100, Math.max(1, Math.floor(quantos) || 1));
              setTexto(Array.from({ length: total }, () => gerarJogo(l, tamanho, sortear).map((n) => String(n).padStart(l.colunas ? 1 : 2, '0')).join(' ')).join('\n'));
              setModo('lista');
            }}>Gerar para revisar</button>
            <p className="w-full text-lapis">Os jogos gerados precisam ser apostados na lotérica ou no aplicativo da Caixa. Aqui eles só ficam registrados.</p>
          </div>
        )}
        {modo === 'lista' && (
          <Campo rotulo="Um jogo por linha" dica="Separe os números com espaço, vírgula ou traço.">
            <textarea className="campo min-h-48" value={texto} onChange={(e) => setTexto(e.target.value)} />
          </Campo>
        )}

        {modo !== 'aleatorio' && l.extra === 'mes' && <Campo rotulo="Mês da sorte"><select className="campo" value={extra} onChange={(e) => setExtra(e.target.value)}><option value="">Escolha o mês</option>{MESES.map((m) => <option key={m}>{m}</option>)}</select></Campo>}
        {modo !== 'aleatorio' && l.extra === 'time' && <Campo rotulo="Time do coração"><input className="campo" value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={40} /></Campo>}
        {modo !== 'aleatorio' && l.extra === 'trevos' && (
          <fieldset><legend className="mb-1 font-semibold">Trevos</legend><div className="grid max-w-xs grid-cols-6 gap-1" style={coresLoteria(l)}>
            {[1, 2, 3, 4, 5, 6].map((t) => <button key={t} type="button" aria-pressed={trevos.includes(t)} className={`casa aspect-auto min-h-11 ${trevos.includes(t) ? 'border-(--lot) bg-(--lot) text-(--lot-texto)' : 'border-contorno hover:bg-balcao'}`} onClick={() => setExtra((trevos.includes(t) ? trevos.filter((x) => x !== t) : [...trevos, t]).sort().join(' '))}>{t}</button>)}
          </div></fieldset>
        )}

        {modo !== 'aleatorio' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-linha pt-4">
            <p aria-live="polite" className="min-w-52 flex-1">
              {!jogos.length ? (modo === 'volante' ? `Marque ${l.min === l.max ? l.min : `de ${l.min} a ${l.max}`} números.` : 'Cole os jogos acima.')
                : problema || <><strong>{modo === 'volante' ? plural(cheios.length, 'número', 'números') : plural(jogos.length, 'jogo', 'jogos')}</strong>, {reais(custo)}</>}
            </p>
            {modo === 'volante' && <button type="button" className="botao" disabled={ocupado || !jogos.length || Boolean(problema)} onClick={() => void salvar(true)}>Registrar e marcar outro</button>}
            <button type="button" className="botao botao-principal" disabled={ocupado || !jogos.length || Boolean(problema)} onClick={() => void salvar(false)}>{jogos.length > 1 ? `Registrar ${jogos.length} jogos` : 'Registrar jogo'}</button>
          </div>
        )}
      </div>
    </Dialogo>
  );
}
