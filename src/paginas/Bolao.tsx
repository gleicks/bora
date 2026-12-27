import { ArrowLeft, Check, CopyPlus, Link2, Lock, MessageCircle, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { BolaoCompleto } from '../../server/boloes.ts';
import { LOTERIAS } from '../../shared/loterias.ts';
import { api, useDados } from '../api.ts';
import { arquivo, RAIZ } from '../links.ts';
import { centavos, diaHora, doCampo, emLista, linkWhatsApp, paraCampo, plural, reais, valorCampo } from '../formato.ts';
import { Abas, Campo, Carregando, Dialogo, Papel, Situacao, TrocarLink, useAcao, useAviso, useConfirmar, useCopiar } from '../ui/base.tsx';
import { Bilhetes, camposDoProximo, Contas, FaixaBolao, Historico, ListaJogos, Mapa, encerrado, type ProximoConcurso } from '../ui/bolao.tsx';
import { Devolucoes, DevolucoesAbertas } from '../ui/devolucoes.tsx';
import { Compartilhar, origem } from '../ui/entrada.tsx';
import { BotaoEnviar } from '../ui/enviar.tsx';
import { Pedidos, PedidosAbertos } from '../ui/pedidos.tsx';
import { DialogoJogos } from './DialogoJogos.tsx';
import type { DadosTurma } from './Turma.tsx';
import { NOME_FONTE } from './Resultados.tsx';

type Participacao = BolaoCompleto['participacoes'][number];
type Aba = 'pessoas' | 'jogos' | 'resultado' | 'historico';
type Janela = 'participantes' | 'jogos' | 'fechar' | 'reabrir' | 'repetir' | 'cancelar' | null;

const linkPessoal = (p: Participacao) => `${RAIZ}/p/${p.token}`;

function mensagemCobranca(b: BolaoCompleto, p: Participacao): string {
  const l = LOTERIAS[b.loteria];
  return `Oi, ${p.nome.split(' ')[0]}! Sua parte no bolão ${b.titulo} (${l.nome}) é de ${reais(p.valor)}, ${plural(p.cotas, 'cota', 'cotas')}.\n\nPague até ${diaHora(b.pagarAte)} e envie o comprovante por aqui:\n${linkPessoal(p)}\n\nEste link é só seu.`;
}
function mensagemPremio(b: BolaoCompleto, p: Participacao): string {
  return `Oi, ${p.nome.split(' ')[0]}! O bolão ${b.titulo} teve prêmio, e a sua parte é de ${reais(p.premio)}. Veja a conferência completa:\n${linkPessoal(p)}`;
}

export function Bolao() {
  const { id } = useParams();
  const { dados: b, setDados, erro, recarregar } = useDados<BolaoCompleto>(`/api/boloes/${id}`);
  const [aba, setAba] = useState<Aba | null>(null);
  const [janela, setJanela] = useState<Janela>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  if (!b) return <Carregando erro={erro} tentar={recarregar} />;

  const passou = +new Date(b.sorteioEm) <= Date.now();
  const entradaAberta = b.status === 'aberto' && !passou && +new Date(b.pagarAte) > Date.now();
  const atual = aba ?? (b.status === 'apurado' || (b.status === 'fechado' && passou) ? 'resultado' : 'pessoas');
  const pessoa = b.participacoes.find((p) => p.id === aberta);
  const fechar = () => setJanela(null);
  return (
    <>
      <FaixaBolao b={b}
        topo={<>
          <Link to={`/turmas/${b.turmaId}`} className="inline-flex min-h-11 items-center gap-2 font-semibold"><ArrowLeft size={20} aria-hidden /> {b.turma}</Link>
          {b.status === 'aberto' && <Link to={`/boloes/${b.id}/editar`} className="botao botao-faixa botao-pequeno"><Pencil size={16} aria-hidden /> Editar</Link>}
        </>}
        acoes={<>
          <Compartilhar caminho={`/b/${b.token}`} titulo="Compartilhar o bolão" onde="neste bolão" url={`/api/boloes/${b.id}/entrada`} aceita={b.aceitaDeFora} aberto={entradaAberta} pronto={setDados}
            mensagem={entradaAberta ? `Bora? ${b.titulo}, ${LOTERIAS[b.loteria].nome}, cota de ${reais(b.valorCota)}. Entre até ${diaHora(b.pagarAte)}:` : `${b.titulo}: acompanhe quem pagou, os jogos e o resultado.`} />
          {b.status === 'aberto' && <button type="button" className="botao botao-faixa" onClick={() => setJanela('fechar')}><Lock size={18} aria-hidden /> Fechar bolão</button>}
          {b.status === 'fechado' && !passou && <button type="button" className="botao botao-faixa" onClick={() => setJanela('reabrir')}>Reabrir bolão</button>}
        </>} />
      <main className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          <Abas rotulo="Seções do bolão" atual={atual} trocar={setAba} abas={[
            { id: 'pessoas', nome: 'Pessoas', conta: b.participacoes.length },
            { id: 'jogos', nome: 'Jogos', conta: b.jogos.length },
            { id: 'resultado', nome: 'Resultado' },
            { id: 'historico', nome: 'Histórico' },
          ]} />
          {atual === 'pessoas' && <Participantes b={b} passou={passou} abrir={setAberta} incluir={() => setJanela('participantes')} setDados={setDados} />}
          {atual === 'jogos' && <Jogos b={b} incluir={() => setJanela('jogos')} setDados={setDados} />}
          {atual === 'resultado' && <Resultado b={b} passou={passou} setDados={setDados} />}
          {atual === 'historico' && <Papel><h2 className="text-xl">Histórico</h2><p className="mb-4 text-lapis">Todos com o link do bolão veem estes registros.</p><Historico b={b} /></Papel>}
        </div>
        <div className="space-y-4">
          <Contas b={b} />
          {b.recado && <Papel><h2 className="mb-1 text-xl">Recado</h2><p className="whitespace-pre-line">{b.recado}</p></Papel>}
          <TrocarLink url={`/api/boloes/${b.id}/novo-link`} de="do bolão" texto="Trocar link do bolão" pronto={setDados} className="botao w-full" />
          <button type="button" className="botao w-full" onClick={() => setJanela('repetir')}><CopyPlus size={18} aria-hidden /> Repetir em outro concurso</button>
          {(b.status === 'aberto' || b.status === 'fechado') && <button type="button" className="botao botao-perigo w-full" onClick={() => setJanela('cancelar')}>Cancelar bolão</button>}
        </div>
      </main>
      {janela === 'participantes' && <IncluirParticipantes b={b} aoFechar={fechar} setDados={setDados} />}
      {janela === 'jogos' && <DialogoJogos b={b} aoFechar={fechar} setDados={setDados} />}
      {janela === 'fechar' && <Fechar b={b} aoFechar={fechar} setDados={setDados} />}
      {(janela === 'reabrir' || janela === 'cancelar') && <ComMotivo b={b} acao={janela} aoFechar={fechar} setDados={setDados} />}
      {janela === 'repetir' && <Repetir b={b} aoFechar={fechar} />}
      {pessoa && <Participante key={pessoa.id} b={b} p={pessoa} aoFechar={() => setAberta(null)} setDados={setDados} />}
    </>
  );
}

const RESPONDER = { url: (id: string) => `/api/boloes/pedidos/${id}`, anexo: (id: string) => `/api/arquivos/${id}` };

const devolucao = (id: string) => `/api/boloes/devolucoes/${id}`;

type Props = { b: BolaoCompleto; setDados: (b: BolaoCompleto) => void };
type PropsJanela = Props & { aoFechar: () => void };

/** Um bolão novo com as mesmas pessoas e cotas. O próximo concurso preenche os campos que ninguém mexeu. */
function Repetir({ b, aoFechar }: { b: BolaoCompleto; aoFechar: () => void }) {
  const ir = useNavigate();
  const { ocupado, executar } = useAcao();
  const { dados } = useDados<{ proximo: ProximoConcurso | null }>(`/api/loterias/${b.loteria}/proximo`);
  const [f, setF] = useState<{ concurso?: string; sorteio?: string; pagar?: string }>({});
  const proximo = dados?.proximo && dados.proximo.concurso !== b.concurso ? camposDoProximo(dados.proximo) : null;
  const sorteio = f.sorteio ?? proximo?.sorteio ?? '';
  // A mesma folga entre o prazo e o sorteio que o bolão anterior tinha.
  const pagar = f.pagar ?? (sorteio ? paraCampo(new Date(+new Date(doCampo(sorteio)) - (+new Date(b.sorteioEm) - +new Date(b.pagarAte)))) : '');
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const campos = new FormData(e.currentTarget);
    const concurso = Number(campos.get('concurso')) || null;
    void executar(async () => {
      const novo = await api('POST', `/api/boloes/${b.id}/repetir`, { titulo: campos.get('titulo'), concurso, sorteioEm: doCampo(sorteio), pagarAte: doCampo(pagar), jogos: campos.get('jogos') === 'on' });
      aoFechar();
      await ir(`/boloes/${novo.id}`);
    }, 'Bolão criado.');
  }
  return (
    <Dialogo titulo="Repetir em outro concurso" aoFechar={aoFechar}>
      <form className="space-y-4" onSubmit={enviar}>
        <p>Cria um bolão novo com as mesmas pessoas, cotas e valores. Todos começam sem pagar, e este continua como está.</p>
        <Campo rotulo="Nome do bolão"><input className="campo" name="titulo" defaultValue={b.titulo} maxLength={80} required data-foco /></Campo>
        <Campo rotulo="Concurso (opcional)"><input className="campo" name="concurso" inputMode="numeric" pattern="[0-9]{1,5}" value={f.concurso ?? proximo?.concurso ?? ''} onChange={(e) => setF({ ...f, concurso: e.target.value })} /></Campo>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Data e hora do sorteio" dica="Horário de Brasília."><input className="campo" type="datetime-local" value={sorteio} onChange={(e) => setF({ ...f, sorteio: e.target.value })} required /></Campo>
          <Campo rotulo="Pagar até" dica="Deixe folga para registrar os jogos."><input className="campo" type="datetime-local" value={pagar} max={sorteio || undefined} onChange={(e) => setF({ ...f, pagar: e.target.value })} required /></Campo>
        </div>
        {b.jogos.length > 0 && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="jogos" className="size-5 shrink-0 accent-caneta" /> Copiar também {b.jogos.length === 1 ? 'o jogo' : `os ${b.jogos.length} jogos`}, para apostar os mesmos números</label>}
        <button className="botao botao-principal w-full" disabled={ocupado}>Criar bolão</button>
      </form>
    </Dialogo>
  );
}

