import { ArrowLeft } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { EventoGestao } from '../../server/eventos.ts';
import { CAMPOS_CHURRASCO, CAMPOS_PRECO, FONTE_CHURRASCO, PADRAO_CHURRASCO, type Precos } from '../../shared/churrasco.ts';
import { termos } from '../../shared/jogos.ts';
import { EVENTOS, IDS_EVENTOS, type TipoEvento } from '../../shared/modulos.ts';
import { proximoAniversario } from '../../shared/sessoes.ts';
import { api, ErroApi, useDados } from '../api.ts';
import { centavos, doCampo, paraCampo, valorCampo } from '../formato.ts';
import { Campo, CamposPix, Carregando, Papel, useAcao, useAviso } from '../ui/base.tsx';
import { COM_ITENS } from '../ui/evento.tsx';
import { FormCampanha } from './Campanha.tsx';
import type { DadosTurma } from './Turma.tsx';

export function FormEvento() {
  const { id, turmaId, tipo } = useParams();
  if (id) return <Editar id={id} />;
  if (!IDS_EVENTOS.includes(tipo as TipoEvento)) return <Carregando erro={new ErroApi('Este tipo de evento não existe.', 404)} />;
  return <Novo turmaId={turmaId!} tipo={tipo as TipoEvento} />;
}
function Novo({ turmaId, tipo }: { turmaId: string; tipo: TipoEvento }) {
  const { dados: g, erro, recarregar } = useDados<DadosTurma>(`/api/turmas/${turmaId}`);
  if (!g) return <Carregando erro={erro} tentar={recarregar} />;
  return tipo === 'jogo' ? <FormCampanha turma={g} /> : <Formulario key={tipo} tipo={tipo} turma={g} />;
}
function Editar({ id }: { id: string }) {
  const { dados: e, erro, recarregar } = useDados<EventoGestao>(`/api/eventos/${id}`);
  return e ? <Formulario tipo={e.modulo} e={e} /> : <Carregando erro={erro} tentar={recarregar} />;
}

/** Dia escolhido em uma enquete, no formato do campo de data. */
export const dataDaEnquete = (busca: URLSearchParams) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.exec(busca.get('em') ?? '')?.[0] ?? null;

const DICAS: Partial<Record<TipoEvento, string>> = { churrasco: 'Como Churrasco de domingo.', almoco: 'Como Almoço de Páscoa.', amigo: 'Como Amigo secreto da família.', vaquinha: 'O nome do presente, como Bicicleta da Ana.' };

