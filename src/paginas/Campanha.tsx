import { ArrowLeft, Link2, MessageCircle, Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { CampanhaCompleta } from '../../server/campanhas.ts';
import { descreverJogo, IDS_JOGOS, JOGOS, maiuscula, mestreJoga, novoJogo, termos, type Jogo } from '../../shared/jogos.ts';
import { descreverRegra, FREQUENCIAS, proximasDatas, type Frequencia } from '../../shared/sessoes.ts';
import { api, useDados } from '../api.ts';
import { RAIZ } from '../links.ts';
import { diaHora, diaLongo, doCampo, hora, linkWhatsApp, paraCampo, plural, reais } from '../formato.ts';
import { Abas, Campo, Carregando, Dialogo, Papel, TrocarLink, useAcao, useConfirmar, useCopiar } from '../ui/base.tsx';
import { Compartilhar, origem } from '../ui/entrada.tsx';
import { Classificacao, Faixa, Local, papelNoJogo } from '../ui/evento.tsx';
import { EscolherPessoas } from './Evento.tsx';
import { dataDaEnquete } from './FormEvento.tsx';
import type { DadosTurma } from './Turma.tsx';

type Aba = 'sessoes' | 'jogadores' | 'diario';
type Sessao = CampanhaCompleta['sessoes'][number];
type Props = { k: CampanhaCompleta; setDados: (k: CampanhaCompleta) => void };

export function Campanha() {
  const { id } = useParams();
  const { dados: k, setDados, erro, recarregar } = useDados<CampanhaCompleta>(`/api/campanhas/${id}`);
  const [aba, setAba] = useState<Aba>('sessoes');
  const [marcando, setMarcando] = useState(false);
  const confirmar = useConfirmar();
  const { ocupado, executar } = useAcao();
  if (!k) return <Carregando erro={erro} tentar={recarregar} />;
  const t = termos(k.jogo);
  const Conjunto = maiuscula(t.conjunto);
  const ativa = k.status === 'ativa';
  const eu = k.jogadores.find((j) => j.pessoaId === k.minhaPessoaId);
  const futuras = k.sessoes.filter((s) => !s.passou);
  const passadas = k.sessoes.filter((s) => s.passou && s.status !== 'cancelado').reverse();
  const situacao = (status: string, sucesso: string) => void executar(async () => setDados(await api('POST', `/api/campanhas/${k.id}/situacao`, { status })), sucesso);
  return (
    <>
      <Faixa tipo="jogo" jogo={k.jogo} chapeu={descreverJogo(k.jogo, k.sistema)} titulo={k.nome}
        topo={<>
          <Link to={`/turmas/${k.turmaId}`} className="inline-flex min-h-11 items-center gap-2 font-semibold"><ArrowLeft size={20} aria-hidden /> {k.turma}</Link>
          {ativa && <Link to={`/campanhas/${k.id}/editar`} className="botao botao-faixa botao-pequeno"><Pencil size={16} aria-hidden /> Editar</Link>}
        </>}
        acoes={<>
          {(ativa || k.token) && <Compartilhar caminho={k.token && `/e/${k.token}`} titulo={`Compartilhar ${t.o} ${t.conjunto}`} onde={`n${t.este.slice(0, -1)}${t.o} ${t.conjunto}, em todas as datas`} url={`/api/campanhas/${k.id}/entrada`} aceita={k.aceitaDeFora} aberto={ativa} pronto={setDados}
            mensagem={ativa ? `Bora jogar? ${k.nome}, ${descreverJogo(k.jogo, k.sistema)}${k.local && `, em ${k.local}`}. Entre por aqui:` : `${k.nome}: veja como ficou.`} />}
          {ativa && <button type="button" className="botao botao-faixa" onClick={() => setMarcando(true)}><Plus size={18} aria-hidden /> {maiuscula(t.encontro)} extra</button>}
          {eu && <Link className="botao botao-faixa" to={`/m/${eu.token}`} state={{ app: true, gerir: `/campanhas/${k.id}` }}><UserRound size={18} aria-hidden /> Minha página</Link>}
          {!ativa && <button type="button" className="botao botao-faixa" disabled={ocupado} onClick={() => situacao('ativa', `${Conjunto} reabert${t.o}.`)}>Reabrir {t.conjunto}</button>}
        </>}>
        <p className="mt-3 text-lg">{k.frequencia === 'avulsa' ? k.regra : `${k.regra}, às ${hora(k.inicio)}`}<br /><strong className="font-semibold">{maiuscula(t.mestre)}: {k.mestre}{!ativa && `. ${Conjunto} encerrad${t.o}`}</strong></p>
        {(k.local || k.mapa) && <p className="mt-2 text-lg"><Local local={k.local} mapa={k.mapa} /></p>}
      </Faixa>
      <main className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          <Abas rotulo={`Seções d${t.o} ${t.conjunto}`} atual={aba} trocar={setAba} abas={[{ id: 'sessoes', nome: maiuscula(t.encontros), conta: futuras.filter((s) => s.status === 'marcado').length }, { id: 'jogadores', nome: 'Jogadores', conta: k.jogadores.length }, { id: 'diario', nome: t.historico, conta: passadas.length }]} />
          {aba === 'sessoes' && <Papel><h2 className="text-xl">Próximas {t.encontros}</h2><p className="mb-1 text-lapis">Abra uma {t.encontro} para mudar a data, o local ou cancelar só aquele dia.</p>
            {futuras.length ? <ul className="divide-y divide-linha">{futuras.map((s) => <LinhaSessao key={s.id} s={s} k={k} />)}</ul> : <p>Nenhuma {t.encontro} marcada.</p>}</Papel>}
          {aba === 'jogadores' && <Jogadores k={k} setDados={setDados} />}
          {aba === 'diario' && <Papel><h2 className="mb-1 text-xl">{t.historico} d{t.o} {t.conjunto}</h2>
            {passadas.length ? <ul className="divide-y divide-linha">{passadas.map((s) => <li key={s.id} className="py-3"><Link to={`/eventos/${s.id}`} className="font-semibold hover:text-caneta"><span className="inline-block first-letter:uppercase">{diaLongo(s.em)}</span></Link><p className="text-lapis empty:hidden">{[s.times.length > 0 && s.times.every((x) => x.pontos !== null) && `Placar: ${s.times.map((x) => x.pontos).join(' a ')}`, s.gastos > 0 && `Gastos de ${reais(s.gastos)}`].filter(Boolean).join('. ')}</p><p className="whitespace-pre-line [overflow-wrap:anywhere]">{s.resumo || <span className="text-lapis">Sem resumo. O {t.mestre} pode escrever pela página dele ou abrindo a {t.encontro}.</span>}</p></li>)}</ul> : <p className="text-lapis">As {t.encontros} que já aconteceram aparecem aqui, com o resumo do {t.mestre}.</p>}</Papel>}
        </div>
        <div className="space-y-4">
          {k.recado && <Papel><h2 className="mb-1 text-xl">Recado</h2><p className="whitespace-pre-line [overflow-wrap:anywhere]">{k.recado}</p></Papel>}
          <Papel><p>{k.minimo ? `A ${t.encontro} acontece com pelo menos ${plural(k.minimo, 'jogador', 'jogadores')}${mestreJoga(k.jogo) ? '' : `, sem contar o ${t.mestre}`}.` : 'Sem mínimo de jogadores definido.'}</p>{k.maximo > 0 && <p className="mt-2">São {plural(k.maximo, 'vaga', 'vagas')}. Quem confirma depois entra na fila de espera e sobe sozinho quando alguém desiste.</p>}{k.frequencia !== 'avulsa' && ativa && <p className="mt-2 text-lapis">O BORA mantém as próximas 8 {t.encontros} marcadas.</p>}</Papel>
          <Classificacao ranking={k.ranking} />
          {k.token && <TrocarLink url={`/api/campanhas/${k.id}/novo-link`} de={`d${t.o} ${t.conjunto}`} texto={`Trocar link d${t.o} ${t.conjunto}`} pronto={setDados} className="botao w-full" />}
          {ativa && <button type="button" className="botao botao-perigo w-full" disabled={ocupado} onClick={async () => { if (await confirmar({ titulo: `Encerrar ${t.o} ${t.conjunto}?`, texto: `As próximas ${t.encontros} saem da agenda. O ${t.historico.toLowerCase()} continua, e dá para reabrir.`, acao: `Encerrar ${t.conjunto}` })) situacao('encerrada', `${Conjunto} encerrad${t.o}.`); }}>Encerrar {t.conjunto}</button>}
        </div>
      </main>
      {marcando && <SessaoExtra k={k} setDados={setDados} aoFechar={() => setMarcando(false)} />}
    </>
  );
}

function LinhaSessao({ s, k: { minimo, maximo, jogo } }: { s: Sessao; k: CampanhaCompleta }) {
  const cancelada = s.status === 'cancelado';
  const falta = minimo - s.jogadoresVao;
  const nota = cancelada ? 'Cancelada' : s.mestreVai === 'nao' ? `O ${termos(jogo).mestre} não vai` : falta > 0 ? `${falta === 1 ? 'Falta' : 'Faltam'} ${plural(falta, 'jogador', 'jogadores')}` : maximo && s.jogadoresVao >= maximo ? `Vagas preenchidas${s.naFila ? `, ${s.naFila} na fila` : ''}` : minimo ? 'Tem gente suficiente' : '';
  return (
    <li><Link to={`/eventos/${s.id}`} className="group flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
      <span className={cancelada ? 'text-lapis' : ''}><span className={`inline-block font-semibold first-letter:uppercase group-hover:text-caneta ${cancelada ? 'line-through' : ''}`}>{diaLongo(s.em)}</span><span className="block text-lapis">às {hora(s.em)}{s.mudada && ', data alterada'}{s.local && `, ${s.local}`}</span></span>
      <span className="sm:text-right"><strong className="block">{!cancelada && plural(s.jogadoresVao, 'jogador vai', 'jogadores vão')}</strong><span className={`text-[0.9375rem] ${s.mestreVai === 'nao' || cancelada ? 'text-falta' : 'text-lapis'}`}>{nota}</span></span>
    </Link></li>
  );
}

function Jogadores({ k, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  const copiar = useCopiar();
  const confirmar = useConfirmar();
  const [incluindo, setIncluindo] = useState(false);
  const { dados: g } = useDados<DadosTurma>(`/api/turmas/${k.turmaId}`);
  const livres = g?.pessoas.filter((p) => (p.ativo || p.temConta) && !k.jogadores.some((j) => j.pessoaId === p.id)) ?? [];
  const ativa = k.status === 'ativa';
  const t = termos(k.jogo);
  return (
    <Papel>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl">Jogadores</h2>{ativa && <button type="button" className="botao botao-pequeno" onClick={() => setIncluindo(true)}><Plus size={18} aria-hidden /> Incluir</button>}</div>
      <p className="mb-2 text-lapis">Cada um tem um link só, que serve para todas as {t.encontros}.</p>
      <ul className="divide-y divide-linha">
        {k.jogadores.map((j) => {
          const link = `${RAIZ}/m/${j.token}`;
          return (
            <li key={j.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <p className="min-w-40 flex-1"><span className="text-lg leading-tight font-semibold">{j.nome}</span><span className="block text-lapis empty:hidden">{[origem(j), papelNoJogo(k.jogo, j)].filter(Boolean).join('. ')}</span></p>
              <div className="flex gap-2">
                {j.telefone && <a className="botao botao-pequeno" target="_blank" rel="noreferrer" aria-label={`Chamar ${j.nome} no WhatsApp`} href={linkWhatsApp(j.telefone, `Oi, ${j.nome.split(' ')[0]}! Confirme as próximas ${t.encontros} de ${k.nome}:\n${link}\n\nEste link é só seu.`)}><MessageCircle size={18} aria-hidden /> Chamar</a>}
                <button type="button" className="botao-icone" aria-label={`Copiar link de ${j.nome}`} onClick={() => void copiar(link, 'Link pessoal copiado. Envie só para esta pessoa.')}><Link2 size={18} /></button>
                <TrocarLink icone url={`/api/jogadores/${j.id}/novo-link`} de={`de ${j.nome}`} pronto={setDados} />
                {ativa && !j.mestre && <button type="button" className="botao-icone hover:text-falta!" aria-label={`Remover ${j.nome}`} disabled={ocupado} onClick={async () => { if (await confirmar({ titulo: `Remover ${j.nome}?`, texto: `A pessoa sai das próximas ${t.encontros}, e o link dela deixa de funcionar.`, acao: 'Remover' })) void executar(async () => setDados(await api('DELETE', `/api/jogadores/${j.id}`)), `${j.nome} saiu d${t.o} ${t.conjunto}.`); }}><Trash2 size={18} /></button>}
              </div>
            </li>
          );
        })}
      </ul>
      {incluindo && <Dialogo titulo="Incluir jogadores" aoFechar={() => setIncluindo(false)}>{livres.length ? <EscolherPessoas pessoas={livres} acao="Incluir" ocupado={ocupado} enviar={async (pessoaIds) => { if (await executar(async () => setDados(await api('POST', `/api/campanhas/${k.id}/jogadores`, { pessoaIds })), 'Jogadores incluídos.')) setIncluindo(false); }} /> : <p>Todas as pessoas da turma já estão n{t.o} {t.conjunto}.</p>}</Dialogo>}
    </Papel>
  );
}

function SessaoExtra({ k, setDados, aoFechar }: Props & { aoFechar: () => void }) {
  const { ocupado, executar } = useAcao();
  const t = termos(k.jogo);
  return (
    <Dialogo titulo={`Marcar ${t.encontro} extra`} aoFechar={aoFechar}>
      <form className="space-y-4" onSubmit={async (ev) => { ev.preventDefault(); const em = doCampo(String(new FormData(ev.currentTarget).get('em'))); if (await executar(async () => setDados(await api('POST', `/api/campanhas/${k.id}/sessoes`, { em })), `${maiuscula(t.encontro)} marcada.`)) aoFechar(); }}>
        <Campo rotulo="Data e hora" dica={`As outras ${t.encontros} continuam como estão.`}><input className="campo" type="datetime-local" name="em" required data-foco /></Campo>
        <button className="botao botao-principal w-full" disabled={ocupado}>Marcar {t.encontro}</button>
      </form>
    </Dialogo>
  );
}

// Formulário

export function EditarCampanha() {
  const { id } = useParams();
  const { dados: k, erro, recarregar } = useDados<CampanhaCompleta>(`/api/campanhas/${id}`);
  return k ? <ComTurma k={k} /> : <Carregando erro={erro} tentar={recarregar} />;
}
function ComTurma({ k }: { k: CampanhaCompleta }) {
  const { dados: g, erro, recarregar } = useDados<DadosTurma>(`/api/turmas/${k.turmaId}`);
  return g ? <FormCampanha turma={g} k={k} /> : <Carregando erro={erro} tentar={recarregar} />;
}

export function FormCampanha({ turma, k }: { turma: DadosTurma; k?: CampanhaCompleta }) {
  const ir = useNavigate();
  const { ocupado, executar } = useAcao();
  const [busca] = useSearchParams();
  const pedido = busca.get('jogo') as Jogo;
  const [jogo, setJogo] = useState<Jogo>(k?.jogo ?? (IDS_JOGOS.includes(pedido) ? pedido : 'rpg'));
  const palavras = termos(jogo);
  const { qual } = JOGOS[jogo];
  const [inicio, setInicio] = useState(k ? paraCampo(k.inicio) : dataDaEnquete(busca) ?? '');
  const [frequencia, setFrequencia] = useState<Frequencia>(k?.frequencia ?? 'semanal');
  const [jogadores, setJogadores] = useState<string[]>([]);
  const pessoas = turma.pessoas.filter((p) => p.ativo || p.temConta);
  const data = inicio ? new Date(doCampo(inicio)) : null;
  const previa = data && frequencia !== 'avulsa' ? proximasDatas(data, frequencia, new Date(), 3) : [];
  const mudou = k && (inicio !== paraCampo(k.inicio) || frequencia !== k.frequencia);
  function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const t = (c: string) => String(f.get(c) ?? '').trim();
    const corpo = { nome: t('nome'), jogo, sistema: t('sistema'), mestreId: t('mestreId'), local: t('local'), mapa: t('mapa'), recado: t('recado'), minimo: Number(t('minimo') || 0), maximo: Number(t('maximo') || 0), inicio: doCampo(inicio), frequencia };
    void executar(async () => {
      if (k) { await api('PUT', `/api/campanhas/${k.id}`, corpo); await ir(`/campanhas/${k.id}`); return; }
      const nova = await api('POST', `/api/turmas/${turma.id}/campanhas`, { ...corpo, jogadorIds: jogadores });
      await ir(`/campanhas/${nova.id}`, { replace: true });
    }, `${maiuscula(palavras.conjunto)} ${k ? 'salv' : 'criad'}${palavras.o}.`);
  }
  return (
    <main className="mx-auto max-w-2xl px-4 py-4">
      <Link to={k ? `/campanhas/${k.id}` : `/turmas/${turma.id}/novo`} className="mb-3 inline-flex min-h-11 items-center gap-2 font-semibold text-lapis hover:text-tinta"><ArrowLeft size={20} aria-hidden /> {k ? k.nome : 'Tipos de evento'}</Link>
      <h1 className="mb-5 text-3xl">{k ? `Editar ${palavras.conjunto}` : novoJogo(jogo)}</h1>
      <Papel>
        <form onSubmit={enviar} className="space-y-5">
          <Campo rotulo="Jogo"><select className="campo" value={jogo} onChange={(ev) => setJogo(ev.target.value as Jogo)}>{IDS_JOGOS.map((j) => <option key={j} value={j}>{JOGOS[j].nome}</option>)}</select></Campo>
          <Campo rotulo={`Nome d${palavras.o} ${palavras.conjunto}`} dica={jogo === 'rpg' ? undefined : 'Como Futebol de quinta ou Noite de jogos.'}><input className="campo" name="nome" defaultValue={k?.nome ?? busca.get('titulo') ?? ''} maxLength={80} required /></Campo>
          <div className={`grid gap-4 ${qual ? 'sm:grid-cols-2' : ''}`}>
            {qual && <Campo rotulo={`${qual.rotulo} (opcional)`} dica={qual.dica}><input className="campo" name="sistema" defaultValue={k?.sistema} maxLength={60} /></Campo>}
            <Campo rotulo={maiuscula(palavras.mestre)} dica={`Se tiver conta, também pode gerir ${palavras.o} ${palavras.conjunto}.`}><select className="campo" name="mestreId" defaultValue={k?.mestreId ?? turma.minhaPessoaId} required>{pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.id === turma.minhaPessoaId && ' (você)'}</option>)}</select></Campo>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo={frequencia === 'avulsa' ? 'Data e hora' : `Primeira ${palavras.encontro}`} dica="Horário de Brasília."><input className="campo" type="datetime-local" value={inicio} onChange={(ev) => setInicio(ev.target.value)} required /></Campo>
            <Campo rotulo="Repetição"><select className="campo" value={frequencia} onChange={(ev) => setFrequencia(ev.target.value as Frequencia)}>{FREQUENCIAS.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}</select></Campo>
          </div>
          {previa.length > 0 && <p className="nota"><strong>{descreverRegra(data!, frequencia)}.</strong> Próximas: {previa.map((d) => diaHora(d)).join('; ')}.</p>}
          {mudou && <p className="nota nota-alerta">As próximas {palavras.encontros} em que ninguém respondeu nem mexeu passam para as novas datas. As outras ficam onde estão: cancele as que não valerem mais.</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Mínimo de jogadores (opcional)" dica={mestreJoga(jogo) ? undefined : `Sem contar o ${palavras.mestre}.`}><input className="campo" type="number" name="minimo" min={0} max={50} defaultValue={k?.minimo || ''} /></Campo>
            <Campo rotulo="Número de vagas (opcional)" dica="Quem confirmar depois entra na fila de espera."><input className="campo" type="number" name="maximo" min={0} max={50} defaultValue={k?.maximo || ''} /></Campo>
          </div>
          <Campo rotulo="Local (opcional)"><input className="campo" name="local" defaultValue={k?.local} maxLength={200} /></Campo>
          <Campo rotulo={`Link do mapa ou da ${jogo === 'rpg' ? 'mesa virtual' : 'sala on-line'} (opcional)`}><input className="campo" type="url" name="mapa" pattern="https?://.+" placeholder="https://" defaultValue={k?.mapa} maxLength={500} /></Campo>
          <Campo rotulo="Recado (opcional)"><textarea className="campo min-h-24" name="recado" defaultValue={k?.recado} maxLength={1000} /></Campo>
          {!k && pessoas.length > 1 && (
            <fieldset><legend className="mb-1.5 font-semibold">Jogadores</legend>
              <ul className="max-h-72 overflow-y-auto rounded-xl border border-linha px-3">{pessoas.map((p) => <li key={p.id}><label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="size-5 accent-caneta" checked={jogadores.includes(p.id)} onChange={(ev) => setJogadores(ev.target.checked ? [...jogadores, p.id] : jogadores.filter((x) => x !== p.id))} /> {p.nome}</label></li>)}</ul>
            </fieldset>
          )}
          <button className="botao botao-principal w-full" disabled={ocupado}>{k ? 'Salvar' : 'Criar'} {palavras.conjunto}</button>
        </form>
      </Papel>
    </main>
  );
}
