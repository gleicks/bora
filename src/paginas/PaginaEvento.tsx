import { ArrowLeft, Gift, Plus, Send, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import type { Entrada } from '../../server/entrada.ts';
import type { EventoConvidado, EventoGeral } from '../../server/eventos.ts';
import { termos } from '../../shared/jogos.ts';
import { CATEGORIAS, semNinguem } from '../../shared/modulos.ts';
import { api, useDados } from '../api.ts';
import { centavos, diaHora, emLista, plural, reais, valorCampo } from '../formato.ts';
import { DE_ONDE } from '../links.ts';
import { Campo, Carregando, Papel, Situacao, useAcao, useAviso } from '../ui/base.tsx';
import { Historico } from '../ui/bolao.tsx';
import { Participar, PedirTurma } from '../ui/entrada.tsx';
import { BotaoEnviar } from '../ui/enviar.tsx';
import { linkInvalido } from '../ui/erro.tsx';
import { acompanhantes, COM_CONTAS, COM_ITENS, Despesas, DialogoContem, DialogoPix, FaixaEvento, ListaCompras, Meta, Pagamentos, papelNoJogo, PorNaAgenda, Presenca, QuemVai, ResponderPresenca, ResumoContas, textoContem, Times } from '../ui/evento.tsx';
import { AReceberDeVolta, TirarPedidos } from '../ui/devolucoes.tsx';
import { MaisCotas } from '../ui/mais-cotas.tsx';
import { Marca } from '../ui/marca.tsx';
import { nomePedido } from '../ui/pedidos.tsx';
import { PagarPix } from '../ui/pix.tsx';
import { FormDespesa, FormPresente, porCategoria } from './Evento.tsx';

type Pessoal = EventoConvidado & { abrirPar: 'pin' | 'conta' | 'entrar' | 'criar_pin'; recadosNovos: number };
type Props = { e: Pessoal; url: string; setDados: (e: Pessoal) => void };

/** Topo das páginas abertas por link. Quem veio da agenda ganha o caminho de volta. */
export function TopoPublico({ children }: { children?: ReactNode }) {
  return <div className="border-b border-linha bg-papel"><div className="mx-auto flex min-h-14 max-w-6xl items-center justify-between gap-3 px-4"><Marca />{children}</div></div>;
}
export function VoltarOuTurma({ turma }: { turma: string }) {
  const estado = useLocation().state as { app?: boolean; gerir?: string } | null;
  return (
    <>
      {estado?.app ? <Link to="/turmas" className="inline-flex min-h-11 items-center gap-2 font-semibold"><ArrowLeft size={20} aria-hidden /> Turmas</Link> : <span className="font-semibold">{turma}</span>}
      {estado?.gerir && <Link to={estado.gerir} className="botao botao-faixa botao-pequeno">Organizar</Link>}
    </>
  );
}

export function PaginaEvento({ pessoal }: { pessoal?: boolean }) {
  const { token } = useParams();
  const url = `/api/publico/${pessoal ? 'convidado' : 'evento'}/${token}`;
  const { dados, setDados, erro, recarregar } = useDados<(EventoGeral & { entrada: Entrada }) | Pessoal>(url);
  useEffect(() => {
    if (dados) document.title = dados.titulo;
    return () => { document.title = 'BORA'; };
  }, [dados]);
  if (!dados) return <Carregando erro={linkInvalido(erro)} tentar={recarregar} />;
  const e = dados;
  const meu = 'eu' in e ? { e, url, setDados } : null;
  const comItens = COM_ITENS.includes(e.modulo);
  const comContas = COM_CONTAS.includes(e.modulo);
  const vaquinha = e.modulo === 'vaquinha';
  const cancelamento = e.status === 'cancelado' && e.historico.find((h) => h.texto.startsWith('Cancelou'))?.texto;
  return (
    <>
      <TopoPublico />
      <FaixaEvento e={e} topo={<VoltarOuTurma turma={e.turma} />} acoes={e.status === 'marcado' && !vaquinha && +new Date(e.em) > Date.now() && <PorNaAgenda titulo={e.titulo} em={e.em} local={e.local} mapa={e.mapa} classe="botao botao-faixa botao-pequeno" />} />
      <main className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          {cancelamento && <p className="nota nota-erro"><strong>Este evento não vai acontecer.</strong> {cancelamento}</p>}
          {'entrada' in e && !cancelamento && <Participar key={token} geral={`evento/${token}`} entrada={e.entrada} recarregar={recarregar}
            {...(e.campanha ? { acao: `Entrar n${termos(e.campanha.jogo).o} ${termos(e.campanha.jogo).conjunto}`, onde: `n${termos(e.campanha.jogo).o} ${termos(e.campanha.jogo).conjunto}` } : { acao: 'Participar', onde: 'no evento' })} />}
          {meu && (vaquinha ? <Contribuir {...meu} /> : <MinhaResposta {...meu} />)}
          {pessoal && meu && <PedirTurma tipo="convidado" token={token!} nome={meu.e.eu.nome} />}
          {meu && e.modulo === 'amigo' && <MeuPar {...meu} />}
          {meu && vaquinha && e.status !== 'cancelado' && <MeuCartao {...meu} />}
          {meu && comContas && <Acerto {...meu} />}
          {e.recado && <Papel><h2 className="mb-1 text-xl">Recado do organizador</h2><p className="whitespace-pre-line [overflow-wrap:anywhere]">{e.recado}</p></Papel>}
          {e.times.length > 0 && <Papel><h2 className="mb-3 text-xl">Times</h2><Times times={e.times} /></Papel>}
          {comItens && (e.itens.length > 0 || e.modulo === 'almoco' || (meu && e.status === 'marcado' && +new Date(e.em) > Date.now())) && <Itens e={e} meu={meu} />}
          {e.modulo === 'festa' && <Presentes e={e} meu={meu} />}
          {meu && e.modulo === 'amigo' && <Desejos {...meu} />}
          {e.resumo && <Papel><h2 className="mb-1 text-xl">O que aconteceu</h2><p className="whitespace-pre-line [overflow-wrap:anywhere]">{e.resumo}</p></Papel>}
          {(comContas || vaquinha) && <Gastos e={e} meu={meu} />}
          <Papel>
            <h2 className="mb-1 text-xl">{vaquinha ? 'Quem foi convidado' : !e.campanha ? 'Convidados' : e.campanha.jogo === 'rpg' ? 'Mesa' : 'Quem joga'}</h2>
            <ul className="divide-y divide-linha">
              {e.convidados.map((c, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-2.5">
                  <span><span className="font-semibold">{c.nome}</span><span className="block text-[0.9375rem] text-lapis empty:hidden">{[e.campanha && papelNoJogo(e.campanha.jogo, c), acompanhantes(c) && `Mais ${acompanhantes(c)}`].filter(Boolean).join('. ')}</span></span>
                  {!vaquinha && <Presenca resposta={c.resposta} espera={c.espera} />}
                </li>
              ))}
            </ul>
          </Papel>
        </div>
        <div className="space-y-4">
          {vaquinha ? <Meta e={e} /> : <QuemVai e={e} />}
          {e.modulo === 'amigo' && Boolean(e.dados.precoMin || e.dados.precoMax) && <Papel><h2 className="text-xl">Valor do presente</h2><p className="mt-1">{e.dados.precoMin ? (e.dados.precoMax ? `De ${reais(e.dados.precoMin)} a ${reais(e.dados.precoMax)}` : `A partir de ${reais(e.dados.precoMin)}`) : `Até ${reais(e.dados.precoMax!)}`}</p></Papel>}
          <ListaCompras e={e} />
          <ResumoContas e={e} />
          {e.restricoes > 0 && <Papel><p>{plural(e.restricoes, 'pessoa tem', 'pessoas têm')} restrição alimentar. Se for cozinhar, confira com o organizador.</p></Papel>}
          <Papel><details><summary className="py-2 text-xl font-bold">Histórico</summary><div className="mt-3"><Historico b={e} /></div></details></Papel>
        </div>
      </main>
      <footer className="mx-auto max-w-6xl px-4 pb-10 text-[0.9375rem] text-lapis">{e.organizador && `Quem organiza: ${e.organizador.replace(/\.$/, '')}. `}{pessoal && 'Este link é só seu: quem abrir responde no seu lugar.'}</footer>
    </>
  );
}

function MinhaResposta({ e, url, setDados }: Props) {
  const { eu } = e;
  const { ocupado, executar } = useAcao();
  const prazo = e.responderAte && +new Date(e.responderAte) < Date.now();
  const comecou = +new Date(e.em) < Date.now();
  const aberto = e.status === 'marcado' && !prazo && !comecou && !e.contas.fechadasEm;
  const nome = eu.nome.split(' ')[0];
  return (
    <Papel className="border-2! border-caneta!">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-2xl">{!aberto ? nome : eu.resposta ? `${nome}, sua resposta está salva` : `${nome}, você vai?`}</h2>
        {!aberto && <Presenca resposta={eu.resposta} espera={eu.espera} />}
      </div>
      {eu.espera && e.status === 'marcado' && !comecou && <p className="nota nota-alerta mb-4">As vagas acabaram, e você está em <strong>{eu.espera}º lugar na fila</strong>. Se alguém desistir, a vaga passa para você. Confira aqui antes de ir.</p>}
      {aberto ? <ResponderPresenca modulo={e.modulo} propria atual={eu} enviar={async (c) => setDados(await api('POST', `${url}/presenca`, c))} />
        : e.status === 'marcado' && <p>{e.contas.fechadasEm ? 'As contas já foram fechadas com as presenças atuais.' : comecou ? 'O evento já começou.' : 'O prazo para responder terminou.'} Para mudar, fale com o organizador.</p>}
      {e.modulo === 'almoco' && e.status === 'marcado' && eu.resposta !== 'nao' && +new Date(e.em) > Date.now() && (
        <details className="mt-5 border-t border-linha pt-3" open={eu.temRestricao}>
          <summary className="flex min-h-11 items-center font-semibold">Tem alergia ou restrição alimentar?</summary>
          {eu.temRestricao && <div className="nota mb-3"><p>Você já informou uma restrição. O texto aparece só para quem organiza, por isso não é mostrado aqui.</p><button type="button" className="link min-h-11" disabled={ocupado} onClick={() => void executar(async () => setDados(await api('POST', `${url}/restricao`, { restricao: '', consentimento: false })), 'Restrição apagada.')}>Apagar o que informei</button></div>}
          <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); const form = ev.currentTarget; const f = new FormData(form); void executar(async () => { setDados(await api('POST', `${url}/restricao`, { restricao: f.get('restricao'), consentimento: f.get('consentimento') === 'on' })); form.reset(); }, 'Restrição salva.'); }}>
            <Campo rotulo={eu.temRestricao ? 'Trocar por' : 'Qual?'}><input className="campo" name="restricao" maxLength={300} required pattern=".*\S.*" title="Escreva a restrição" autoComplete="off" /></Campo>
            <label className="flex min-h-11 items-start gap-3"><input type="checkbox" name="consentimento" className="mt-0.5 size-5 shrink-0 accent-caneta" required /> Concordo em mostrar esta informação de saúde a quem organiza este almoço. Os outros veem só quantas pessoas têm restrição.</label>
            <button className="botao" disabled={ocupado}>Salvar restrição</button>
          </form>
        </details>
      )}
    </Papel>
  );
}

