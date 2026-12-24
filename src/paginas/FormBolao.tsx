import { ArrowLeft } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { BolaoCompleto } from '../../server/boloes.ts';
import { LISTA_LOTERIAS, LOTERIAS, precoJogo, type LoteriaId } from '../../shared/loterias.ts';
import { api, useDados } from '../api.ts';
import { centavos, diaDe, doCampo, paraCampo, plural, reais, valorCampo } from '../formato.ts';
import { Campo, CamposPix, Carregando, Papel, useAcao, useAviso } from '../ui/base.tsx';
import { camposDoProximo, type ProximoConcurso } from '../ui/bolao.tsx';
import { Trevo } from '../ui/marca.tsx';
import type { DadosTurma } from './Turma.tsx';

interface Sugestao { titulo: string; loteria: LoteriaId; concurso: string; sorteio: string; pagar: string }
/** A Mega da Virada ganha destaque quando é o próximo concurso da Mega-Sena. */
function Especial({ usar }: { usar: (s: Sugestao) => void }) {
  const { dados } = useDados<{ proximo: ProximoConcurso | null }>('/api/loterias/megasena/proximo');
  const p = dados?.proximo;
  if (!p?.especial) return null;
  const titulo = p.especial;
  const { cor, corTexto } = LOTERIAS.megasena;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-4 rounded-2xl p-4 sm:px-6" style={{ background: cor, color: corTexto }}>
      <Trevo loteria="megasena" tamanho={48} fundo={cor} />
      <div className="min-w-52 flex-1"><p className="text-lg font-bold">{titulo}</p><p>Concurso {p.concurso}, com sorteio em {diaDe(p.data)}. O prazo sugerido para pagar deixa um dia para registrar os jogos.</p></div>
      <button type="button" className="botao botao-faixa-cheio" onClick={() => usar({ titulo, loteria: 'megasena', ...camposDoProximo(p), pagar: paraCampo(new Date(+new Date(`${p.data}T20:00:00-03:00`) - 2 * 86_400_000)) })}>Usar estes dados</button>
    </div>
  );
}

export function FormBolao() {
  const { id, turmaId } = useParams();
  return id ? <Editar id={id} /> : <Novo turmaId={turmaId!} />;
}
function Novo({ turmaId }: { turmaId: string }) {
  const { dados: g, erro, recarregar } = useDados<DadosTurma>(`/api/turmas/${turmaId}`);
  return g ? <Formulario turma={g} /> : <Carregando erro={erro} tentar={recarregar} />;
}
function Editar({ id }: { id: string }) {
  const { dados: b, erro, recarregar } = useDados<BolaoCompleto>(`/api/boloes/${id}`);
  return b ? <Formulario b={b} /> : <Carregando erro={erro} tentar={recarregar} />;
}