function Participantes({ b, passou, abrir, incluir, setDados }: Props & { passou: boolean; abrir: (id: string) => void; incluir: () => void }) {
  const { ocupado, executar } = useAcao();
  const comPremio = b.status === 'apurado' && Boolean(b.premio);
  // Quem precisa de atenção vem primeiro.
  const ordem = { em_analise: 0, pendente: 1, pago: 2 };
  const lista = [...b.participacoes].sort((x, y) => (b.status === 'aberto' ? ordem[x.pagamento] - ordem[y.pagamento] : 0));
  return (
    <>
    {b.status === 'aberto' && <PedidosAbertos {...RESPONDER} setDados={setDados} ajuda="As cotas novas só contam depois que você aprovar. Confira antes se o dinheiro entrou na sua conta." lista={b.participacoes.flatMap((p) => p.pedidos.map((d) => ({ ...d, de: p.nome })))} />}
    <DevolucoesAbertas url={devolucao} setDados={setDados} lista={b.participacoes.flatMap((p) => p.devolucoes.map((d) => ({ ...d, de: p.nome })))} />
    <Papel>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl">Participantes</h2>
        {b.status === 'aberto' && !passou && <button type="button" className="botao botao-pequeno" onClick={incluir}><Plus size={18} aria-hidden /> Incluir</button>}
      </div>
      {b.status === 'aberto' && passou && <p className="nota nota-alerta mb-3">O horário do sorteio passou com o bolão aberto. Aprove quem já tinha pagado e feche o bolão. O histórico marca o que for feito agora.</p>}
      {!lista.length && <p className="text-lapis">Ninguém no bolão ainda. Toque em Compartilhar para cada um entrar sozinho, ou inclua as pessoas da turma.</p>}
      {b.status === 'aberto' && !b.pix && lista.length > 0 && <p className="nota nota-alerta mb-3">O bolão está sem chave Pix, e os amigos não verão como pagar. <Link className="link" to={`/boloes/${b.id}/editar`}>Informar uma chave</Link></p>}
      {b.status === 'aberto' && lista.some((p) => p.pagamento === 'pendente') && <p className="mb-2 text-lapis">Viu o comprovante no WhatsApp ou o dinheiro na conta? Toque em <strong>Aprovar</strong>.</p>}
      <ul className="divide-y divide-linha">
        {lista.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <div className="min-w-40 flex-1">
              <button type="button" className="-my-1.5 min-h-11 text-left text-lg leading-tight font-semibold hover:underline" onClick={() => abrir(p.id)}>{p.nome}</button>
              <p className="text-lapis">{plural(p.cotas, 'cota', 'cotas')}, {reais(p.valor)}{p.peloLink && <span className="block">{origem(p)}</span>}</p>
            </div>
            <Situacao pagamento={p.pagamento} encerrado={encerrado(b)} />
            <div className="ml-auto flex flex-wrap gap-2 empty:hidden">
              {b.status === 'aberto' && p.pagamento === 'pendente' && <>
                {p.telefone ? <a className="botao botao-pequeno" href={linkWhatsApp(p.telefone, mensagemCobranca(b, p))} target="_blank" rel="noreferrer" aria-label={`Cobrar ${p.nome} no WhatsApp`}><MessageCircle size={18} aria-hidden /> Cobrar</a>
                  : <button type="button" className="botao botao-pequeno" aria-label={`Ver link de ${p.nome}`} onClick={() => abrir(p.id)}>Ver link</button>}
                <button type="button" className="botao botao-pequeno" disabled={ocupado} aria-label={`Aprovar pagamento de ${p.nome}`} onClick={() => void executar(async () => setDados(await api('POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'confirmar' })), `Pagamento de ${p.nome} aprovado.`)}><Check size={18} aria-hidden /> Aprovar</button>
              </>}
              {b.status === 'aberto' && p.pagamento === 'em_analise' && <button type="button" className="botao botao-principal botao-pequeno" aria-label={`Conferir comprovante de ${p.nome}`} onClick={() => abrir(p.id)}>Conferir</button>}
              {comPremio && p.premio > 0 && (
                <label className="flex min-h-11 items-center gap-2 font-semibold">
                  <input type="checkbox" className="size-5 accent-caneta" checked={Boolean(p.premioPagoEm)} disabled={ocupado}
                    onChange={(e) => { const pago = e.target.checked; void executar(async () => setDados(await api('POST', `/api/participacoes/${p.id}/premio`, { pago })), pago ? 'Prêmio marcado como pago.' : 'Registro desfeito.'); }} />
                  Prêmio de {reais(p.premio)} pago
                </label>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Papel>
    </>
  );
}

function Participante({ b, p, aoFechar, setDados }: PropsJanela & { p: Participacao }) {
  const { ocupado, executar } = useAcao();
  const copiar = useCopiar();
  const confirmar = useConfirmar();
  const [recusando, setRecusando] = useState(false);
  const aberto = b.status === 'aberto';
  async function excluir() {
    const aDevolver = p.devolucoes.reduce((t, d) => t + (d.feitaEm ? 0 : d.valor), 0);
    if (p.pagamento !== 'pendente' && !await confirmar({
      titulo: `Excluir ${p.nome} do bolão?`, acao: 'Excluir do bolão',
      texto: `${p.pagamento === 'pago' ? `${reais(p.valor + aDevolver)} saem do total agora. ` : ''}${p.comprovantes.length || p.pedidos.some((d) => d.comprovantes.length) ? 'Os comprovantes desta pessoa são apagados. ' : ''}Se o dinheiro já entrou, devolva à pessoa. Não dá para desfazer.`,
    })) return;
    if (await executar(async () => setDados(await api('DELETE', `/api/participacoes/${p.id}`)), `${p.nome} saiu do bolão.`)) aoFechar();
  }
  async function mudarCotas(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cotas = Number(new FormData(e.currentTarget).get('cotas'));
    if (cotas === p.cotas) return;
    const muda = (cotas - p.cotas) * b.valorCota;
    if (p.pagamento === 'pago' && !await confirmar({
      titulo: `Mudar de ${p.cotas} para ${plural(cotas, 'cota', 'cotas')}?`, acao: 'Mudar cotas',
      texto: `O pagamento de ${p.nome} continua aprovado. ${muda < 0 ? `${reais(-muda)} saem do total agora. Se o dinheiro já entrou, devolva à pessoa.` : `${reais(muda)} entram no total agora. Confira se o dinheiro chegou.`}`,
    })) return;
    void executar(async () => setDados(await api('PUT', `/api/participacoes/${p.id}`, { cotas })), 'Cotas atualizadas.');
  }
  const pagamento = (acao: string, sucesso: string, motivo?: string) =>
    executar(async () => setDados(await api('POST', `/api/participacoes/${p.id}/pagamento`, { acao, ...(motivo ? { motivo } : {}) })), sucesso);
  return (
    <Dialogo titulo={p.nome} aoFechar={aoFechar}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-lg"><strong>{reais(p.valor)}</strong>, {plural(p.cotas, 'cota', 'cotas')}</p>
          <Situacao pagamento={p.pagamento} encerrado={encerrado(b)} />
        </div>
        {p.pagoEm && <p className="text-lapis">Aprovado em {diaHora(p.pagoEm)}{!p.comprovantes.length && ', sem comprovante no BORA'}.</p>}
        {p.motivoRecusa && <p>Novo comprovante pedido: {p.motivoRecusa}</p>}

        {p.comprovantes.map((c, i) => (
          <figure key={c.id}>
            <figcaption className="mb-1 text-lapis">Comprovante de {diaHora(c.em)}{i > 0 && ' (anterior)'}</figcaption>
            <a href={arquivo(`/api/arquivos/${c.id}`)} target="_blank" rel="noreferrer" className="block rounded-xl border border-linha bg-balcao p-2">
              {c.mime === 'application/pdf' ? <span className="link block p-4 text-center">Abrir PDF</span> : <img src={arquivo(`/api/arquivos/${c.id}`)} alt={`Comprovante de ${p.nome}`} className="mx-auto max-h-80 object-contain" />}
            </a>
          </figure>
        ))}

        {aberto && p.pagamento !== 'pago' && !recusando && (
          <div className="grid gap-2">
            <button type="button" className="botao botao-principal" disabled={ocupado} onClick={async () => { if (await pagamento('confirmar', `Pagamento de ${p.nome} aprovado.`)) aoFechar(); }}><Check size={18} aria-hidden /> Aprovar pagamento de {reais(p.valor)}</button>
            <p className="text-[0.9375rem] text-lapis">Confira a entrada na sua conta antes de aprovar. Um comprovante pode ser editado. O histórico, à vista de todos, mostra quando não há comprovante no BORA.</p>
            {p.pagamento === 'em_analise' && <button type="button" className="botao" onClick={() => setRecusando(true)}>Pedir outro comprovante</button>}
          </div>
        )}
        {recusando && (
          <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await pagamento('recusar', 'Pedido registrado. Avise a pessoa pelo WhatsApp.', String(new FormData(e.currentTarget).get('motivo')))) setRecusando(false); }}>
            <Campo rotulo="O que precisa ser corrigido?" dica="A pessoa lê este texto no link dela."><input className="campo" name="motivo" maxLength={200} required data-foco /></Campo>
            <div className="flex gap-2"><button type="button" className="botao" onClick={() => setRecusando(false)}>Voltar</button><button className="botao botao-principal flex-1" disabled={ocupado}>Pedir outro comprovante</button></div>
          </form>
        )}

        {p.pedidos.length > 0 && <div className="border-t border-linha pt-5"><h3 className="text-lg">Cotas a mais</h3><Pedidos {...RESPONDER} url={aberto ? RESPONDER.url : undefined} setDados={setDados} lista={[...p.pedidos].reverse()} /></div>}
        {p.devolucoes.length > 0 && <div className="border-t border-linha pt-5"><h3 className="text-lg">Devoluções</h3><Devolucoes url={devolucao} setDados={setDados} lista={[...p.devolucoes].reverse()} /></div>}

        <div className="grid gap-2 border-t border-linha pt-5 sm:grid-cols-2">
          {p.telefone && (p.premio > 0 || (aberto && p.pagamento === 'pendente')) && <a className="botao" target="_blank" rel="noreferrer" href={linkWhatsApp(p.telefone, p.premio > 0 ? mensagemPremio(b, p) : mensagemCobranca(b, p))}><MessageCircle size={18} aria-hidden /> Abrir WhatsApp</a>}
          <button type="button" className="botao" onClick={() => void copiar(linkPessoal(p), 'Link pessoal copiado. Envie só para esta pessoa.')}><Link2 size={18} aria-hidden /> Copiar link pessoal</button>
          <TrocarLink url={`/api/participacoes/${p.id}/novo-link`} de={`de ${p.nome}`} pronto={setDados} />
          {(aberto || (b.status === 'fechado' && p.pagamento === 'pago')) && <BotaoEnviar url={`/api/participacoes/${p.id}/comprovante`} pronto={setDados} sucesso="Comprovante anexado.">Anexar comprovante</BotaoEnviar>}
          {aberto && p.pagamento === 'pago' && <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={() => void pagamento('desfazer', 'Aprovação desfeita.')}>Desfazer aprovação</button>}
        </div>

        {aberto && +new Date(b.sorteioEm) > Date.now() && (
          <form className="flex flex-wrap items-end gap-2 border-t border-linha pt-5" onSubmit={(e) => void mudarCotas(e)}>
            <div className="w-28"><Campo rotulo="Cotas"><input className="campo" name="cotas" type="number" min={1} max={1000} defaultValue={p.cotas} required /></Campo></div>
            <button className="botao" disabled={ocupado}>Salvar cotas</button>
            <button type="button" className="botao botao-perigo ml-auto" disabled={ocupado} onClick={() => void excluir()}>Excluir do bolão</button>
          </form>
        )}
      </div>
    </Dialogo>
  );
}

function IncluirParticipantes({ b, aoFechar, setDados }: PropsJanela) {
  const { dados: g, erro } = useDados<DadosTurma>(`/api/turmas/${b.turmaId}`);
  const { ocupado, executar } = useAcao();
  const [marcados, setMarcados] = useState<string[]>([]);
  const dentro = new Set(b.participacoes.map((p) => p.pessoaId));
  const livres = g?.pessoas.filter((p) => p.ativo && !dentro.has(p.id)) ?? [];
  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cotas = Number(new FormData(e.currentTarget).get('cotas'));
    if (await executar(async () => setDados(await api('POST', `/api/boloes/${b.id}/participacoes`, { pessoaIds: marcados, cotas })), `${plural(marcados.length, 'participante incluído', 'participantes incluídos')}.`)) aoFechar();
  }
  return (
    <Dialogo titulo="Incluir participantes" aoFechar={aoFechar}>
      {!g ? <p>{erro?.message ?? 'Carregando'}</p> : !livres.length ? (
        <p>Todas as pessoas ativas da turma já estão no bolão. <Link className="link" to={`/turmas/${b.turmaId}`}>Cadastrar mais pessoas</Link></p>
      ) : (
        <form onSubmit={enviar} className="space-y-4">
          <ul className="max-h-72 overflow-y-auto rounded-xl border border-linha px-3">
            {livres.map((p) => (
              <li key={p.id}><label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="size-5 accent-caneta" checked={marcados.includes(p.id)} onChange={(e) => setMarcados(e.target.checked ? [...marcados, p.id] : marcados.filter((m) => m !== p.id))} /> {p.nome}</label></li>
            ))}
          </ul>
          <div className="flex items-end gap-3">
            <div className="w-32"><Campo rotulo="Cotas de cada"><input className="campo" name="cotas" type="number" min={1} max={1000} defaultValue={1} required /></Campo></div>
            <button className="botao botao-principal flex-1" disabled={ocupado || !marcados.length}>Incluir {marcados.length > 0 && marcados.length}</button>
          </div>
        </form>
      )}
    </Dialogo>
  );
}

function Jogos({ b, incluir, setDados }: Props & { incluir: () => void }) {
  const { ocupado, executar } = useAcao();
  const passou = +new Date(b.sorteioEm) <= Date.now();
  const podeRemover = b.status === 'aberto' && !passou;
  const confirmar = useConfirmar();
  const remover = async (url: string, oque: string, sucesso: string) => { if (await confirmar({ titulo: `Remover ${oque}?`, texto: 'A remoção fica no histórico, à vista de todos.', acao: 'Remover' })) void executar(async () => setDados(await api('DELETE', url)), sucesso); };
  return (
    <>
      <Papel>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl">Jogos</h2>
          {b.status === 'aberto' && <button type="button" className="botao botao-principal botao-pequeno" onClick={incluir}><Plus size={18} aria-hidden /> Registrar jogos</button>}
        </div>
        {b.jogos.length > 0 && <div className="mb-6 border-b border-linha pb-5"><Mapa b={b} /></div>}
        {b.jogos.length ? <ListaJogos b={b} acao={podeRemover ? (id) => (
          <button type="button" className="botao-icone hover:text-falta!" aria-label="Remover jogo" disabled={ocupado} onClick={() => void remover(`/api/jogos/${id}`, 'este jogo', 'Jogo removido.')}><Trash2 size={18} /></button>
        ) : undefined} /> : <p className="text-lapis">Registre os jogos como estão no bilhete. O custo é calculado pela tabela da Caixa.</p>}
      </Papel>
      <Papel>
        <h2 className="text-xl">Bilhete oficial</h2>
        <p className="mb-4 text-lapis">A foto do bilhete é a prova de que os jogos foram feitos. Todos com o link do bolão podem vê-la.</p>
        {b.bilhetes.length > 0 && <div className="mb-4"><Bilhetes b={b} url={(id) => `/api/arquivos/${id}`} acao={podeRemover ? (id) => <button type="button" className="botao botao-perigo botao-pequeno mt-2 w-full" disabled={ocupado} onClick={() => void remover(`/api/arquivos/${id}`, 'esta foto', 'Foto removida.')}>Remover foto</button> : undefined} /></div>}
        {b.status !== 'cancelado' && <BotaoEnviar url={`/api/boloes/${b.id}/bilhetes`} pronto={setDados} sucesso="Foto do bilhete publicada.">Publicar foto do bilhete</BotaoEnviar>}
      </Papel>
    </>
  );
}

function Resultado({ b, passou, setDados }: Props & { passou: boolean }) {
  const l = LOTERIAS[b.loteria];
  const avisar = useAviso();
  const { ocupado, executar } = useAcao();
  const [corrigir, setCorrigir] = useState(false);
  const pagando = b.participacoes.some((p) => p.premioPagoEm);
  const enviar = async (corpo: object) => { if (await executar(async () => setDados(await api('POST', `/api/boloes/${b.id}/resultado`, corpo)), 'Resultado registrado e jogos conferidos.')) setCorrigir(false); };
  const ler = (v: unknown) => String(v ?? '').split(/[^0-9]+/).filter(Boolean).map(Number);

  if (b.status === 'cancelado') return <Papel><p>Este bolão foi cancelado.</p></Papel>;
  if (b.status === 'aberto') return <Papel><h2 className="mb-1 text-xl">Resultado</h2><p>Feche o bolão antes do sorteio. Depois dele, a conferência dos jogos aparece aqui.</p></Papel>;
  if (!passou) return <Papel><h2 className="mb-1 text-xl">Resultado</h2><p>O sorteio é em {diaHora(b.sorteioEm)}. Volte depois disso para conferir os jogos.</p></Papel>;

  return (
    <>
      {(b.status === 'fechado' || corrigir) && (
        <Papel>
          <h2 className="text-xl">{corrigir ? 'Corrigir resultado' : 'Registrar resultado'}</h2>
          {b.concurso && <><p className="mt-1 mb-3 text-lapis">A consulta traz os números e o valor pago em cada faixa.</p><button type="button" className="botao botao-principal" disabled={ocupado} onClick={() => void enviar({ origem: 'caixa' })}>{ocupado ? 'Consultando' : `Buscar resultado do concurso ${b.concurso}`}</button></>}
          <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void enviar({ origem: 'manual', dezenas: ler(f.get('dezenas')), dezenas2: l.sorteios === 2 ? ler(f.get('dezenas2')) : null, extra: f.get('extra') }); }}>
            <Campo rotulo={l.sorteios === 2 ? 'Números do primeiro sorteio' : `${b.concurso ? 'Ou digite os' : 'Digite os'} ${l.sorteadas} números sorteados`} dica="Separados por espaço."><input className="campo" name="dezenas" inputMode="text" required /></Campo>
            {l.sorteios === 2 && <Campo rotulo="Números do segundo sorteio"><input className="campo" name="dezenas2" required /></Campo>}
            {l.extra && <Campo rotulo={l.extra === 'mes' ? 'Mês da sorte' : l.extra === 'time' ? 'Time do coração' : 'Trevos sorteados'}><input className="campo" name="extra" maxLength={60} /></Campo>}
            <div className="flex gap-2">{corrigir && <button type="button" className="botao" onClick={() => setCorrigir(false)}>Voltar</button>}<button className="botao" disabled={ocupado}>Registrar resultado</button></div>
          </form>
        </Papel>
      )}
      {b.resultado && (
        <Papel>
          <h2 className="text-xl">Prêmio</h2>
          <p className="text-[0.9375rem] text-lapis">Fonte dos números: {NOME_FONTE[b.resultado.fonte]}.</p>
          {b.premioEstimado !== null
            ? <p className="mt-1">{b.premioEstimado > 0 ? <>Pela tabela da Caixa, os jogos somam <strong>{reais(b.premioEstimado)}</strong>. Informe abaixo o valor que você recebeu.</> : 'Pela tabela da Caixa, nenhum jogo foi premiado.'}</p>
            : <p className="mt-1">Confira os acertos abaixo e informe o valor recebido.</p>}
          <form key={b.premio} className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => {
            e.preventDefault();
            const premio = centavos(String(new FormData(e.currentTarget).get('premio')));
            if (premio === null) return avisar('Informe o valor no formato 1.234,56. Sem prêmio, use 0.', true);
            void executar(async () => setDados(await api('POST', `/api/boloes/${b.id}/premio`, { premio })), 'Prêmio registrado e dividido por cota.');
          }}>
            <div className="w-52"><Campo rotulo="Total recebido (R$)"><input className="campo" name="premio" inputMode="decimal" defaultValue={valorCampo(b.premio ?? b.premioEstimado ?? 0)} disabled={pagando} required /></Campo></div>
            <button className="botao botao-principal" disabled={ocupado || pagando}>Dividir entre as cotas</button>
          </form>
          {pagando && <p className="mt-2 text-lapis">O valor travou porque o prêmio já começou a ser pago.</p>}
          {!corrigir && !pagando && <button type="button" className="link mt-4 min-h-11" onClick={() => setCorrigir(true)}>Corrigir números sorteados</button>}
        </Papel>
      )}
      {b.resultado && <Papel><h2 className="mb-4 text-xl">Conferência dos jogos</h2><div className="mb-6 border-b border-linha pb-5"><Mapa b={b} /></div><ListaJogos b={b} /></Papel>}
    </>
  );
}

