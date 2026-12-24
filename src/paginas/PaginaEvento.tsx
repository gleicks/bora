import { ArrowLeft, Copy, Gift, Plus, Trash2 } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import type { Entrada } from '../../server/entrada.ts';
import type { EventoConvidado, EventoGeral } from '../../server/eventos.ts';
import { termos } from '../../shared/jogos.ts';
import { CATEGORIAS } from '../../shared/modulos.ts';
import { pixCopiaECola } from '../../shared/pix.ts';
import { api, ErroApi, useDados } from '../api.ts';
import { centavos, diaHora, plural, reais, valorCampo } from '../formato.ts';
import { Campo, Carregando, Papel, Situacao, useAcao, useAviso, useCopiar } from '../ui/base.tsx';
import { Historico } from '../ui/bolao.tsx';
import { Participar, PedirTurma } from '../ui/entrada.tsx';
import { BotaoEnviar } from '../ui/enviar.tsx';
import { acompanhantes, COM_ITENS, DialogoPix, FaixaEvento, ListaCompras, Meta, Pagamentos, papelNoJogo, PorNaAgenda, Presenca, QuemVai, ResponderPresenca, ResumoContas } from '../ui/evento.tsx';
import { Marca } from '../ui/marca.tsx';
import { FormDespesa, FormPresente, porCategoria } from './Evento.tsx';