// Dinheiro

function Pagar({ p, url, setDados }: { p: Pessoal['devo'][number]; url: string; setDados: Props['setDados'] }) {
  const pagar = p.situacao === 'pendente';
  const somados = p.pedidos.filter((d) => d.situacao === 'aprovado');
  const enviar = (texto: string) => <BotaoEnviar url={`${url}/pagamentos/${p.id}/comprovante`} pronto={setDados} sucesso="Comprovante enviado. Quem recebe vai conferir.">{texto}</BotaoEnviar>;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-xl">{reais(p.valor)}{p.para && ` para ${p.para}`}</h3><Situacao pagamento={p.situacao} encerrado={false} /></div>
      {somados.length > 0 && <p className="mt-1 text-lapis">Já somado: {emLista(somados.map((d) => `${nomePedido(d).toLowerCase()} (${reais(d.valor)})`))}.</p>}
      {p.situacao === 'em_analise' && <div className="mt-3 space-y-3"><p>Seu comprovante chegou e aguarda a conferência.</p>{enviar('Enviar outro comprovante')}</div>}
      {pagar && (
        <>
          {p.motivoRecusa && <p className="nota nota-erro mt-3"><strong>Pediram outro comprovante:</strong> {p.motivoRecusa}</p>}
          <ol className="mt-4 grid gap-6 sm:grid-cols-2">
            <li>
              <h4 className="mb-2 text-lg font-bold">1. Pague pelo Pix</h4>
              {p.pix ? <PagarPix pix={p.pix} para={p.para} centavos={p.valor} /> : <p>{p.para} ainda não informou a chave Pix. Combine o pagamento direto.</p>}
            </li>
            <li><h4 className="mb-2 text-lg font-bold">2. Envie o comprovante</h4><p className="mb-3">{DE_ONDE} Só quem recebe e quem gere o evento veem.</p>{enviar('Enviar comprovante')}</li>
          </ol>
        </>
      )}
    </div>
  );
}