function Formulario({ tipo, e, turma }: { tipo: TipoEvento; e?: EventoGestao; turma?: DadosTurma }) {
  const ir = useNavigate();
  const [busca] = useSearchParams();
  const avisar = useAviso();
  const { ocupado, executar } = useAcao();
  const [de, setDe] = useState(busca.get('para') ?? '');
  const info = EVENTOS[tipo];
  const aniversario = tipo === 'festa' || tipo === 'vaquinha';
  const comItens = COM_ITENS.includes(tipo);
  const pessoa = turma?.pessoas.find((p) => p.id === de);
  const pessoas = turma?.pessoas.filter((p) => (p.ativo || p.temConta) && !(tipo === 'vaquinha' && p.id === turma.minhaPessoaId)) ?? [];
  // Quem já tem a data cadastrada preenche o formulário sozinho.
  const niver = pessoa?.nascDia && pessoa.nascMes ? `${proximoAniversario(pessoa.nascDia, pessoa.nascMes).data}T${tipo === 'festa' ? '16:00' : '12:00'}` : '';
  const primeiro = pessoa?.nome.split(' ')[0];
  // Nulo enquanto a pessoa não mexe no campo. Depois disso, trocar o aniversariante não apaga o que ela escreveu.
  const [titulo, setTitulo] = useState<string | null>(e?.titulo ?? busca.get('titulo'));
  const [em, setEm] = useState<string | null>(e ? paraCampo(e.em) : dataDaEnquete(busca));
  const d = e?.dados;
  const dinheiro = (v?: number) => (v ? valorCampo(v) : '');

  function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const t = (c: string) => String(f.get(c) ?? '').trim();
    const corpo: Record<string, unknown> = { titulo: t('titulo'), em: doCampo(t('em')), recado: t('recado') };
    if (tipo !== 'vaquinha') Object.assign(corpo, { local: t('local'), mapa: t('mapa'), responderAte: t('responderAte') ? doCampo(t('responderAte')) : null });
    for (const c of ['precoMin', 'precoMax', 'meta', 'sugerido']) {
      if (!t(c)) continue;
      const v = centavos(t(c));
      if (v === null) return avisar('Um dos valores não foi entendido. Use o formato 50,00.', true);
      corpo[c] = v;
    }
    if (comItens) corpo.regraCrianca = t('regraCrianca');
    if (tipo === 'churrasco') {
      corpo.porPessoa = Object.fromEntries(CAMPOS_CHURRASCO.map((c) => [c.id, Number(t(c.id))]));
      const precos: Precos = {};
      for (const c of CAMPOS_PRECO) {
        const v = t(`preco-${c.id}`) ? centavos(t(`preco-${c.id}`)) : 0;
        if (v === null) return avisar(`O preço de ${c.nome.toLowerCase()} não foi entendido. Use o formato 50,00.`, true);
        if (v) precos[c.id] = v;
      }
      corpo.precos = precos;
    }
    if (tipo === 'vaquinha') for (const c of ['pixTipo', 'pixChave', 'pixTitular', 'pixCidade']) corpo[c] = t(c);
    void executar(async () => {
      if (e) { await api('PUT', `/api/eventos/${e.id}`, corpo); await ir(`/eventos/${e.id}`); return; }
      const novo = await api('POST', `/api/turmas/${turma!.id}/eventos`, { ...corpo, modulo: tipo, incluirTodos: f.get('todos') === 'on', ...(aniversario ? { homenageadoId: de } : {}) });
      await ir(`/eventos/${novo.id}`, { replace: true });
    }, e ? 'Evento salvo.' : 'Evento criado.');
  }

  const valor = (nome: string, rotulo: string, v?: number, dica?: string) => <Campo rotulo={rotulo} dica={dica}><input className="campo" name={nome} inputMode="decimal" placeholder="50,00" defaultValue={dinheiro(v)} /></Campo>;
  return (
    <main className="mx-auto max-w-2xl px-4 py-4">
      <Link to={e ? `/eventos/${e.id}` : `/turmas/${turma!.id}/novo`} className="mb-3 inline-flex min-h-11 items-center gap-2 font-semibold text-lapis hover:text-tinta"><ArrowLeft size={20} aria-hidden /> {e ? e.titulo : 'Tipos de evento'}</Link>
      <h1 className="mb-5 text-3xl">{e ? (e.campanha ? `Editar ${termos(e.campanha.jogo).encontro}` : 'Editar evento') : info.novo}</h1>
      <Papel>
        <form onSubmit={enviar} className="space-y-5">
          {!e && aniversario && (
            <Campo rotulo="Aniversariante" dica={tipo === 'vaquinha' ? 'Esta pessoa não verá a vaquinha, mesmo que administre a turma.' : undefined}>
              <select className="campo" value={de} onChange={(ev) => setDe(ev.target.value)} required><option value="">Escolha a pessoa</option>{pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.id === turma!.minhaPessoaId && ' (você)'}</option>)}</select>
            </Campo>
          )}
          {!e && tipo === 'festa' && de !== '' && de === turma!.minhaPessoaId && <p className="nota nota-alerta">Quem organiza tem os links pessoais de todos, e por eles dá para descobrir quem reservou cada presente. Nesta tela as reservas ficam escondidas. Para ter surpresa garantida, peça a outra pessoa para criar a festa.</p>}
          <Campo rotulo={tipo === 'vaquinha' ? 'Nome da vaquinha' : 'Nome do evento'} dica={DICAS[tipo]}><input className="campo" name="titulo" value={titulo ?? (tipo === 'festa' && primeiro ? `Aniversário de ${primeiro}` : '')} onChange={(ev) => setTitulo(ev.target.value)} maxLength={80} required /></Campo>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo={tipo === 'vaquinha' ? 'Quando o presente será entregue' : 'Data e hora'} dica="Horário de Brasília."><input className="campo" type="datetime-local" name="em" value={em ?? niver} onChange={(ev) => setEm(ev.target.value)} required /></Campo>
            {tipo !== 'vaquinha' && <Campo rotulo="Responder até (opcional)" dica="Depois disso, só quem organiza muda as respostas."><input className="campo" type="datetime-local" name="responderAte" defaultValue={e?.responderAte ? paraCampo(e.responderAte) : ''} /></Campo>}
          </div>
          {tipo !== 'vaquinha' && <>
            <Campo rotulo={tipo === 'amigo' ? 'Local da troca (opcional)' : 'Local (opcional)'}><input className="campo" name="local" defaultValue={e?.local} maxLength={200} /></Campo>
            <Campo rotulo="Link do mapa (opcional)"><input className="campo" type="url" name="mapa" pattern="https?://.+" placeholder="https://" defaultValue={e?.mapa} maxLength={500} /></Campo>
          </>}
          {tipo === 'amigo' && <div className="grid gap-4 sm:grid-cols-2">{valor('precoMin', 'Presente a partir de (R$, opcional)', d?.precoMin)}{valor('precoMax', 'Presente até (R$, opcional)', d?.precoMax)}</div>}
          {tipo === 'vaquinha' && <>
            <div className="grid gap-4 sm:grid-cols-2">{valor('meta', 'Meta (R$, opcional)', d?.meta)}{valor('sugerido', 'Valor sugerido (R$, opcional)', d?.sugerido, 'Cada um pode dar outro valor.')}</div>
            <fieldset className="space-y-4"><legend className="mb-1 text-lg font-bold">Pix que recebe as contribuições</legend>
              <p className="text-lapis">Use a chave de quem vai comprar o presente. A chave da turma não é usada aqui, porque pode ser do aniversariante.</p><CamposPix pix={e?.pixEvento} /></fieldset>
          </>}
          {comItens && <Campo rotulo="Na divisão dos gastos, criança paga"><select className="campo" name="regraCrianca" defaultValue={d?.regraCrianca ?? 'meia'} disabled={Boolean(e?.contas.fechadasEm)}><option value="meia">Metade do adulto</option><option value="nada">Nada</option><option value="inteira">Igual ao adulto</option></select></Campo>}
          {comItens && e?.contas.fechadasEm && <input type="hidden" name="regraCrianca" value={d?.regraCrianca ?? 'meia'} />}
          {tipo === 'churrasco' && (
            <details>
              <summary className="flex min-h-11 items-center font-semibold">Ajustar as quantidades por pessoa</summary>
              <p className="mb-3 text-lapis">Os valores vêm do <a className="link" href={FONTE_CHURRASCO.url} target="_blank" rel="noreferrer">{FONTE_CHURRASCO.nome}</a>. Mude conforme o costume da turma.</p>
              <div className="grid items-end gap-4 sm:grid-cols-2">{CAMPOS_CHURRASCO.map((c) => <Campo key={c.id} rotulo={`${c.nome} (${c.unidade})`}><input className="campo" type="number" name={c.id} min={0} max={20000} defaultValue={(d?.porPessoa ?? PADRAO_CHURRASCO)[c.id]} required /></Campo>)}</div>
            </details>
          )}
          {tipo === 'churrasco' && (
            <details open={Boolean(d?.precos)}>
              <summary className="flex min-h-11 items-center font-semibold">Informar os preços (opcional)</summary>
              <p className="mb-3 text-lapis">Com os preços, a lista de compras mostra quanto o churrasco deve custar por pessoa, antes de comprar.</p>
              <div className="grid items-end gap-4 sm:grid-cols-2">{CAMPOS_PRECO.map((c) => <Campo key={c.id} rotulo={`${c.nome} (R$ por ${c.por})`}><input className="campo" name={`preco-${c.id}`} inputMode="decimal" defaultValue={dinheiro(d?.precos?.[c.id])} /></Campo>)}</div>
            </details>
          )}
          <Campo rotulo="Recado (opcional)"><textarea className="campo min-h-24" name="recado" defaultValue={e?.recado} maxLength={1000} /></Campo>
          {!e && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="todos" className="size-5 shrink-0 accent-caneta" defaultChecked /> Convidar todas as pessoas ativas da turma{tipo === 'vaquinha' && ', menos o aniversariante'}</label>}
          <button className="botao botao-principal w-full" disabled={ocupado}>{e ? 'Salvar' : tipo === 'vaquinha' ? 'Criar vaquinha' : 'Criar evento'}</button>
        </form>
      </Papel>
    </main>
  );
}