function Formulario({ b, turma }: { b?: BolaoCompleto; turma?: DadosTurma }) {
  const ir = useNavigate();
  const avisar = useAviso();
  const { ocupado, executar } = useAcao();
  const ativos = turma?.pessoas.filter((p) => p.ativo).length ?? 0;
  const [f, setF] = useState({
    titulo: b?.titulo ?? '', loteria: b?.loteria ?? ('megasena' as LoteriaId), concurso: b?.concurso ? String(b.concurso) : '',
    sorteio: b ? paraCampo(b.sorteioEm) : '', pagar: b ? paraCampo(b.pagarAte) : '',
    cota: b ? valorCampo(b.valorCota) : '', custos: b?.outrosCustos ? valorCampo(b.outrosCustos) : '', recado: b?.recado ?? '', todos: false,
  });
  const [outroPix, setOutroPix] = useState(Boolean(b?.pixProprio));
  const mudar = (m: Partial<typeof f>) => setF((x) => ({ ...x, ...m }));
  const l = LOTERIAS[f.loteria];
  // Depois do sorteio, só nome, prazo, valores e recado ainda podem mudar.
  const sorteou = Boolean(b) && +new Date(b!.sorteioEm) <= Date.now();

  function buscarProximo() {
    void executar(async () => {
      const { proximo } = await api<{ proximo: ProximoConcurso | null }>('GET', `/api/loterias/${f.loteria}/proximo`);
      if (!proximo) return avisar('As fontes de resultado não responderam. Preencha o concurso e a data à mão.', true);
      mudar({ ...camposDoProximo(proximo), titulo: f.titulo || (proximo.especial ?? '') });
      avisar('Concurso e data preenchidos. Confira o horário do sorteio.');
    });
  }

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const doPix = new FormData(e.currentTarget);
    const pix = Object.fromEntries(['pixTipo', 'pixChave', 'pixTitular', 'pixCidade'].map((c) => [c, outroPix ? doPix.get(c) : '']));
    if (outroPix && (!pix.pixTipo || !pix.pixChave)) return avisar('Escolha o tipo e informe a chave Pix, ou desmarque a opção.', true);
    const valorCota = centavos(f.cota);
    const outrosCustos = f.custos.trim() ? centavos(f.custos) : 0;
    if (valorCota === null || valorCota < 100) return avisar('Informe o valor da cota, a partir de R$ 1,00.', true);
    if (outrosCustos === null) return avisar('O valor de outros custos não foi entendido. Use o formato 10,00.', true);
    const corpo = {
      titulo: f.titulo, loteria: f.loteria, concurso: f.concurso ? Number(f.concurso) : null,
      sorteioEm: doCampo(f.sorteio), pagarAte: doCampo(f.pagar), valorCota, outrosCustos, recado: f.recado, ...pix,
    };
    void executar(async () => {
      if (b) { await api('PUT', `/api/boloes/${b.id}`, corpo); await ir(`/boloes/${b.id}`); }
      else {
        const novo = await api('POST', `/api/turmas/${turma!.id}/boloes`, { ...corpo, incluirTodos: f.todos });
        await ir(`/boloes/${novo.id}`, { replace: true });
      }
    }, b ? 'Bolão salvo.' : 'Bolão criado.');
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-4">
      <Link to={b ? `/boloes/${b.id}` : `/turmas/${turma!.id}`} className="mb-3 inline-flex min-h-11 items-center gap-2 font-semibold text-lapis hover:text-tinta"><ArrowLeft size={20} aria-hidden /> {b ? b.titulo : turma!.nome}</Link>
      <h1 className="mb-5 text-3xl">{b ? 'Editar bolão' : 'Novo bolão'}</h1>
      {!b && <Especial usar={mudar} />}
      <Papel>
        <form onSubmit={enviar} className="space-y-5">
          <Campo rotulo="Nome do bolão"><input className="campo" value={f.titulo} onChange={(e) => mudar({ titulo: e.target.value })} maxLength={80} required /></Campo>
          {sorteou && <p className="nota nota-alerta">O sorteio já aconteceu. Loteria, concurso e data não podem mais mudar.</p>}
          <fieldset disabled={sorteou || Boolean(b?.jogos.length)}>
            <legend className="mb-2 font-semibold">Loteria</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {LISTA_LOTERIAS.map((o) => (
                <label key={o.id} className="relative flex min-h-14 items-center gap-2.5 rounded-xl px-3 leading-tight font-semibold outline-offset-2 has-checked:outline-3 has-checked:outline-tinta has-focus-visible:outline-3 has-focus-visible:outline-[#4c93ef] has-disabled:opacity-50" style={{ background: o.cor, color: o.corTexto }}>
                  <input type="radio" name="loteria" className="absolute inset-0 cursor-pointer opacity-0" checked={f.loteria === o.id} onChange={() => mudar({ loteria: o.id, concurso: '', sorteio: '' })} />
                  <Trevo loteria={o.id} tamanho={28} fundo={o.cor} />{o.nome}
                </label>
              ))}
            </div>
            <p className="mt-2 text-lapis">{b?.jogos.length ? 'Remova os jogos registrados para trocar a loteria.' : `Aposta simples de ${plural(l.base, 'número', 'números')}: ${reais(precoJogo(l, l.base, l.extra === 'trevos' ? '1 2' : null))}.`}</p>
          </fieldset>
          <div className="grid items-end gap-4 sm:grid-cols-2">
            <Campo rotulo="Concurso (opcional)"><input className="campo" inputMode="numeric" pattern="[0-9]{1,5}" disabled={sorteou} value={f.concurso} onChange={(e) => mudar({ concurso: e.target.value })} /></Campo>
            <button type="button" className="botao" disabled={ocupado || sorteou} onClick={buscarProximo}>Buscar próximo concurso</button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Data e hora do sorteio" dica="Horário de Brasília."><input className="campo" type="datetime-local" disabled={sorteou} value={f.sorteio} onChange={(e) => mudar({ sorteio: e.target.value })} required /></Campo>
            <Campo rotulo="Pagar até" dica="Deixe folga para registrar os jogos."><input className="campo" type="datetime-local" value={f.pagar} max={f.sorteio || undefined} onChange={(e) => mudar({ pagar: e.target.value })} required /></Campo>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Valor da cota (R$)"><input className="campo" inputMode="decimal" placeholder="20,00" value={f.cota} onChange={(e) => mudar({ cota: e.target.value })} required /></Campo>
            <Campo rotulo="Outros custos (R$, opcional)" dica="Como a taxa de bolão da lotérica."><input className="campo" inputMode="decimal" value={f.custos} onChange={(e) => mudar({ custos: e.target.value })} /></Campo>
          </div>
          <Campo rotulo="Recado para os participantes (opcional)" dica="Combine aqui o que fazer com o saldo e com prêmios pequenos."><textarea className="campo min-h-24" value={f.recado} onChange={(e) => mudar({ recado: e.target.value })} maxLength={1000} /></Campo>
          <div className="space-y-4">
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-caneta" checked={outroPix} onChange={(e) => setOutroPix(e.target.checked)} /> Receber em uma chave Pix só deste bolão</label>
            {outroPix ? <CamposPix pix={b?.pixProprio} /> : <p className="text-lapis">{turma ? (turma.temPix ? 'Sem marcar, vale a chave Pix da turma.' : 'A turma está sem chave Pix. Marque para informar a sua.') : 'Sem marcar, vale a chave Pix da turma, se houver.'}</p>}
          </div>
          {!b && ativos > 0 && (
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-caneta" checked={f.todos} onChange={(e) => mudar({ todos: e.target.checked })} /> {ativos === 1 ? 'Incluir a pessoa ativa' : `Incluir as ${ativos} pessoas ativas`} da turma com 1 cota. Sem isso, cada um entra pelo link se quiser</label>
          )}
          <button className="botao botao-principal w-full" disabled={ocupado}>{b ? 'Salvar bolão' : 'Criar bolão'}</button>
        </form>
      </Papel>
    </main>
  );
}
