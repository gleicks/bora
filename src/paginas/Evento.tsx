import { ArrowLeft, CopyPlus, Link2, MessageCircle, Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { EventoGestao } from '../../server/eventos.ts';
import { termos } from '../../shared/jogos.ts';
import { CATEGORIAS, EVENTOS, moduloDe, semNinguem, type Categoria } from '../../shared/modulos.ts';
import { api, useDados } from '../api.ts';
import { RAIZ } from '../links.ts';
import { centavos, dia, diaHora, doCampo, emLista, linkWhatsApp, plural, reais } from '../formato.ts';
import { Abas, Campo, Carregando, Dialogo, LinkPronto, Papel, TrocarLink, useAcao, useAviso, useConfirmar, useCopiar } from '../ui/base.tsx';
import { Historico } from '../ui/bolao.tsx';
import { DevolucoesAbertas } from '../ui/devolucoes.tsx';
import { Compartilhar, origem } from '../ui/entrada.tsx';
import { acompanhantes, COM_CONTAS, COM_ITENS, Despesas, DialogoContem, DialogoPix, FaixaEvento, ListaCompras, Meta, Pagamentos, papelNoJogo, Presenca, QuemVai, ResponderPresenca, ResumoContas, textoContem, Times } from '../ui/evento.tsx';
import { PedidosAbertos } from '../ui/pedidos.tsx';
import { useUsuario } from './Area.tsx';
import type { DadosTurma } from './Turma.tsx';

type Convidado = EventoGestao['convidados'][number];
type Aba = 'pessoas' | 'itens' | 'contas' | 'sorteio' | 'presentes' | 'contribuicoes' | 'times' | 'resumo' | 'historico';
type Props = { e: EventoGestao; setDados: (e: EventoGestao) => void };

const linkPessoal = (c: Convidado) => `${RAIZ}/v/${c.token}`;
function mensagem(e: EventoGestao, c: Convidado): string {
  const oi = `Oi, ${c.nome.split(' ')[0]}!`;
  const fim = `\n${linkPessoal(c)}\n\nEste link é só seu.`;
  const devo = e.pagamentos.filter((p) => p.deId === c.id && p.situacao === 'pendente').reduce((t, p) => t + p.valor, 0);
  if (e.modulo === 'vaquinha') return `${oi} Estamos juntando para o presente de ${e.homenageado}: ${e.titulo}. É surpresa! Para participar:${fim}`;
  if (devo) return `${oi} As contas de ${e.titulo} foram fechadas, e a sua parte é de ${reais(devo)}. Veja como pagar:${fim}`;
  if (e.sorteio.em && c.noSorteio) return `${oi} O sorteio de ${e.titulo} foi feito. Veja quem você tirou:${fim}`;
  return `${oi} Bora? ${e.titulo}, ${diaHora(e.em)}${e.local && `, em ${e.local}`}. Responda se você vai:${fim}`;
}

/** Texto para colar na conversa da turma, com o que ainda falta resolver. */
function resumoDoEvento(e: EventoGestao): string {
  const nomes = (r: Convidado['resposta']) => e.convidados.filter((c) => c.resposta === r && !c.espera).map((c) => c.nome.split(' ')[0] + (acompanhantes(c) && ` (mais ${acompanhantes(c)})`)).join(', ');
  const soltos = e.itens.filter((i) => !i.responsavelId).map((i) => i.nome + (i.quantidade && ` (${i.quantidade})`)).join(', ');
  const linha = (titulo: string, texto: string) => texto && `*${titulo}:* ${texto}`;
  return [`*${e.titulo}*`, `${diaHora(e.em)}${e.local && `, em ${e.local}`}`, '', linha('Vão', nomes('vou')), linha('Na fila', e.convidados.filter((c) => c.espera).sort((a, b) => a.espera! - b.espera!).map((c) => c.nome.split(' ')[0]).join(', ')),
    linha('Talvez', nomes('talvez')), linha('Falta responder', nomes(null)), linha('Ninguém assumiu', soltos), ...e.times.map((t, i) => linha(`Time ${i + 1}`, t.nomes.map((n) => n.split(' ')[0]).join(', '))),
    e.token && `\nVeja tudo: ${RAIZ}/e/${e.token}`].filter((l, i) => l || i === 2).join('\n');
}

/** Abre onde há dinheiro a conferir. Nas outras vezes, em Pessoas. */
function abaDeAbertura(e: EventoGestao): Aba {
  if (e.status === 'cancelado' || e.pagamentos.every((p) => p.situacao === 'pago' && !p.pedidos.some((d) => d.situacao === 'aberto'))) return 'pessoas';
  return e.modulo === 'vaquinha' ? 'contribuicoes' : 'contas';
}

export function Evento() {
  const { id } = useParams();
  const { dados: e, setDados, erro, recarregar } = useDados<EventoGestao>(`/api/eventos/${id}`);
  const [aba, setAba] = useState<Aba | null>(null);
  const { setModulo } = useUsuario();
  const tipo = e?.modulo;
  useEffect(() => { setModulo(tipo ? moduloDe(tipo) : null); return () => setModulo(null); }, [tipo, setModulo]);
  const [cancelando, setCancelando] = useState(false);
  const [repetindo, setRepetindo] = useState(false);
  // Só na abertura: aprovar o último pagamento não tira a pessoa da aba em que ela está.
  const abertura = useMemo(() => (e ? abaDeAbertura(e) : 'pessoas'), [e?.id]);
  const confirmar = useConfirmar();
  const { ocupado, executar } = useAcao();
  if (!e) return <Carregando erro={erro} tentar={recarregar} />;
  const marcado = e.status === 'marcado';
  const vaquinha = e.modulo === 'vaquinha';
  const abas: { id: Aba; nome: string; conta?: number }[] = [
    { id: 'pessoas', nome: 'Pessoas', conta: e.convidados.length },
    ...(vaquinha ? [{ id: 'contribuicoes' as const, nome: 'Contribuições', conta: e.pagamentos.length }] : []),
    ...(e.modulo === 'amigo' ? [{ id: 'sorteio' as const, nome: 'Sorteio' }] : []),
    ...(COM_ITENS.includes(e.modulo) ? [{ id: 'itens' as const, nome: e.modulo === 'almoco' ? 'Cardápio' : 'Quem leva', conta: e.itens.length }] : []),
    ...(e.campanha && e.campanha.jogo !== 'rpg' ? [{ id: 'times' as const, nome: 'Times e placar' }] : []),
    ...(COM_CONTAS.includes(e.modulo) ? [{ id: 'contas' as const, nome: 'Contas' }] : []),
    ...(e.modulo === 'festa' ? [{ id: 'presentes' as const, nome: 'Presentes', conta: e.presentes.length }] : []),
    ...(e.campanha ? [{ id: 'resumo' as const, nome: 'Resumo' }] : []),
    { id: 'historico', nome: 'Histórico' },
  ];
  const atual = abas.find((a) => a.id === aba)?.id ?? abertura;
  const entradaAberta = marcado && +new Date(e.em) > Date.now() && !(e.responderAte && +new Date(e.responderAte) < Date.now()) && !e.sorteio.em && !e.contas.fechadasEm;
  const situacao = (status: string, sucesso: string) => executar(async () => setDados(await api('POST', `/api/eventos/${e.id}/situacao`, { status })), sucesso);
  const props = { e, setDados };
  return (
    <>
      <FaixaEvento e={e}
        topo={<>
          <Link to={e.campanha ? `/campanhas/${e.campanha.id}` : `/turmas/${e.turmaId}`} className="inline-flex min-h-11 items-center gap-2 font-semibold"><ArrowLeft size={20} aria-hidden /> {e.campanha?.nome ?? e.turma}</Link>
          {marcado && <Link to={`/eventos/${e.id}/editar`} className="botao botao-faixa botao-pequeno"><Pencil size={16} aria-hidden /> Editar</Link>}
        </>}
        acoes={<>
          {e.token && <Compartilhar caminho={`/e/${e.token}`} titulo="Compartilhar o evento" onde={e.campanha ? `n${termos(e.campanha.jogo).o} ${termos(e.campanha.jogo).conjunto}, em todas as datas` : 'neste evento'} url={`/api/eventos/${e.id}/entrada`} aceita={e.aceitaDeFora} aberto={entradaAberta} pronto={setDados}
            mensagem={`${entradaAberta ? 'Bora? ' : ''}${e.titulo}, ${diaHora(e.em)}${e.local && `, em ${e.local}`}. ${entradaAberta ? 'Entre por aqui:' : 'Veja como ficou:'}`} />}
          {e.meuToken && <Link className={`botao ${e.token ? 'botao-faixa' : 'botao-faixa-cheio'}`} to={`/v/${e.meuToken}`} state={{ app: true, gerir: `/eventos/${e.id}` }}><UserRound size={18} aria-hidden /> Minha página</Link>}
          {marcado && <button type="button" className="botao botao-faixa" disabled={ocupado} onClick={async () => { if (await confirmar({ titulo: 'Encerrar?', texto: 'As respostas e a lista param de mudar. Os pagamentos continuam funcionando, e dá para reabrir.', acao: 'Encerrar' })) void situacao('encerrado', 'Encerrado.'); }}>Encerrar</button>}
          {(e.status === 'encerrado' || (e.status === 'cancelado' && !e.campanha)) && <button type="button" className="botao botao-faixa" disabled={ocupado} onClick={() => void situacao('marcado', 'Reaberto.')}>Reabrir</button>}
        </>} />
      <main className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          <Abas rotulo="Seções do evento" atual={atual} trocar={setAba} abas={abas} />
          {atual === 'pessoas' && <Pessoas {...props} />}
          {atual === 'itens' && <Itens {...props} />}
          {atual === 'contas' && <Contas {...props} />}
          {atual === 'sorteio' && <Sorteio {...props} />}
          {atual === 'presentes' && <Presentes {...props} />}
          {atual === 'contribuicoes' && <><Contribuicoes {...props} /><Cartao {...props} /></>}
          {atual === 'times' && <TimesEPlacar {...props} />}
          {atual === 'resumo' && <Resumo {...props} />}
          {atual === 'historico' && <Papel><h2 className="text-xl">Histórico</h2><p className="mb-4 text-lapis">Todos com o link veem estes registros.</p><Historico b={e} /></Papel>}
        </div>
        <div className="space-y-4">
          {vaquinha ? <Meta e={e} /> : <QuemVai e={e} />}
          {e.modulo === 'almoco' && <QuemRecebe {...props} />}
          <ListaCompras e={e} />
          <ResumoContas e={e} />
          {e.restricoes > 0 && !e.organiza && <Papel><p>{plural(e.restricoes, 'pessoa informou', 'pessoas informaram')} restrição alimentar. Só {e.organizador ?? 'quem criou o evento'} vê de quem é.</p></Papel>}
          {e.recado && <Papel><h2 className="mb-1 text-xl">Recado</h2><p className="whitespace-pre-line [overflow-wrap:anywhere]">{e.recado}</p></Papel>}
          {!e.campanha && <button type="button" className="botao w-full" onClick={() => setRepetindo(true)}><CopyPlus size={18} aria-hidden /> Repetir em outra data</button>}
          {e.token && <TrocarLink url={`/api/eventos/${e.id}/novo-link`} de="do evento" texto="Trocar link do evento" pronto={setDados} className="botao w-full" />}
          {marcado && <button type="button" className="botao botao-perigo w-full" onClick={() => setCancelando(true)}>Cancelar {e.campanha ? termos(e.campanha.jogo).encontro : vaquinha ? 'vaquinha' : 'evento'}</button>}
        </div>
      </main>
      {repetindo && <Repetir e={e} aoFechar={() => setRepetindo(false)} />}
      {cancelando && <Cancelar {...props} aoFechar={() => setCancelando(false)} />}
    </>
  );
}

function Repetir({ e, aoFechar }: { e: EventoGestao; aoFechar: () => void }) {
  const ir = useNavigate();
  const { ocupado, executar } = useAcao();
  return (
    <Dialogo titulo="Repetir em outra data" aoFechar={aoFechar}>
      <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); const f = new FormData(ev.currentTarget); void executar(async () => { const { id } = await api('POST', `/api/eventos/${e.id}/repetir`, { titulo: f.get('titulo'), em: doCampo(String(f.get('em'))) }); aoFechar(); await ir(`/eventos/${id}`); }, 'Evento criado.'); }}>
        <p>Cria um evento novo com as mesmas pessoas{COM_ITENS.includes(e.modulo) && ' e a mesma lista'}. As respostas começam em branco, e este continua como está.{e.modulo === 'amigo' && ' O novo sorteio evita repetir os pares deste.'}</p>
        <Campo rotulo="Nome"><input className="campo" name="titulo" defaultValue={e.titulo} maxLength={80} required /></Campo>
        <Campo rotulo="Data e hora" dica="Horário de Brasília."><input className="campo" type="datetime-local" name="em" required data-foco /></Campo>
        <button className="botao botao-principal w-full" disabled={ocupado}>Criar evento</button>
      </form>
    </Dialogo>
  );
}