/** O dinheiro das cotas a mais vai para quem a pessoa já pagou. */
function MaisNoEvento({ e, url, setDados }: Props) {
  const destino = e.devo.find((p) => p.pedidos.some((d) => d.situacao === 'aberto')) ?? e.maisCotas;
  const valorCota = e.modulo === 'vaquinha' ? null : e.contas.porAdulto;
  const pedidos = e.devo.flatMap((p) => p.pedidos).sort((a, b) => +new Date(a.em) - +new Date(b.em));
  const podeTirar = e.status === 'marcado' || (e.status === 'encerrado' && e.modulo !== 'vaquinha');
  return <>
    <AReceberDeVolta lista={e.devo.flatMap((p) => p.devolucoes)} />
    {podeTirar && <TirarPedidos url={url} pedidos={pedidos} pronto={setDados} />}
    <MaisCotas url={url} pedidos={pedidos} pode={Boolean(e.maisCotas)} valorCota={valorCota} explica="É a parte de um adulto, e a dos outros não muda." pix={destino?.pix ?? null} para={destino?.para ?? ''} pronto={setDados} />
  </>;
}

function Acerto({ e, url, setDados }: Props) {
  const [pix, setPix] = useState(false);
  if (!e.contas.fechadasEm || e.status === 'cancelado') return null;
  return (
    <Papel>
      <h2 className="mb-1 text-xl">Seu acerto</h2>
      <p className="mb-3 text-lapis">Sua parte é {reais(e.eu.parte)}, e você pagou {reais(e.eu.pagou)} em compras.</p>
      {!e.devo.length && !e.recebo.length && <p>Está tudo certo: você não paga nem recebe nada.</p>}
      <div className="space-y-6">{e.devo.map((p) => <Pagar key={p.id} p={p} url={url} setDados={setDados} />)}</div>
      <MaisNoEvento e={e} url={url} setDados={setDados} />
      {e.recebo.length > 0 && (
        <>
          <h3 className={`text-lg ${e.devo.length ? 'mt-6' : ''}`}>Você recebe</h3>
          {e.eu.pix ? <p className="text-lapis">Na chave {e.eu.pix.pixChave}. <button type="button" className="link min-h-11" onClick={() => setPix(true)}>Trocar</button></p>
            : <div className="nota nota-alerta my-2"><p className="mb-2">Informe a sua chave Pix, para os amigos conseguirem pagar.</p><button type="button" className="botao botao-principal" onClick={() => setPix(true)}>Informar chave Pix</button></div>}
          <Pagamentos lista={e.recebo} url={(id) => `${url}/pagamentos/${id}`} anexo={(id) => `${url}/anexos/${id}`} setDados={setDados} />
        </>
      )}
      {pix && <DialogoPix titulo="Sua chave Pix" texto="Aparece só para quem precisa pagar a você neste evento e para quem o organiza." pix={e.eu.pix} salvar={async (c) => setDados(await api('POST', `${url}/pix`, c))} aoFechar={() => setPix(false)} />}
    </Papel>
  );
}