function Fechar({ b, aoFechar, setDados }: PropsJanela) {
  const { ocupado, executar } = useAcao();
  const fora = b.participacoes.filter((p) => p.pagamento !== 'pago');
  const esperam = b.participacoes.filter((p) => p.pedidos.some((d) => d.situacao === 'aberto'));
  return (
    <Dialogo titulo="Fechar bolão" aoFechar={aoFechar}>
      <div className="space-y-4">
        <p>Ao fechar, jogos, cotas e pagamentos travam. Só dá para reabrir antes do sorteio, e o motivo fica no histórico.</p>
        <p><strong>{plural(b.totais.cotasPagas, 'cota paga', 'cotas pagas')}</strong> e <strong>{plural(b.jogos.length, 'jogo', 'jogos')}</strong>.</p>
        {fora.length > 0 && <div className="nota nota-erro"><p className="font-semibold">Sem pagamento aprovado, ficam fora do prêmio:</p><p>{fora.map((p) => p.nome).join(', ')}</p></div>}
        {esperam.length > 0 && <p className="nota nota-alerta">Responda antes ao pedido de mais cotas de {emLista(esperam.map((p) => p.nome))}.</p>}
        {b.totais.saldo < 0 && <p className="nota nota-alerta">O valor arrecadado não cobre os jogos. Faltam {reais(-b.totais.saldo)}.</p>}
        {!b.bilhetes.length && <p className="nota nota-alerta">Ainda não há foto do bilhete oficial. Você pode publicá-la depois de fechar, de preferência antes do sorteio.</p>}
        <button type="button" className="botao botao-principal w-full" disabled={ocupado || esperam.length > 0} onClick={async () => { if (await executar(async () => setDados(await api('POST', `/api/boloes/${b.id}/fechar`)), 'Bolão fechado.')) aoFechar(); }}>Fechar bolão</button>
      </div>
    </Dialogo>
  );
}