// Pessoas

function Pessoas({ e, setDados }: Props) {
  const copiar = useCopiar();
  const [incluindo, setIncluindo] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);
  const convidado = e.convidados.find((c) => c.id === aberta);
  const marcado = e.status === 'marcado';
  const ordem = (c: Convidado) => (c.resposta === null ? 0 : 1);
  return (
    <Papel>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl">{!e.campanha ? 'Convidados' : e.campanha.jogo === 'rpg' ? 'Mesa' : 'Quem joga'}</h2>
        <div className="flex flex-wrap gap-2">
          {marcado && e.modulo !== 'vaquinha' && e.convidados.length > 0 && <button type="button" className="botao botao-pequeno" onClick={() => void copiar(resumoDoEvento(e), 'Resumo copiado. Cole na conversa da turma.')}><MessageCircle size={18} aria-hidden /> Copiar resumo</button>}
          {marcado && !e.campanha && <button type="button" className="botao botao-pequeno" onClick={() => setIncluindo(true)}><Plus size={18} aria-hidden /> Convidar</button>}
        </div>
      </div>
      {!e.convidados.length && <p className="text-lapis">Ninguém na lista ainda. {e.token ? 'Toque em Compartilhar para cada um entrar sozinho, ou convide as pessoas da turma.' : 'Convide as pessoas da turma para gerar o link de cada uma.'}</p>}
      <ul className="divide-y divide-linha">
        {[...e.convidados].sort((a, b) => ordem(a) - ordem(b)).map((c) => {
          const chamar = e.status !== 'cancelado' && (e.modulo === 'vaquinha' ? !e.pagamentos.some((p) => p.deId === c.id) : c.resposta === null || (c.noSorteio && !c.viuSorteio) || e.pagamentos.some((p) => p.deId === c.id && p.situacao === 'pendente'));
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-40 flex-1">
                <button type="button" className="-my-1.5 min-h-11 text-left text-lg leading-tight font-semibold hover:underline" onClick={() => setAberta(c.id)}>{c.nome}</button>
                <p className="text-lapis empty:hidden">{[origem(c), e.campanha && papelNoJogo(e.campanha.jogo, c), acompanhantes(c) && `Mais ${acompanhantes(c)}`, COM_CONTAS.includes(e.modulo) && !c.divide && 'Não divide os gastos', c.cotas > 1 && `${c.cotas} cotas no racha`, c.noSorteio && (c.viuSorteio ? 'Já viu o par' : 'Ainda não viu o par')].filter(Boolean).join('. ')}</p>
                {c.restricao && <p className="text-[0.9375rem]"><strong>Restrição:</strong> {c.restricao}</p>}
              </div>
              {e.modulo !== 'vaquinha' && <Presenca resposta={c.resposta} espera={c.espera} />}
              {chamar && (c.telefone ? <a className="botao botao-pequeno ml-auto" href={linkWhatsApp(c.telefone, mensagem(e, c))} target="_blank" rel="noreferrer" aria-label={`Chamar ${c.nome} no WhatsApp`}><MessageCircle size={18} aria-hidden /> Chamar</a>
                : <button type="button" className="botao botao-pequeno ml-auto" aria-label={`Ver link de ${c.nome}`} onClick={() => setAberta(c.id)}>Ver link</button>)}
            </li>
          );
        })}
      </ul>
      {incluindo && <Convidar e={e} setDados={setDados} aoFechar={() => setIncluindo(false)} />}
      {convidado && <DialogoConvidado key={convidado.id} e={e} c={convidado} setDados={setDados} aoFechar={() => setAberta(null)} />}
    </Papel>
  );
}