function Contribuir({ e, url, setDados }: Props) {
  const avisar = useAviso();
  const { ocupado, executar } = useAcao();
  const p = e.devo[0];
  const sugerido = p?.valor ?? e.dados.sugerido ?? 0;
  function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const valor = centavos(String(new FormData(ev.currentTarget).get('valor')));
    if (valor === null) return avisar('Informe o valor no formato 50,00.', true);
    void executar(async () => setDados(await api('POST', `${url}/contribuicao`, { valor })), valor ? 'Valor salvo. Agora é só pagar.' : 'Contribuição retirada.');
  }
  return (
    <Papel className="border-2! border-caneta!">
      <h2 className="text-2xl">{e.eu.nome.split(' ')[0]}, {p?.situacao === 'pago' ? 'obrigado por participar' : 'quer participar?'}</h2>
      <p className="mt-1 mb-4">É surpresa: não comente com {e.homenageado?.split(' ')[0]}. Só quem organiza vê quanto você deu.</p>
      {e.status === 'marcado' && (!p || p.situacao === 'pendente') && <form key={sugerido} className="mb-5 flex flex-wrap items-end gap-2" onSubmit={enviar}><div className="w-44"><Campo rotulo="Quanto quer dar (R$)"><input className="campo" name="valor" inputMode="decimal" placeholder="50,00" defaultValue={sugerido ? valorCampo(sugerido) : ''} required /></Campo></div><button className={`botao ${p ? '' : 'botao-principal'}`} disabled={ocupado}>{p ? 'Mudar valor' : 'Continuar para o Pix'}</button></form>}
      {p && e.status !== 'cancelado' && <><Pagar p={p} url={url} setDados={setDados} /><MaisNoEvento e={e} url={url} setDados={setDados} /></>}
    </Papel>
  );
}