type Pessoal = EventoConvidado & { abrirPar: 'pin' | 'conta' | 'entrar' | 'criar_pin' };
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
export const linkInvalido = (erro: ErroApi | null) => (erro?.status === 404 || erro?.status === 400 ? new ErroApi('Este link não vale mais ou foi copiado pela metade. Peça outro ao organizador.', 404) : erro);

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
          {meu && comItens && <Acerto {...meu} />}
          {e.recado && <Papel><h2 className="mb-1 text-xl">Recado do organizador</h2><p className="whitespace-pre-line [overflow-wrap:anywhere]">{e.recado}</p></Papel>}
          {comItens && (e.itens.length > 0 || e.modulo === 'almoco' || (meu && e.status === 'marcado' && +new Date(e.em) > Date.now())) && <Itens e={e} meu={meu} />}
          {e.modulo === 'festa' && <Presentes e={e} meu={meu} />}
          {meu && e.modulo === 'amigo' && <Desejos {...meu} />}
          {e.resumo && <Papel><h2 className="mb-1 text-xl">O que aconteceu</h2><p className="whitespace-pre-line [overflow-wrap:anywhere]">{e.resumo}</p></Papel>}
          {comItens && <Gastos e={e} meu={meu} />}
          <Papel>
            <h2 className="mb-1 text-xl">{vaquinha ? 'Quem foi convidado' : !e.campanha ? 'Convidados' : e.campanha.jogo === 'rpg' ? 'Mesa' : 'Quem joga'}</h2>
            <ul className="divide-y divide-linha">
              {e.convidados.map((c, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-2.5">
                  <span><span className="font-semibold">{c.nome}</span><span className="block text-[0.9375rem] text-lapis empty:hidden">{[e.campanha && papelNoJogo(e.campanha.jogo, c), acompanhantes(c) && `Mais ${acompanhantes(c)}`].filter(Boolean).join('. ')}</span></span>
                  {!vaquinha && <Presenca resposta={c.resposta} />}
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
        {!aberto && <Presenca resposta={eu.resposta} />}
      </div>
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
  const copiar = useCopiar();
  const [qr, setQr] = useState('');
  const codigo = useMemo(() => (p.pix ? pixCopiaECola({ ...p.pix, centavos: p.valor }) : ''), [p.pix, p.valor]);
  const pagar = p.situacao === 'pendente';
  useEffect(() => { if (codigo && pagar) QRCode.toDataURL(codigo, { margin: 1, width: 440 }).then(setQr, () => setQr('')); }, [codigo, pagar]);
  const enviar = (texto: string) => <BotaoEnviar url={`${url}/pagamentos/${p.id}/comprovante`} pronto={setDados} sucesso="Comprovante enviado. Quem recebe vai conferir.">{texto}</BotaoEnviar>;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-xl">{reais(p.valor)}{p.para && ` para ${p.para}`}</h3><Situacao pagamento={p.situacao} encerrado={false} /></div>
      {p.situacao === 'em_analise' && <div className="mt-3 space-y-3"><p>Seu comprovante chegou e aguarda a conferência.</p>{enviar('Enviar outro comprovante')}</div>}
      {pagar && (
        <>
          {p.motivoRecusa && <p className="nota nota-erro mt-3"><strong>Pediram outro comprovante:</strong> {p.motivoRecusa}</p>}
          <ol className="mt-4 grid gap-6 sm:grid-cols-2">
            <li>
              <h4 className="mb-2 text-lg font-bold">1. Pague pelo Pix</h4>
              {p.pix ? (
                <div className="space-y-3">
                  {qr && <img src={qr} alt="QR Code do Pix" className="hidden size-44 sm:block" />}
                  <p>Pix para <strong>{p.pix.titular || p.para}</strong>.<br /><span className="text-lapis [overflow-wrap:anywhere]">Chave {p.pix.chave}</span></p>
                  <button type="button" className="botao botao-principal w-full" onClick={() => void copiar(codigo, 'Código Pix copiado. Cole no aplicativo do banco.')}><Copy size={18} aria-hidden /> Copiar código Pix</button>
                </div>
              ) : <p>{p.para} ainda não informou a chave Pix. Combine o pagamento direto.</p>}
            </li>
            <li><h4 className="mb-2 text-lg font-bold">2. Envie o comprovante</h4><p className="mb-3">Pode ser o print da tela ou o PDF do banco. Só quem recebe e quem gere o evento veem.</p>{enviar('Enviar comprovante')}</li>
          </ol>
        </>
      )}
    </div>
  );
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
      {e.recebo.length > 0 && (
        <>
          <h3 className="text-lg">Você recebe</h3>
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
      {p && e.status !== 'cancelado' && <Pagar p={p} url={url} setDados={setDados} />}
    </Papel>
  );
}

function Gastos({ e, meu }: { e: EventoGeral; meu: Props | null }) {
  const { ocupado, executar } = useAcao();
  const aberto = meu && !e.contas.fechadasEm && e.status !== 'cancelado';
  if (!e.despesas.length && !aberto) return null;
  return (
    <Papel>
      <h2 className="text-xl">Gastos</h2>
      {aberto && <p className="mb-2 text-lapis">Comprou algo para o evento? Registre, e o valor entra na divisão.</p>}
      <ul className="mb-3 divide-y divide-linha">
        {e.despesas.map((d) => (
          <li key={d.id} className="flex items-center gap-3 py-2.5">
            <p className="min-w-0 flex-1 [overflow-wrap:anywhere]"><span className="font-semibold">{d.descricao}</span><span className="block text-lapis">{d.quem} pagou</span></p><strong className="whitespace-nowrap">{reais(d.valor)}</strong>
            {aberto && meu.e.eu.despesas.includes(d.id) && <button type="button" className="botao-icone hover:text-falta!" aria-label={`Remover ${d.descricao}`} disabled={ocupado} onClick={() => void executar(async () => meu.setDados(await api('DELETE', `${meu.url}/despesas/${d.id}`)), 'Gasto removido.')}><Trash2 size={18} /></button>}
          </li>
        ))}
      </ul>
      {aberto && <FormDespesa enviar={async (c) => meu.setDados(await api('POST', `${meu.url}/despesas`, c))} />}
    </Papel>
  );
}

// Listas

function Itens({ e, meu }: { e: EventoGeral; meu: Props | null }) {
  const { ocupado, executar } = useAcao();
  const [oferecendo, setOferecendo] = useState(false);
  const pode = meu && e.status === 'marcado' && meu.e.eu.resposta !== 'nao' && +new Date(e.em) > Date.now();
  return (
    <Papel>
      <h2 className="mb-1 text-xl">{e.modulo === 'almoco' ? 'Cardápio' : 'Quem leva o quê'}</h2>
      {!e.itens.length && <p className="text-lapis">{e.modulo === 'almoco' ? 'O cardápio ainda está vazio.' : 'A lista ainda está vazia.'}</p>}
      {porCategoria(e.itens).map(([cat, lista]) => (
        <div key={cat} className="mt-2">
          {e.modulo === 'almoco' && <h3 className="text-lg">{CATEGORIAS[cat]}</h3>}
          <ul className="divide-y divide-linha">
            {lista.map((i) => {
              const minha = Boolean(meu?.e.eu.itens.includes(i.id));
              return (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                  <p className="min-w-32 flex-1 [overflow-wrap:anywhere]"><span className="font-semibold">{i.nome}</span>{i.quantidade && <span className="text-lapis">, {i.quantidade}</span>}<span className="block text-lapis">{minha ? 'Você leva' : i.responsavel ? `${i.responsavel} leva` : 'Ninguém assumiu'}</span></p>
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
    </Papel>
  );
}

function Presentes({ e, meu }: { e: EventoGeral; meu: Props | null }) {
  const { ocupado, executar } = useAcao();
  const dono = meu?.e.eu.homenageado;
  const reservas = meu?.e.reservas;
  const marcado = e.status === 'marcado';
  const minhas = new Set(reservas?.minhas.map((m) => m.id));
  const reservar = (id: string, sim: boolean) => void executar(async () => meu!.setDados(await api('POST', `${meu!.url}/presentes/${id}`, { reservar: sim })), sim ? 'Presente reservado para você.' : 'Reserva desfeita.');
  if (!e.presentes.length && !dono && !reservas?.minhas.length) return null;
  return (
    <Papel>
      <h2 className="mb-1 text-xl">Lista de presentes</h2>
      <p className="mb-2 text-lapis">{dono ? 'Só ideias, ninguém é obrigado. Você não vê o que foi reservado.' : reservas ? `Reserve para ninguém comprar igual. ${e.homenageado?.split(' ')[0]} não vê as reservas.` : 'Quem reserva faz isso pelo link pessoal.'}</p>
      {reservas?.minhas.filter((m) => m.retirado).map((m) => <p key={m.id} className="nota nota-alerta mb-2"><strong>{m.nome}</strong> saiu da lista depois da sua reserva. Se ainda não comprou, escolha outro. <button type="button" className="link" disabled={ocupado} onClick={() => reservar(m.id, false)}>Entendi</button></p>)}
      <ul className="divide-y divide-linha">
        {e.presentes.map((p) => {
          const minha = minhas.has(p.id);
          const tomado = reservas?.tomadas.includes(p.id) && !minha;
          return (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <p className="min-w-32 flex-1 [overflow-wrap:anywhere]"><span className="font-semibold">{p.link ? <a className="link" href={p.link} target="_blank" rel="noreferrer">{p.nome}</a> : p.nome}</span>{(minha || tomado) && <span className="block text-lapis">{minha ? 'Reservado por você' : 'Já reservado'}</span>}</p>
              {marcado && reservas && !tomado && <button type="button" className={`botao botao-pequeno ${minha ? 'botao-perigo' : ''}`} aria-label={`${minha ? 'Desfazer reserva' : 'Reservar'}: ${p.nome}`} disabled={ocupado} onClick={() => reservar(p.id, !minha)}>{minha ? 'Desfazer reserva' : 'Reservar'}</button>}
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
  const [par, setPar] = useState<{ nome: string; desejos: string; numero: number } | null>(null);
  if (!e.sorteio.em) return <Papel><h2 className="text-xl">Quem você tirou</h2><p className="mt-1 text-lapis">O sorteio ainda não foi feito. Depois dele, o nome aparece aqui, só para você.</p></Papel>;
  if (!e.eu.noSorteio) return null;
  const criar = e.abrirPar === 'criar_pin';
  const ver = (corpo: object) => void executar(async () => {
    const r = await api<{ nome: string; desejos: string }>('POST', `${url}/revelar`, corpo);
    // As duas mudanças juntas: a página atualizada depois do nome apagaria um PIN já digitado.
    const nova = await api('GET', url);
    setDados(nova);
    setPar({ ...r, numero: e.sorteio.numero });
  });
  // Um novo sorteio apaga o par que estava na tela.
  if (par && par.numero === e.sorteio.numero) {
    return (
      <Papel className="border-2! border-caneta! text-center">
        <Gift size={40} aria-hidden className="mx-auto mb-2 text-caneta" /><p className="text-lapis">Você tirou</p><h2 className="text-3xl [overflow-wrap:anywhere]">{par.nome}</h2>
        <p className="mt-3 whitespace-pre-line [overflow-wrap:anywhere]">{par.desejos ? <><strong>Gostaria de ganhar:</strong> {par.desejos}</> : 'Ainda não escreveu o que gostaria de ganhar.'}</p>
        <button type="button" className="botao mt-4" onClick={() => setPar(null)}>Esconder</button>
      </Papel>
    );
  }
  return (
    <Papel>
      <h2 className="text-xl">Quem você tirou</h2>
      {e.sorteio.numero > 1 && <p className="nota nota-alerta mt-2">Houve um novo sorteio em {diaHora(e.sorteio.em)}. Se você já tinha visto um nome, ele não vale mais.</p>}
      {e.eu.vistoEm && <p className="mt-1 text-lapis">O nome foi visto pela primeira vez em {diaHora(e.eu.vistoEm)}. Se não foi você, avise e peça um novo sorteio.</p>}
      {e.abrirPar === 'conta' && <button type="button" className="botao botao-principal mt-3" disabled={ocupado} onClick={() => ver({})}>Ver quem eu tirei</button>}
      {e.abrirPar === 'entrar' && <p className="mt-2">Este link é de alguém com conta. <Link className="link" to="/">Entre na sua conta</Link> e abra o link de novo para ver o nome.</p>}
      {(criar || e.abrirPar === 'pin') && (
        <form className="mt-2 space-y-3" onSubmit={(ev) => { ev.preventDefault(); ver({ pin: new FormData(ev.currentTarget).get('pin'), ...(criar ? { criar: true } : {}) }); }}>
          <p>{criar ? 'Crie um PIN de 4 a 8 números. Ele será pedido sempre que você quiser ver o nome, e ninguém consegue recuperar.' : 'Digite o PIN que você criou. Se não foi você que criou, alguém abriu este link antes: peça um novo sorteio.'}</p>
          <div className="flex flex-wrap items-end gap-2"><div className="w-40"><Campo rotulo="PIN"><input key={e.abrirPar} className="campo" type="password" name="pin" inputMode="numeric" pattern="[0-9]{4,8}" title="De 4 a 8 números" autoComplete="off" required /></Campo></div><button className="botao botao-principal" disabled={ocupado}>{criar ? 'Criar PIN e ver' : 'Ver quem eu tirei'}</button></div>
        </form>
      )}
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