function DialogoConvidado({ e, c, setDados, aoFechar }: Props & { c: Convidado; aoFechar: () => void }) {
  const { ocupado, executar } = useAcao();
  const copiar = useCopiar();
  const confirmar = useConfirmar();
  const [pix, setPix] = useState(false);
  /** Só na vaquinha a contribuição sai junto. Nos outros eventos, o servidor recusa quem tem gastos ou pagamentos. */
  const contribuiu = e.modulo === 'vaquinha' && e.pagamentos.some((p) => p.deId === c.id && p.situacao !== 'pendente');
  async function tirar() {
    if (contribuiu && !await confirmar({ titulo: `Tirar ${c.nome} da vaquinha?`, texto: 'A contribuição sai do total agora, e os comprovantes desta pessoa são apagados. Se o dinheiro já entrou, devolva à pessoa. Não dá para desfazer.', acao: 'Tirar da lista' })) return;
    if (await executar(() => salvar('DELETE', ''), `${c.nome} saiu da lista.`)) aoFechar();
  }
  const comContas = COM_CONTAS.includes(e.modulo);
  const salvar = (metodo: string, caminho: string, corpo?: object) => api('PUT' === metodo ? 'PUT' : metodo, `/api/convidados/${c.id}${caminho}`, corpo).then(setDados);
  if (pix) return <DialogoPix titulo={`Pix de ${c.nome}`} texto="Aparece para quem precisa pagar a esta pessoa no acerto." pix={c.pix} salvar={(x) => salvar('PUT', '/pix', x)} aoFechar={() => setPix(false)} />;
  return (
    <Dialogo titulo={c.nome} aoFechar={aoFechar}>
      <div className="space-y-5">
        {e.modulo !== 'vaquinha' && e.status === 'marcado' && !e.contas.fechadasEm && <ResponderPresenca modulo={e.modulo} propria={false} atual={c} enviar={(x) => salvar('PUT', '/presenca', x)} />}
        {comContas && !e.contas.fechadasEm && e.status !== 'cancelado' && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-caneta" checked={c.divide} disabled={ocupado} onChange={(ev) => { const divide = ev.target.checked; void executar(() => salvar('PUT', '/divide', { divide }), 'Divisão atualizada.'); }} /> Divide os gastos</label>}
        {e.campanha && !e.contas.fechadasEm && e.status !== 'cancelado' && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(ev) => { ev.preventDefault(); const cotas = Number(new FormData(ev.currentTarget).get('cotas')); void executar(() => salvar('PUT', '/cotas', { cotas }), 'Cotas atualizadas.'); }}>
            <div className="w-36"><Campo rotulo="Cotas no racha"><input className="campo" name="cotas" type="number" min={1} max={20} defaultValue={c.cotas} required /></Campo></div>
            <button className="botao" disabled={ocupado}>Salvar cotas</button>
          </form>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          {c.telefone && <a className="botao" target="_blank" rel="noreferrer" href={linkWhatsApp(c.telefone, mensagem(e, c))}><MessageCircle size={18} aria-hidden /> Abrir WhatsApp</a>}
          <button type="button" className="botao" onClick={() => void copiar(linkPessoal(c), 'Link pessoal copiado. Envie só para esta pessoa.')}><Link2 size={18} aria-hidden /> Copiar link pessoal</button>
          {!e.campanha && <TrocarLink url={`/api/convidados/${c.id}/novo-link`} de={`de ${c.nome}`} pronto={setDados} />}
          {comContas && e.status !== 'cancelado' && <button type="button" className="botao" onClick={() => setPix(true)}>{c.pix ? 'Trocar chave Pix' : 'Informar chave Pix'}</button>}
          {e.status === 'marcado' && !e.campanha && <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={() => void tirar()}>Tirar da lista</button>}
        </div>
        {e.modulo === 'amigo' && !c.temConta && <p className="text-[0.9375rem] text-lapis">Na primeira vez que abrir o par, a pessoa cria um PIN. Se alguém abrir antes dela, ela percebe.</p>}
      </div>
    </Dialogo>
  );
}

function Convidar({ e, setDados, aoFechar }: Props & { aoFechar: () => void }) {
  const { dados: g, erro } = useDados<DadosTurma>(`/api/turmas/${e.turmaId}`);
  const { ocupado, executar } = useAcao();
  const dentro = new Set(e.convidados.map((c) => c.pessoaId));
  const livres = g?.pessoas.filter((p) => (p.ativo || p.temConta) && !dentro.has(p.id) && !(e.modulo === 'vaquinha' && p.id === e.homenageadoId)) ?? [];
  return (
    <Dialogo titulo="Convidar pessoas" aoFechar={aoFechar}>
      {!g ? <p>{erro?.message ?? 'Carregando'}</p> : !livres.length ? <p>Todas as pessoas da turma já estão na lista. <Link className="link" to={`/turmas/${e.turmaId}`}>Cadastrar mais pessoas</Link></p>
        : <EscolherPessoas pessoas={livres} acao="Convidar" ocupado={ocupado} enviar={async (pessoaIds) => { if (await executar(async () => setDados(await api('POST', `/api/eventos/${e.id}/convidados`, { pessoaIds })), 'Lista atualizada.')) aoFechar(); }} />}
    </Dialogo>
  );
}

export function EscolherPessoas({ pessoas, acao, ocupado, enviar, minimo = 1 }: { pessoas: { id: string; nome: string }[]; acao: string; ocupado: boolean; enviar: (ids: string[]) => void; minimo?: number }) {
  const [marcados, setMarcados] = useState<string[]>([]);
  return (
    <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); enviar(marcados); }}>
      <ul className="max-h-72 overflow-y-auto rounded-xl border border-linha px-3">
        {pessoas.map((p) => <li key={p.id}><label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="size-5 accent-caneta" checked={marcados.includes(p.id)} onChange={(ev) => setMarcados(ev.target.checked ? [...marcados, p.id] : marcados.filter((m) => m !== p.id))} /> {p.nome}</label></li>)}
      </ul>
      <button className="botao botao-principal w-full" disabled={ocupado || marcados.length < minimo}>{acao} {marcados.length > 0 && marcados.length}</button>
    </form>
  );
}