/** Cada um escreve uma parte do cartão que acompanha o presente. */
function MeuCartao({ e, url, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  const nome = e.homenageado?.split(' ')[0];
  return (
    <Papel>
      <h2 className="mb-2 text-xl">Cartão para {nome}</h2>
      <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); const texto = new FormData(ev.currentTarget).get('texto'); void executar(async () => setDados(await api('PUT', `${url}/cartao`, { texto })), texto ? 'Mensagem guardada no cartão.' : 'Mensagem retirada do cartão.'); }}>
        <Campo rotulo="Sua mensagem" dica={`${nome} lê com o seu nome quando receber o cartão. Dá para mudar até lá.`}><textarea className="campo min-h-24" name="texto" defaultValue={e.eu.cartao} maxLength={300} /></Campo>
        <button className="botao" disabled={ocupado}>Guardar no cartão</button>
      </form>
    </Papel>
  );
}

function Gastos({ e, meu }: { e: EventoGeral; meu: Props | null }) {
  const vaquinha = e.modulo === 'vaquinha';
  const vale = meu && e.status !== 'cancelado';
  const aberto = vale && !vaquinha && !e.contas.fechadasEm;
  if (!e.despesas.length && !aberto) return null;
  return (
    <Papel>
      <h2 className="text-xl">{vaquinha ? 'Compras' : 'Gastos'}</h2>
      {aberto && <p className="mb-2 text-lapis">Pagou algo para o grupo? Registre, e o valor entra na divisão.</p>}
      {e.despesas.length > 0 && <div className="mb-3"><Despesas raiz={meu?.url ?? ''} aberto={Boolean(aberto)} setDados={(x) => meu?.setDados(x)}
        lista={e.despesas.map((d) => ({ ...d, quem: vaquinha ? '' : d.quem, notas: meu?.e.notas[d.id] ?? [], muda: Boolean(vale && meu.e.eu.despesas.includes(d.id)) }))} /></div>}
      {aberto && <FormDespesa enviar={async (c) => meu.setDados(await api('POST', `${meu.url}/despesas`, c))} />}
    </Papel>
  );
}

// Listas