function ComMotivo({ b, acao, aoFechar, setDados }: PropsJanela & { acao: 'reabrir' | 'cancelar' }) {
  const ir = useNavigate();
  const { ocupado, executar } = useAcao();
  const confirmar = useConfirmar();
  const reabrir = acao === 'reabrir';
  const vazio = b.status === 'aberto' && !b.bilhetes.length && b.participacoes.every((p) => p.pagamento === 'pendente' && !p.comprovantes.length)
    && !b.historico.some((h) => /^(Confirmou o pagamento|Fechou o bolão)/.test(h.texto));
  return (
    <Dialogo titulo={reabrir ? 'Reabrir bolão' : 'Cancelar bolão'} aoFechar={aoFechar}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault();
        const motivo = new FormData(e.currentTarget).get('motivo');
        if (await executar(async () => setDados(await api('POST', `/api/boloes/${b.id}/${acao}`, { motivo })), reabrir ? 'Bolão reaberto.' : 'Bolão cancelado.')) aoFechar();
      }}>
        <p>{reabrir ? 'Jogos, cotas e pagamentos voltam a aceitar mudanças.' : 'O bolão para de receber pagamentos e não pode ser retomado. A devolução do que já foi pago é feita por você.'} O motivo aparece para todos no histórico.</p>
        <Campo rotulo="Motivo"><input className="campo" name="motivo" minLength={3} maxLength={200} required data-foco /></Campo>
        <button className={`botao w-full ${reabrir ? 'botao-principal' : 'botao-perigo'}`} disabled={ocupado}>{reabrir ? 'Reabrir bolão' : 'Cancelar bolão'}</button>
        {!reabrir && vazio && <button type="button" className="link min-h-11 w-full" disabled={ocupado} onClick={async () => { if (await confirmar({ titulo: 'Excluir este bolão?', texto: 'Ele some por completo, inclusive para quem já tem o link.', acao: 'Excluir bolão' })) void executar(async () => { await api('DELETE', `/api/boloes/${b.id}`); await ir(`/turmas/${b.turmaId}`, { replace: true }); }, 'Bolão excluído.'); }}>Foi criado por engano? Excluir sem deixar registro</button>}
      </form>
    </Dialogo>
  );
}