// Itens

const SUGESTOES: Partial<Record<string, string>> = { churrasco: 'Carvão, 5 kg\nGelo\nPão de alho', almoco: 'Lasanha\nSalada verde', festa: 'Bolo\nSalgadinhos, 100' };
/** "Carvão, 5 kg" vira nome e quantidade. */
const lerItens = (texto: string) => texto.split('\n').map((l) => { const [nome = '', ...q] = l.split(','); return { nome: nome.trim().slice(0, 80), quantidade: q.join(',').trim().slice(0, 40) }; }).filter((i) => i.nome);

export function porCategoria<T extends { categoria: Categoria }>(itens: T[]): [Categoria, T[]][] {
  return (Object.keys(CATEGORIAS) as Categoria[]).map((c) => [c, itens.filter((i) => i.categoria === c)] as [Categoria, T[]]).filter(([, l]) => l.length);
}

function Itens({ e, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  const marcado = e.status === 'marcado';
  const almoco = e.modulo === 'almoco';
  const [contendo, setContendo] = useState<EventoGestao['itens'][number] | null>(null);
  const daCompra = e.itens.filter((i) => i.compra);
  const mudou = daCompra.some((i) => i.quantidade !== e.compras.find((c) => c.nome === i.nome)?.quantidade);
  const vazias = almoco && marcado ? semNinguem(e.itens) : [];
  async function incluir(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    const f = new FormData(form);
    const itens = lerItens(String(f.get('itens'))).map((i) => ({ ...i, ...(almoco ? { categoria: f.get('categoria') } : {}) }));
    if (await executar(async () => setDados(await api('POST', `/api/eventos/${e.id}/itens`, { itens })), 'Lista atualizada.')) form.reset();
  }
  return (
    <Papel>
      <h2 className="text-xl">{almoco ? 'Cardápio' : 'Quem leva o quê'}</h2>
      <p className="mb-3 text-lapis">Cada um assume o seu pelo link pessoal. Você também pode escolher o responsável.</p>
      {marcado && e.compras.length > 0 && (!daCompra.length || mudou) && (
        <div className="nota mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-48 flex-1">{daCompra.length ? 'As respostas mudaram, e as quantidades da compra também.' : 'Passe o "Quanto comprar" para cá, e cada um pega uma parte.'}</p>
          <button type="button" className="botao botao-pequeno" disabled={ocupado} onClick={() => void executar(async () => setDados(await api('POST', `/api/eventos/${e.id}/compras`)), 'Lista atualizada.')}>{daCompra.length ? 'Atualizar quantidades' : 'Passar a lista de compras'}</button>
        </div>
      )}
      {vazias.length > 0 && <p className="nota nota-alerta mb-3">Ninguém assumiu ainda: {emLista(vazias.map((c) => CATEGORIAS[c].toLowerCase()))}.</p>}
      {porCategoria(e.itens).map(([cat, lista]) => (
        <div key={cat} className="mb-4">
          {almoco && <h3 className="text-lg">{CATEGORIAS[cat]}</h3>}
          <ul className="divide-y divide-linha">
            {lista.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                <div className="min-w-32 flex-1 [overflow-wrap:anywhere]">
                  <p><span className="font-semibold">{i.nome}</span>{i.quantidade && <span className="text-lapis">, {i.quantidade}</span>}</p>
                  {almoco && <p className="text-[0.9375rem] text-lapis">{textoContem(i.contem)} {marcado && <button type="button" className="link min-h-11" aria-label={`${i.contem ? 'Mudar' : 'Informar'} o que ${i.nome} contém`} onClick={() => setContendo(i)}>{i.contem ? 'Mudar' : 'Informar o que contém'}</button>}</p>}
                </div>
                <select className="campo w-44!" aria-label={`Responsável por ${i.nome}`} value={i.responsavelId ?? ''} disabled={!marcado || ocupado} onChange={(ev) => { const responsavelId = ev.target.value || null; void executar(async () => setDados(await api('PUT', `/api/itens/${i.id}`, { responsavelId })), 'Responsável atualizado.'); }}>
                  <option value="">Ninguém ainda</option>{e.convidados.filter((c) => c.resposta !== 'nao').map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
                {marcado && <button type="button" className="botao-icone hover:text-falta!" aria-label={`Tirar ${i.nome} da lista`} disabled={ocupado} onClick={() => void executar(async () => setDados(await api('DELETE', `/api/itens/${i.id}`)), 'Item removido.')}><Trash2 size={18} /></button>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {marcado && (
        <form onSubmit={incluir} className="space-y-3 border-t border-linha pt-4">
          {almoco && <Campo rotulo="Parte do cardápio"><select className="campo" name="categoria">{Object.entries(CATEGORIAS).map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select></Campo>}
          <Campo rotulo="Incluir itens, um por linha" dica="A quantidade vem depois da vírgula e é opcional."><textarea className="campo min-h-24" name="itens" placeholder={SUGESTOES[e.modulo]} required /></Campo>
          <button className="botao" disabled={ocupado}><Plus size={18} aria-hidden /> Incluir na lista</button>
        </form>
      )}
      {contendo && <DialogoContem item={contendo} salvar={async (contem) => setDados(await api('PUT', `/api/itens/${contendo.id}`, { contem }))} aoFechar={() => setContendo(null)} />}
    </Papel>
  );
}

// Contas

/** Campos de um gasto. `quem` aparece só para quem registra em nome dos outros. */
export function FormDespesa({ enviar, quem }: { enviar: (c: { descricao: string; valor: number; convidadoId?: string }) => Promise<unknown>; quem?: ReactNode }) {
  const avisar = useAviso();
  const { ocupado, executar } = useAcao();
  async function salvar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    const f = new FormData(form);
    const valor = centavos(String(f.get('valor')));
    if (!valor) return avisar('Informe o valor no formato 120,50.', true);
    if (await executar(() => enviar({ descricao: String(f.get('descricao')), valor, ...(quem ? { convidadoId: String(f.get('convidadoId')) } : {}) }), 'Gasto registrado.')) form.reset();
  }
  return (
    <form onSubmit={salvar} className="space-y-3">
      {quem}
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem]"><Campo rotulo="O que foi comprado"><input className="campo" name="descricao" maxLength={80} required /></Campo><Campo rotulo="Valor (R$)"><input className="campo" name="valor" inputMode="decimal" placeholder="120,50" required /></Campo></div>
      <button className="botao" disabled={ocupado}><Plus size={18} aria-hidden /> Registrar gasto</button>
    </form>
  );
}

/** Pagamentos de um evento, com as cotas a mais. As que esperam resposta ficam na caixa do alto, e as outras, junto do pagamento em que somaram. */
const pagamentosDe = ({ e, setDados }: Props, ajuda: string) => {
  const comum = { url: (id: string) => `/api/pagamentos/${id}`, anexo: (id: string) => `/api/anexos/${id}`, setDados };
  const responder = (id: string) => `/api/eventos/pedidos/${id}`;
  const devolucao = (id: string) => `/api/eventos/devolucoes/${id}`;
  const travado = e.status === 'cancelado';
  return {
    abertos: <><DevolucoesAbertas url={devolucao} setDados={setDados} lista={e.pagamentos.flatMap((p) => p.devolucoes.map((d) => ({ ...d, de: p.de })))} />{!travado && <PedidosAbertos {...comum} url={responder} ajuda={ajuda} lista={e.pagamentos.flatMap((p) => p.pedidos.map((d) => ({ ...d, de: p.de, para: p.para })))} />}</>,
    lista: <Pagamentos {...comum} responder={responder} devolucao={devolucao} travado={travado} lista={e.pagamentos.map((p) => ({ ...p, pedidos: p.pedidos.filter((d) => d.situacao !== 'aberto') }))} />,
  };
};

function Contas({ e, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  const confirmar = useConfirmar();
  const fechadas = Boolean(e.contas.fechadasEm);
  const vale = e.status !== 'cancelado';
  const mudar = (fechar: boolean, sucesso: string) => void executar(async () => setDados(await api('POST', `/api/eventos/${e.id}/contas`, { fechar })), sucesso);
  const semPix = [...new Set(e.pagamentos.filter((p) => p.paraId && !e.convidados.find((c) => c.id === p.paraId)?.pix).map((p) => p.para!))];
  const { abertos, lista } = pagamentosDe({ e, setDados }, 'Uma cota é a parte de um adulto. O dinheiro vai para quem a pessoa já pagou, e a parte dos outros não muda. Antes de aprovar, confirme se ele chegou.');
  return (
    <>
      {abertos}
      <Papel>
        <h2 className="mb-2 text-xl">Gastos</h2>
        {e.despesas.length ? <div className="mb-4"><Despesas lista={e.despesas.map((d) => ({ ...d, muda: vale }))} raiz="/api" editar aberto={!fechadas} setDados={setDados} /></div>
          : <p className="mb-4 text-lapis">Nenhum gasto registrado. Cada um informa o seu pelo link pessoal, ou você registra aqui.</p>}
        {vale && !fechadas && e.convidados.length > 0 && <div className="border-t border-linha pt-4"><FormDespesa enviar={async (c) => setDados(await api('POST', `/api/eventos/${e.id}/despesas`, c))}
          quem={<Campo rotulo="Quem pagou"><select className="campo" name="convidadoId" required>{e.convidados.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo>} /></div>}
      </Papel>
      {e.despesas.length > 0 && (
        <Papel>
          <h2 className="text-xl">{fechadas ? 'Acerto' : 'Como fica a divisão'}</h2>
          {!fechadas ? (
            <>
              <p className="mb-2 text-lapis">Divide quem confirmou presença. Ao fechar, o BORA calcula as transferências e trava presenças e gastos.</p>
              <ul className="mb-4 divide-y divide-linha">{e.convidados.filter((c) => c.parte || c.saldo).map((c) => <li key={c.id} className="flex justify-between gap-3 py-2"><span>{c.nome}<span className="block text-[0.9375rem] text-lapis">Parte de {reais(c.parte)}</span></span><strong className={`self-center ${c.saldo > 0 ? 'text-pago' : ''}`}>{c.saldo > 0 ? `Recebe ${reais(c.saldo)}` : c.saldo < 0 ? `Paga ${reais(-c.saldo)}` : 'Em dia'}</strong></li>)}</ul>
              {vale && <button type="button" className="botao botao-principal" disabled={ocupado} onClick={async () => { if (await confirmar({ titulo: 'Fechar as contas?', texto: `São ${reais(e.contas.total)} em ${plural(e.despesas.length, 'gasto', 'gastos')}. Presenças e gastos param de mudar. Dá para reabrir enquanto ninguém tiver pago.`, acao: 'Fechar contas' })) mudar(true, 'Contas fechadas.'); }}>Fechar contas</button>}
            </>
          ) : (
            <>
              <p className="mb-2 text-lapis">Viu o comprovante no WhatsApp ou o dinheiro na conta? Toque em <strong>Aprovar</strong>. Quem recebe também pode aprovar pelo próprio link.</p>
              {semPix.length > 0 && <p className="nota nota-alerta mb-2">Falta a chave Pix de {semPix.join(', ')}. A pessoa informa pelo link pessoal, ou você preenche em Pessoas.</p>}
              {e.pagamentos.length ? lista : <p>Ninguém precisa transferir nada.</p>}
              {vale && e.pagamentos.every((p) => p.situacao === 'pendente') && <button type="button" className="botao mt-3" disabled={ocupado} onClick={() => mudar(false, 'Contas reabertas.')}>Reabrir contas</button>}
            </>
          )}
        </Papel>
      )}
    </>
  );
}

// Vaquinha

function Contribuicoes({ e, setDados }: Props) {
  const avisar = useAviso();
  const { ocupado, executar } = useAcao();
  const vale = e.status !== 'cancelado';
  const semPagar = e.convidados.filter((c) => !e.pagamentos.some((p) => p.deId === c.id && p.situacao === 'pago'));
  async function registrar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    const f = new FormData(form);
    const valor = centavos(String(f.get('valor')));
    if (!valor) return avisar('Informe o valor no formato 120,50.', true);
    if (await executar(async () => setDados(await api('POST', `/api/eventos/${e.id}/contribuicoes`, { convidadoId: f.get('convidadoId'), valor })), 'Contribuição registrada e aprovada.')) form.reset();
  }
  const { abertos, lista } = pagamentosDe({ e, setDados }, 'O valor só entra na vaquinha depois que você aprovar. Confira antes se o dinheiro chegou.');
  return (
    <>
      {abertos}
      <Papel>
        <h2 className="text-xl">Contribuições</h2>
        <p className="mb-2 text-lapis">Só quem gere vê quanto cada um deu. Viu o comprovante no WhatsApp ou o dinheiro na conta? Toque em <strong>Aprovar</strong>.</p>
        {e.pagamentos.length ? lista : <p>Ninguém informou um valor ainda. Envie o link pessoal de cada um.</p>}
        {vale && semPagar.length > 0 && (
          <form onSubmit={registrar} className="mt-3 space-y-3 border-t border-linha pt-4">
            <p className="font-semibold">Alguém pagou sem usar o link?</p>
            <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
              <Campo rotulo="Quem contribuiu"><select className="campo" name="convidadoId" required defaultValue=""><option value="" disabled>Escolha</option>{semPagar.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo>
              <Campo rotulo="Valor (R$)"><input className="campo" name="valor" inputMode="decimal" placeholder="120,50" required /></Campo>
            </div>
            <button className="botao" disabled={ocupado}><Plus size={18} aria-hidden /> Registrar contribuição</button>
          </form>
        )}
      </Papel>
      <Papel>
        <h2 className="text-xl">Compras</h2>
        <p className="mb-2 text-lapis">Quem foi convidado vê cada compra, a foto da nota e quanto sobrou.</p>
        {e.despesas.length > 0 && <div className="mb-3"><Despesas lista={e.despesas.map((d) => ({ ...d, quem: '', muda: vale }))} raiz="/api" editar aberto={vale} setDados={setDados} /></div>}
        {vale && <div className="border-t border-linha pt-4"><FormDespesa enviar={async (c) => setDados(await api('POST', `/api/eventos/${e.id}/despesas`, c))} /></div>}
      </Papel>
    </>
  );
}

function Cartao({ e, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  const [enviando, setEnviando] = useState(false);
  const { token, mensagens } = e.cartao;
  const nome = e.homenageado?.split(' ')[0] ?? '';
  const url = `/api/eventos/${e.id}/cartao`;
  return (
    <Papel>
      <h2 className="text-xl">Cartão da turma</h2>
      <p className="mb-2 text-lapis">Cada um escreve a sua mensagem pelo link pessoal. No dia, envie o link a {nome}. Os valores não aparecem.</p>
      {mensagens.length ? <dl className="divide-y divide-linha">{mensagens.map((m, i) => <div key={i} className="py-2.5"><dt className="font-semibold">{m.nome}</dt><dd className="whitespace-pre-line [overflow-wrap:anywhere]">{m.texto}</dd></div>)}</dl> : <p>Ninguém escreveu ainda.</p>}
      {e.status !== 'cancelado' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {token ? <><button type="button" className="botao" onClick={() => setEnviando(true)}><MessageCircle size={18} aria-hidden /> Enviar cartão</button><TrocarLink url={url} de="do cartão" texto="Trocar link do cartão" pronto={setDados} /></>
            : mensagens.length > 0 && <button type="button" className="botao" disabled={ocupado} onClick={() => void executar(async () => { setDados(await api('POST', url)); setEnviando(true); })}><Link2 size={18} aria-hidden /> Criar link do cartão</button>}
        </div>
      )}
      {enviando && token && <LinkPronto titulo={`Cartão para ${nome}`} texto="Quem abre este link lê todas as mensagens, e só isso. Ele não leva à vaquinha." link={`${RAIZ}/c/${token}`} mensagem={`${nome}, a turma escreveu um cartão para você!`} aoFechar={() => setEnviando(false)} />}
    </Papel>
  );
}

// Almoço

function QuemRecebe({ e, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  const jaTeve = e.rodizio.some((r) => r.ultima);
  return (
    <Papel>
      <h2 className="mb-2 text-xl">Quem recebe em casa</h2>
      <select className="campo" aria-label="Quem recebe em casa" value={e.anfitriaoId ?? ''} disabled={e.status !== 'marcado' || ocupado} onChange={(ev) => { const pessoaId = ev.target.value || null; void executar(async () => setDados(await api('PUT', `/api/eventos/${e.id}/anfitriao`, { pessoaId })), 'Salvo.'); }}>
        <option value="">Ainda em aberto</option>{e.convidados.filter((c) => c.resposta !== 'nao' || c.pessoaId === e.anfitriaoId).map((c) => <option key={c.id} value={c.pessoaId}>{c.nome}</option>)}
      </select>
      {jaTeve ? (
        <>
          <h3 className="mt-4 text-lg">De quem é a vez</h3>
          <ol className="divide-y divide-linha">{e.rodizio.slice(0, 6).map((r) => <li key={r.id} className="flex justify-between gap-3 py-2"><span>{r.nome}</span><span className="text-right text-lapis">{r.ultima ? `Recebeu em ${dia(r.ultima)}` : 'Nunca recebeu'}</span></li>)}</ol>
        </>
      ) : <p className="mt-2 text-lapis">Nos próximos almoços, o BORA mostra de quem é a vez.</p>}
    </Papel>
  );
}

// Games

function TimesEPlacar({ e, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  const vale = e.status !== 'cancelado';
  const comPlacar = e.times.some((t) => t.pontos !== null);
  const vao = e.convidados.filter((c) => c.resposta === 'vou' && !c.espera).length;
  const sortear = (quantos: number, sucesso: string) => void executar(async () => setDados(await api('POST', `/api/eventos/${e.id}/times`, { quantos })), sucesso);
  const marcar = (pontos: number[], sucesso: string) => void executar(async () => setDados(await api('PUT', `/api/eventos/${e.id}/placar`, { pontos })), sucesso);
  return (
    <>
      <Papel>
        <h2 className="text-xl">Times</h2>
        <p className="mb-3 text-lapis">{vao < 2 ? 'O sorteio precisa de pelo menos 2 pessoas confirmadas.' : `${plural(vao, 'pessoa confirmada', 'pessoas confirmadas')}. Quem joga na mesma posição cai em times diferentes.`}</p>
        {e.times.length > 0 && <Times times={e.times} semTime={comPlacar ? [] : e.semTime} />}
        {vale && !comPlacar && vao >= 2 && (
          <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(ev) => { ev.preventDefault(); sortear(Number(new FormData(ev.currentTarget).get('quantos')), 'Times sorteados.'); }}>
            <div className="w-36"><Campo rotulo="Quantos times"><input className="campo" type="number" name="quantos" min={2} max={Math.min(10, vao)} defaultValue={e.times.length || 2} required /></Campo></div>
            <button className={`botao ${e.times.length ? '' : 'botao-principal'}`} disabled={ocupado}>{e.times.length ? 'Sortear de novo' : 'Sortear times'}</button>
            {e.times.length > 0 && <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={() => sortear(0, 'Times desfeitos.')}>Desfazer times</button>}
          </form>
        )}
      </Papel>
      {e.times.length > 0 && (
        <Papel>
          <h2 className="text-xl">Placar</h2>
          <p className="mb-3 text-lapis">Entra na classificação do grupo: 3 pontos por vitória e 1 por empate.</p>
          <form key={JSON.stringify(e.times)} className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); marcar(new FormData(ev.currentTarget).getAll('pontos').map(Number), 'Placar salvo.'); }}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{e.times.map((t, i) => <Campo key={i} rotulo={`Time ${i + 1}`}><input className="campo" type="number" name="pontos" min={0} max={9999} defaultValue={t.pontos ?? ''} disabled={!vale} required /></Campo>)}</div>
            {vale && <div className="flex flex-wrap gap-2"><button className="botao botao-principal" disabled={ocupado}>Salvar placar</button>{comPlacar && <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={() => marcar([], 'Placar apagado.')}>Apagar placar</button>}</div>}
          </form>
        </Papel>
      )}
    </>
  );
}

// Amigo secreto

function Sorteio({ e, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  const [agrupando, setAgrupando] = useState(false);
  const confirmar = useConfirmar();
  const marcado = e.status === 'marcado';
  const vao = e.convidados.filter((c) => c.resposta === 'vou');
  const semResposta = e.convidados.filter((c) => c.resposta === null || c.resposta === 'talvez').length;
  const sortear = (sucesso: string) => void executar(async () => setDados(await api('POST', `/api/eventos/${e.id}/sorteio`)), sucesso);
  const pessoas = (nome: string) => <select className="campo" name={nome} required defaultValue=""><option value="" disabled>Escolha</option>{e.convidados.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>;
  if (e.sorteio.em) {
    const viram = e.convidados.filter((c) => c.viuSorteio).length;
    return (
      <Papel>
        <h2 className="text-xl">Sorteio feito em {diaHora(e.sorteio.em)}</h2>
        <p className="mt-1">{viram} de {plural(e.convidados.filter((c) => c.noSorteio).length, 'pessoa já viu', 'pessoas já viram')} o par.{e.sorteio.numero > 1 && ` Este é o sorteio de número ${e.sorteio.numero}.`}</p>
        <p className="nota mt-3">Os pares ficam cifrados, e nenhuma tela os mostra a quem organiza. Cada pessoa vê só o seu, com a conta ou com um PIN. Se alguém desistir, o BORA sorteia tudo de novo.</p>
        {marcado && <button type="button" className="botao botao-perigo mt-4" disabled={ocupado} onClick={async () => { if (await confirmar({ titulo: 'Desfazer o sorteio?', texto: 'Todos os pares deixam de valer, inclusive para quem já viu. Avise a turma.', acao: 'Desfazer sorteio' })) void executar(async () => setDados(await api('DELETE', `/api/eventos/${e.id}/sorteio`)), 'Sorteio desfeito.'); }}>Desfazer sorteio</button>}
      </Papel>
    );
  }
  return (
    <>
      <Papel>
        <h2 className="text-xl">Sortear</h2>
        <p className="mt-1 mb-4">Entram no sorteio as {plural(vao.length, 'pessoa confirmada', 'pessoas confirmadas')}.{semResposta > 0 && ` ${plural(semResposta, 'pessoa ainda não confirmou', 'pessoas ainda não confirmaram')} e ficaria de fora.`}</p>
        {marcado && <button type="button" className="botao botao-principal" disabled={ocupado || vao.length < 3} onClick={async () => { if (!semResposta || await confirmar({ titulo: 'Sortear sem todas as respostas?', texto: `${plural(semResposta, 'pessoa fica', 'pessoas ficam')} de fora. Para incluir alguém depois, é preciso sortear de novo.`, acao: 'Sortear assim mesmo' })) sortear('Sorteio feito. Envie o link pessoal de cada um.'); }}>Sortear agora</button>}
        {vao.length < 3 && <p className="mt-2 text-lapis">São necessárias pelo menos 3 pessoas confirmadas.</p>}
      </Papel>
      <Papel>
        <h2 className="text-xl">Quem não pode tirar quem</h2>
        <p className="mb-3 text-lapis">Como casais, ou uma família inteira. Só quem gere o evento vê esta lista. Ao repetir um amigo secreto, o BORA já evita os pares da última vez.</p>
        <ul className="divide-y divide-linha">{e.gruposSorteio.map((g) => <li key={g.id} className="flex items-center justify-between gap-3 py-2"><span><strong>{emLista(g.nomes)}</strong> não se tiram entre si</span><button type="button" className="botao-icone hover:text-falta!" aria-label={`Remover o grupo de ${emLista(g.nomes)}`} disabled={ocupado} onClick={() => void executar(async () => setDados(await api('DELETE', `/api/restricoes/${g.id}`)), 'Grupo removido.')}><Trash2 size={18} /></button></li>)}{e.restricoesSorteio.map((r) => <li key={r.id} className="flex items-center justify-between gap-3 py-2"><span><strong>{r.de}</strong> não tira <strong>{r.para}</strong></span><button type="button" className="botao-icone hover:text-falta!" aria-label={`Remover: ${r.de} não tira ${r.para}`} disabled={ocupado} onClick={() => void executar(async () => setDados(await api('DELETE', `/api/restricoes/${r.id}`)), 'Restrição removida.')}><Trash2 size={18} /></button></li>)}</ul>
        {marcado && e.convidados.length > 1 && (
          <form className="mt-3 space-y-3 border-t border-linha pt-4" onSubmit={async (ev) => { ev.preventDefault(); const form = ev.currentTarget; const f = new FormData(form); if (await executar(async () => setDados(await api('POST', `/api/eventos/${e.id}/restricoes`, { deId: f.get('de'), paraId: f.get('para'), ambos: f.get('ambos') === 'on' })), 'Restrição incluída.')) form.reset(); }}>
            <div className="grid gap-3 sm:grid-cols-2"><Campo rotulo="Esta pessoa">{pessoas('de')}</Campo><Campo rotulo="Não pode tirar">{pessoas('para')}</Campo></div>
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="ambos" className="size-5 accent-caneta" defaultChecked /> Vale para os dois lados</label>
            <div className="flex flex-wrap gap-2"><button className="botao" disabled={ocupado}><Plus size={18} aria-hidden /> Incluir restrição</button><button type="button" className="botao" onClick={() => setAgrupando(true)}><Plus size={18} aria-hidden /> Incluir família ou grupo</button></div>
          </form>
        )}
        {agrupando && (
          <Dialogo titulo="Família ou grupo" aoFechar={() => setAgrupando(false)}>
            <p className="mb-4">Ninguém deste grupo tira outra pessoa dele.</p>
            <EscolherPessoas pessoas={e.convidados} acao="Juntar" minimo={2} ocupado={ocupado} enviar={async (grupo) => { if (await executar(async () => setDados(await api('POST', `/api/eventos/${e.id}/restricoes`, { grupo })), 'Grupo incluído.')) setAgrupando(false); }} />
          </Dialogo>
        )}
      </Papel>
    </>
  );
}

// Festa, sessão e cancelamento

export function FormPresente({ enviar }: { enviar: (c: object) => Promise<unknown> }) {
  const { ocupado, executar } = useAcao();
  return (
    <form className="space-y-3 border-t border-linha pt-4" onSubmit={async (ev) => { ev.preventDefault(); const form = ev.currentTarget; const f = new FormData(form); if (await executar(() => enviar({ nome: f.get('nome'), link: f.get('link') }), 'Presente incluído.')) form.reset(); }}>
      <Campo rotulo="Presente"><input className="campo" name="nome" maxLength={100} required /></Campo>
      <Campo rotulo="Link da loja (opcional)"><input className="campo" type="url" name="link" pattern="https?://.+" placeholder="https://" maxLength={500} /></Campo>
      <button className="botao" disabled={ocupado}><Plus size={18} aria-hidden /> Incluir presente</button>
    </form>
  );
}

function Presentes({ e, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  return (
    <Papel>
      <h2 className="text-xl">Lista de presentes</h2>
      <p className="mb-3 text-lapis">{e.souHomenageado ? 'Os convidados reservam pelo link pessoal. As reservas não aparecem aqui, porque a festa é sua.' : `${e.homenageado} também pode montar a lista pelo link pessoal, e não vê as reservas.`}</p>
      {e.souHomenageado && e.organiza && <p className="nota nota-alerta mb-3">Você tem os links pessoais dos convidados. Abrir um deles fora da sua conta mostraria as reservas.</p>}
      <ul className="mb-3 divide-y divide-linha">
        {e.presentes.map((p) => (
          <li key={p.id} className="flex items-center gap-3 py-2.5">
            <p className="min-w-0 flex-1 [overflow-wrap:anywhere]"><span className="font-semibold">{p.link ? <a className="link" href={p.link} target="_blank" rel="noreferrer">{p.nome}</a> : p.nome}</span>
              {p.reservado !== null && <span className="block text-lapis">{p.retirado ? `Saiu da lista, mas já tinha reserva de ${p.reservado}` : p.reservado ? `Reservado por ${p.reservado}${p.dividir ? '. Outros podem dividir' : ''}` : 'Livre'}</span>}</p>
            {e.status === 'marcado' && <button type="button" className="botao-icone hover:text-falta!" aria-label={`Tirar ${p.nome} da lista`} disabled={ocupado} onClick={() => void executar(async () => setDados(await api('DELETE', `/api/presentes/${p.id}`)), 'Presente removido.')}><Trash2 size={18} /></button>}
          </li>
        ))}
      </ul>
      {e.status === 'marcado' && <FormPresente enviar={async (c) => setDados(await api('POST', `/api/eventos/${e.id}/presentes`, c))} />}
    </Papel>
  );
}

function Resumo({ e, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  return (
    <Papel>
      <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); const resumo = new FormData(ev.currentTarget).get('resumo'); void executar(async () => setDados(await api('PUT', `/api/eventos/${e.id}/resumo`, { resumo })), 'Resumo salvo.'); }}>
        <Campo rotulo={`Resumo da ${termos(e.campanha!.jogo).encontro}`} dica="Todos os jogadores leem este texto."><textarea className="campo min-h-56" name="resumo" defaultValue={e.resumo} maxLength={5000} disabled={e.status === 'cancelado'} /></Campo>
        <button className="botao botao-principal" disabled={ocupado || e.status === 'cancelado'}>Salvar resumo</button>
      </form>
    </Papel>
  );
}

function Cancelar({ e, setDados, aoFechar }: Props & { aoFechar: () => void }) {
  const ir = useNavigate();
  const { ocupado, executar } = useAcao();
  const confirmar = useConfirmar();
  const nome = e.campanha ? termos(e.campanha.jogo).encontro : EVENTOS[e.modulo].nome.toLowerCase();
  const vazio = !e.campanha && !e.despesas.length && !e.pagamentos.length && !e.sorteio.numero;
  return (
    <Dialogo titulo={`Cancelar ${nome}`} aoFechar={aoFechar}>
      <form className="space-y-4" onSubmit={async (ev) => { ev.preventDefault(); const motivo = new FormData(ev.currentTarget).get('motivo'); if (await executar(async () => setDados(await api('POST', `/api/eventos/${e.id}/situacao`, { status: 'cancelado', motivo })), 'Cancelado.')) aoFechar(); }}>
        <p>{e.campanha ? `A ${nome} não volta depois.` : 'Dá para reabrir depois, se os planos mudarem.'}{e.pagamentos.length > 0 && ' A devolução do que já foi pago é feita por você.'} O motivo aparece para todos no histórico, mas ninguém recebe aviso automático.</p>
        <Campo rotulo="Motivo"><input className="campo" name="motivo" minLength={3} maxLength={200} required data-foco /></Campo>
        <button className="botao botao-perigo w-full" disabled={ocupado}>Cancelar {nome}</button>
        {vazio && <button type="button" className="link min-h-11 w-full" disabled={ocupado} onClick={async () => { if (await confirmar({ titulo: 'Excluir este evento?', texto: 'Ele some por completo, inclusive para quem já tem o link.', acao: 'Excluir evento' })) void executar(async () => { await api('DELETE', `/api/eventos/${e.id}`); await ir(`/turmas/${e.turmaId}`, { replace: true }); }, 'Evento excluído.'); }}>Foi criado por engano? Excluir sem deixar registro</button>}
      </form>
    </Dialogo>
  );
}