function Itens({ e, meu }: { e: EventoGeral; meu: Props | null }) {
  const { ocupado, executar } = useAcao();
  const [oferecendo, setOferecendo] = useState(false);
  const [contendo, setContendo] = useState<EventoGeral['itens'][number] | null>(null);
  const almoco = e.modulo === 'almoco';
  const pode = meu && e.status === 'marcado' && meu.e.eu.resposta !== 'nao' && +new Date(e.em) > Date.now();
  return (
    <Papel>
      <h2 className="mb-1 text-xl">{e.modulo === 'almoco' ? 'Cardápio' : 'Quem leva o quê'}</h2>
      {!e.itens.length && <p className="text-lapis">{almoco ? 'O cardápio ainda está vazio.' : 'A lista ainda está vazia.'}</p>}
      {almoco && pode && semNinguem(e.itens).length > 0 && <p className="nota nota-alerta mt-2">Ninguém assumiu ainda: {emLista(semNinguem(e.itens).map((c) => CATEGORIAS[c].toLowerCase()))}.</p>}
      {porCategoria(e.itens).map(([cat, lista]) => (
        <div key={cat} className="mt-2">
          {e.modulo === 'almoco' && <h3 className="text-lg">{CATEGORIAS[cat]}</h3>}
          <ul className="divide-y divide-linha">
            {lista.map((i) => {
              const minha = Boolean(meu?.e.eu.itens.includes(i.id));
              return (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                  <p className="min-w-32 flex-1 [overflow-wrap:anywhere]"><span className="font-semibold">{i.nome}</span>{i.quantidade && <span className="text-lapis">, {i.quantidade}</span>}<span className="block text-lapis">{minha ? 'Você leva' : i.responsavel ? `${i.responsavel} leva` : 'Ninguém assumiu'}</span>{almoco && i.contem && <span className="block text-[0.9375rem] text-lapis">{textoContem(i.contem)}</span>}</p>
                  {almoco && pode && minha && <button type="button" className="botao botao-pequeno" aria-label={`O que contém: ${i.nome}`} onClick={() => setContendo(i)}>O que contém</button>}
                  {pode && (minha || !i.responsavel) && <button type="button" className={`botao botao-pequeno ${minha ? 'botao-perigo' : ''}`} aria-label={`${minha ? 'Não vou levar' : 'Eu levo'}: ${i.nome}`} disabled={ocupado} onClick={() => void executar(async () => meu.setDados(await api('POST', `${meu.url}/itens/${i.id}`, { assumir: !minha })), minha ? 'Item liberado.' : `Combinado: você leva ${i.nome}.`)}>{minha ? 'Não vou levar' : 'Eu levo'}</button>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {pode && !oferecendo && <button type="button" className="botao mt-3" onClick={() => setOferecendo(true)}><Plus size={18} aria-hidden /> Vou levar outra coisa</button>}
      {pode && oferecendo && (
        <form className="mt-3 space-y-3 border-t border-linha pt-4" onSubmit={async (ev) => { ev.preventDefault(); const f = new FormData(ev.currentTarget); if (await executar(async () => meu.setDados(await api('POST', `${meu.url}/itens`, Object.fromEntries(f))), 'Combinado. Entrou na lista com o seu nome.')) setOferecendo(false); }}>
          <div className="grid gap-3 sm:grid-cols-[1fr_9rem]"><Campo rotulo="O que você vai levar"><input className="campo" name="nome" maxLength={80} required autoFocus /></Campo><Campo rotulo="Quantidade"><input className="campo" name="quantidade" maxLength={40} placeholder="Opcional" /></Campo></div>
          {e.modulo === 'almoco' && <Campo rotulo="Parte do cardápio"><select className="campo" name="categoria">{Object.entries(CATEGORIAS).map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select></Campo>}
          <div className="flex gap-2"><button className="botao botao-principal" disabled={ocupado}>Incluir na lista</button><button type="button" className="botao" onClick={() => setOferecendo(false)}>Voltar</button></div>
        </form>
      )}
      {contendo && <DialogoContem item={contendo} salvar={async (contem) => meu!.setDados(await api('POST', `${meu!.url}/itens/${contendo.id}`, { assumir: true, contem }))} aoFechar={() => setContendo(null)} />}
    </Papel>
  );
}

function Presentes({ e, meu }: { e: EventoGeral; meu: Props | null }) {
  const { ocupado, executar } = useAcao();
  const dono = meu?.e.eu.homenageado;
  const reservas = meu?.e.reservas;
  const marcado = e.status === 'marcado';
  const reservar = (id: string, sim: boolean, dividir?: boolean) => void executar(async () => meu!.setDados(await api('POST', `${meu!.url}/presentes/${id}`, { reservar: sim, ...(dividir ? { dividir } : {}) })), !sim ? 'Reserva desfeita.' : dividir ? 'Reservado. Quem quiser dividir entra com você.' : 'Presente reservado para você.');
  if (!e.presentes.length && !dono && !reservas?.minhas.length) return null;
  return (
    <Papel>
      <h2 className="mb-1 text-xl">Lista de presentes</h2>
      <p className="mb-2 text-lapis">{dono ? 'Só ideias, ninguém é obrigado. Você não vê o que foi reservado.' : reservas ? `Reserve para ninguém comprar igual. ${e.homenageado?.split(' ')[0]} não vê as reservas.` : 'Quem reserva faz isso pelo link pessoal.'}</p>
      {reservas?.minhas.filter((m) => m.retirado).map((m) => <p key={m.id} className="nota nota-alerta mb-2"><strong>{m.nome}</strong> saiu da lista depois da sua reserva. Se ainda não comprou, escolha outro. <button type="button" className="link" disabled={ocupado} onClick={() => reservar(m.id, false)}>Entendi</button></p>)}
      <ul className="divide-y divide-linha">
        {e.presentes.map((p) => {
          const minha = reservas?.minhas.find((m) => m.id === p.id);
          const aberta = reservas?.abertas.find((a) => a.id === p.id);
          const tomado = reservas?.tomadas.includes(p.id) && !minha && !aberta;
          const situacao = minha ? (minha.com ? `Você divide com ${minha.com}` : minha.dividir ? 'Reservado por você. Outros podem dividir' : 'Reservado por você') : aberta ? `${aberta.com} quer dividir` : tomado ? 'Já reservado' : '';
          return (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <p className="min-w-32 flex-1 [overflow-wrap:anywhere]"><span className="font-semibold">{p.link ? <a className="link" href={p.link} target="_blank" rel="noreferrer">{p.nome}</a> : p.nome}</span><span className="block text-lapis empty:hidden">{situacao}</span></p>
              {marcado && reservas && !tomado && (
                <div className="flex flex-wrap gap-2">
                  {(minha ? !minha.dividir : !aberta) && <button type="button" className="botao botao-pequeno" aria-label={`Dividir com alguém: ${p.nome}`} disabled={ocupado} onClick={() => reservar(p.id, true, true)}>{minha ? 'Aceitar dividir' : 'Dividir'}</button>}
                  <button type="button" className={`botao botao-pequeno ${minha ? 'botao-perigo' : ''}`} aria-label={`${minha ? 'Desfazer reserva' : aberta ? 'Dividir o presente' : 'Reservar'}: ${p.nome}`} disabled={ocupado} onClick={() => reservar(p.id, !minha)}>{minha ? 'Desfazer reserva' : aberta ? 'Dividir também' : 'Reservar'}</button>
                </div>
              )}
              {marcado && dono && <button type="button" className="botao-icone hover:text-falta!" aria-label={`Tirar ${p.nome} da lista`} disabled={ocupado} onClick={() => void executar(async () => meu!.setDados(await api('DELETE', `${meu!.url}/presentes/${p.id}`)), 'Presente removido.')}><Trash2 size={18} /></button>}
            </li>
          );
        })}
      </ul>
      {marcado && dono && <div className="mt-3"><FormPresente enviar={async (c) => meu!.setDados(await api('POST', `${meu!.url}/presentes`, c))} /></div>}
    </Papel>
  );
}

// Amigo secreto

function MeuPar({ e, url, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  const [par, setPar] = useState<{ nome: string; desejos: string; numero: number; pin?: string } | null>(null);
  if (!e.sorteio.em) return <Papel><h2 className="text-xl">Quem você tirou</h2><p className="mt-1 text-lapis">O sorteio ainda não foi feito. Depois dele, o nome aparece aqui, só para você.</p></Papel>;
  if (!e.eu.noSorteio) return null;
  const criar = e.abrirPar === 'criar_pin';
  const ver = (corpo: { pin?: string; criar?: true }) => void executar(async () => {
    const r = await api<{ nome: string; desejos: string }>('POST', `${url}/revelar`, corpo);
    // As duas mudanças juntas: a página atualizada depois do nome apagaria um PIN já digitado.
    const nova = await api('GET', url);
    setDados(nova);
    setPar({ ...r, numero: e.sorteio.numero, ...(corpo.pin ? { pin: corpo.pin } : {}) });
  });
  // Um novo sorteio apaga o par que estava na tela.
  if (par && par.numero === e.sorteio.numero) {
    return (
      <>
        <Papel className="border-2! border-caneta! text-center">
          <Gift size={40} aria-hidden className="mx-auto mb-2 text-caneta" /><p className="text-lapis">Você tirou</p><h2 className="text-3xl [overflow-wrap:anywhere]">{par.nome}</h2>
          <p className="mt-3 whitespace-pre-line [overflow-wrap:anywhere]">{par.desejos ? <><strong>Gostaria de ganhar:</strong> {par.desejos}</> : 'Ainda não escreveu o que gostaria de ganhar.'}</p>
          <button type="button" className="botao mt-4" onClick={() => setPar(null)}>Esconder</button>
        </Papel>
        <Recados e={e} url={url} pin={par.pin} />
      </>
    );
  }
  return (
    <Papel>
      <h2 className="text-xl">Quem você tirou</h2>
      {e.sorteio.numero > 1 && <p className="nota nota-alerta mt-2">Houve um novo sorteio em {diaHora(e.sorteio.em)}. Se você já tinha visto um nome, ele não vale mais.</p>}
      {e.eu.vistoEm && <p className="mt-1 text-lapis">O nome foi visto pela primeira vez em {diaHora(e.eu.vistoEm)}. Se não foi você, avise e peça um novo sorteio.</p>}
      {e.recadosNovos > 0 && <p className="nota mt-2">Você tem {plural(e.recadosNovos, 'recado novo', 'recados novos')}. Abra o nome para ler.</p>}
      {e.abrirPar === 'conta' && <button type="button" className="botao botao-principal mt-3" disabled={ocupado} onClick={() => ver({})}>Ver quem eu tirei</button>}
      {e.abrirPar === 'entrar' && <p className="mt-2">Este link é de alguém com conta. <Link className="link" to="/">Entre na sua conta</Link> e abra o link de novo para ver o nome.</p>}
      {(criar || e.abrirPar === 'pin') && (
        <form className="mt-2 space-y-3" onSubmit={(ev) => { ev.preventDefault(); ver({ pin: String(new FormData(ev.currentTarget).get('pin')), ...(criar ? { criar: true } : {}) }); }}>
          <p>{criar ? 'Crie um PIN de 4 a 8 números. Ele será pedido sempre que você quiser ver o nome, e ninguém consegue recuperar.' : 'Digite o PIN que você criou. Se não foi você que criou, alguém abriu este link antes: peça um novo sorteio.'}</p>
          <div className="flex flex-wrap items-end gap-2"><div className="w-40"><Campo rotulo="PIN"><input key={e.abrirPar} className="campo" type="password" name="pin" inputMode="numeric" pattern="[0-9]{4,8}" title="De 4 a 8 números" autoComplete="off" required /></Campo></div><button className="botao botao-principal" disabled={ocupado}>{criar ? 'Criar PIN e ver' : 'Ver quem eu tirei'}</button></div>
        </form>
      )}
    </Papel>
  );
}

type Recado = { meu: boolean; texto: string; em: string };
type Conversas = { nome: string; tirei: Recado[]; meTirou: Recado[] };
/** As duas conversas sem nome do amigo secreto. Só aparecem junto com o par, porque entregam quem ele é. */
function Recados({ e, url, pin }: { e: Pessoal; url: string; pin: string | undefined }) {
  const { ocupado, executar } = useAcao();
  const [conversas, setConversas] = useState<Conversas | null>(null);
  const pedir = (corpo: object, sucesso?: string) => executar(async () => setConversas(await api('POST', `${url}/recados`, { ...(pin ? { pin } : {}), ...corpo })), sucesso);
  if (!conversas) {
    return (
      <Papel>
        <h2 className="text-xl">Recados sem nome</h2>
        <p className="mt-1 mb-3 text-lapis">Pergunte o tamanho ou a cor sem contar quem você é, e responda a quem tirou você. Nenhuma tela mostra os recados a quem organiza.</p>
        <button type="button" className="botao" disabled={ocupado} onClick={() => void pedir({})}>Abrir recados{e.recadosNovos > 0 && ` (${plural(e.recadosNovos, 'novo', 'novos')})`}</button>
      </Papel>
    );
  }
  const conversa = (para: 'tirei' | 'meTirou', titulo: string, texto: string, deLa: string) => (
    <section>
      <h3 className="text-lg">{titulo}</h3>
      <p className="mb-2 text-lapis">{texto}</p>
      {conversas[para].length > 0 && <ol className="space-y-2">{conversas[para].map((r, i) => <li key={i} className={`rounded-xl px-4 py-3 [overflow-wrap:anywhere] ${r.meu ? 'ml-8 bg-caneta-clara' : 'mr-8 bg-balcao'}`}><p className="whitespace-pre-line">{r.texto}</p><p className="text-sm text-lapis">{r.meu ? 'Você' : deLa}, {diaHora(r.em)}</p></li>)}</ol>}
      {e.status === 'marcado' && (
        <form className="mt-3 flex items-end gap-2" onSubmit={async (ev) => { ev.preventDefault(); const form = ev.currentTarget; if (await pedir({ para, texto: new FormData(form).get('texto') }, 'Recado enviado.')) form.reset(); }}>
          <input className="campo" name="texto" aria-label={`Recado para ${para === 'tirei' ? conversas.nome : 'quem tirou você'}`} placeholder="Escreva um recado" maxLength={300} required pattern=".*\S.*" title="Escreva o recado" autoComplete="off" />
          <button className="botao" disabled={ocupado}><Send size={18} aria-hidden /> Enviar</button>
        </form>
      )}
    </section>
  );
  return (
    <Papel>
      <h2 className="mb-3 text-xl">Recados sem nome</h2>
      <div className="space-y-6">
        {conversa('tirei', `Para ${conversas.nome}`, 'O seu nome não aparece.', conversas.nome)}
        {conversa('meTirou', 'Para quem tirou você', 'Você não vê o nome de quem escreve.', 'Quem tirou você')}
      </div>
    </Papel>
  );
}

function Desejos({ e, url, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  return (
    <Papel>
      <h2 className="mb-2 text-xl">O que cada um gostaria de ganhar</h2>
      {e.desejos.length ? <dl className="divide-y divide-linha">{e.desejos.map((d, i) => <div key={i} className="py-2.5"><dt className="font-semibold">{d.nome}</dt><dd className="whitespace-pre-line [overflow-wrap:anywhere]">{d.desejos}</dd></div>)}</dl> : <p className="text-lapis">Ninguém escreveu ainda.</p>}
      {e.status === 'marcado' && e.eu.resposta !== 'nao' && <form className="mt-3 space-y-3 border-t border-linha pt-4" onSubmit={(ev) => { ev.preventDefault(); const desejos = new FormData(ev.currentTarget).get('desejos'); void executar(async () => setDados(await api('POST', `${url}/desejos`, { desejos })), 'Lista salva.'); }}>
        <Campo rotulo="O que você gostaria de ganhar" dica="Aparece para todos do amigo secreto quando você confirma presença."><textarea className="campo min-h-20" name="desejos" defaultValue={e.eu.desejos} maxLength={500} /></Campo><button className="botao" disabled={ocupado}>Salvar lista</button>
      </form>}
    </Papel>
  );
}
