import { ArrowLeft, Copy } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { BolaoCompleto, BolaoPublico } from '../../server/boloes.ts';
import type { Entrada } from '../../server/entrada.ts';
import { MAX_COTAS } from '../../shared/entrada.ts';
import { pixCopiaECola } from '../../shared/pix.ts';
import { api, useDados } from '../api.ts';
import { diaHora, plural, reais } from '../formato.ts';
import { Carregando, Papel, Situacao, useAcao, useConfirmar, useCopiar } from '../ui/base.tsx';
import { Bilhetes, Contas, FaixaBolao, Historico, ListaJogos, Mapa, encerrado } from '../ui/bolao.tsx';
import { Cotas, esquecer, Participar, PedirTurma } from '../ui/entrada.tsx';
import { BotaoEnviar } from '../ui/enviar.tsx';
import { Marca } from '../ui/marca.tsx';

type Eu = Pick<BolaoCompleto['participacoes'][number], 'nome' | 'cotas' | 'valor' | 'pagamento' | 'motivoRecusa' | 'premio' | 'premioPagoEm' | 'comprovantes'> & { podeMudar: boolean };
type Pagina = BolaoPublico & { pix?: BolaoCompleto['pix']; eu?: Eu; entrada?: Entrada };

export function PaginaPublica({ pessoal }: { pessoal?: boolean }) {
  const { token } = useParams();
  // Quem abriu pela agenda ganha o caminho de volta.
  const veioDoApp = Boolean(useLocation().state?.app);
  const url = `/api/publico/${pessoal ? 'participacao' : 'bolao'}/${token}`;
  const { dados: b, setDados, erro, recarregar } = useDados<Pagina>(url);
  useEffect(() => {
    if (b) document.title = b.titulo;
    return () => { document.title = 'BORA'; };
  }, [b]);
  if (!b) return <Carregando erro={erro?.status === 404 || erro?.status === 400 ? new Error('Este link não vale mais ou foi copiado pela metade. Peça outro ao organizador.') : erro} tentar={recarregar} />;
  const pagos = b.participacoes.filter((p) => p.pagamento === 'pago').length;
  return (
    <>
      <div className="border-b border-linha bg-papel"><div className="mx-auto flex min-h-14 max-w-6xl items-center px-4"><Marca /></div></div>
      <FaixaBolao b={b} topo={veioDoApp
        ? <Link to="/boloes" className="inline-flex min-h-11 items-center gap-2 font-semibold"><ArrowLeft size={20} aria-hidden /> Bolões</Link>
        : <span className="font-semibold">{b.turma}</span>} />
      <main className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          {b.entrada && <Participar key={token} geral={`bolao/${token}`} entrada={b.entrada} acao="Entrar no bolão" onde="no bolão" valorCota={b.valorCota} recarregar={recarregar} />}
          {b.eu && <MinhaParte b={b} eu={b.eu} url={url} setDados={setDados} recarregar={recarregar} />}
          {pessoal && b.eu && <PedirTurma tipo="participacao" token={token!} nome={b.eu.nome} />}
          {b.recado && <Papel><h2 className="mb-1 text-xl">Recado do organizador</h2><p className="whitespace-pre-line">{b.recado}</p></Papel>}
          <Papel>
            <h2 className="mb-4 text-xl">Jogos</h2>
            {b.jogos.length ? <><Mapa b={b} /><div className="mt-6 border-t border-linha pt-5"><ListaJogos b={b} /></div></> : <p className="text-lapis">Os jogos aparecem aqui assim que forem registrados.</p>}
          </Papel>
          <Papel>
            <h2 className="mb-3 text-xl">Bilhete oficial</h2>
            {b.bilhetes.length ? <Bilhetes b={b} url={(id) => `/api/publico/bolao/${b.token}/bilhete/${id}`} /> : <p className="text-lapis">A foto do bilhete ainda não foi publicada.</p>}
          </Papel>
        </div>
        <div className="space-y-4">
          <Contas b={b} />
          <Papel>
            <h2 className="text-xl">Participantes</h2>
            <p className="mb-2 text-lapis">{pagos} de {b.participacoes.length} com pagamento confirmado</p>
            <ul className="divide-y divide-linha">
              {b.participacoes.map((p, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-2.5">
                  <span><span className="font-semibold">{p.nome}</span><span className="block text-[0.9375rem] text-lapis">{plural(p.cotas, 'cota', 'cotas')}{p.premio > 0 && `, prêmio de ${reais(p.premio)}${p.premioPagoEm ? ' pago' : ''}`}</span></span>
                  <Situacao pagamento={p.pagamento} encerrado={encerrado(b)} />
                </li>
              ))}
            </ul>
          </Papel>
          <Papel><details><summary className="py-2 text-xl font-bold">Histórico do bolão</summary><div className="mt-3"><Historico b={b} /></div></details></Papel>
        </div>
      </main>
      <footer className="mx-auto max-w-6xl px-4 pb-10 text-[0.9375rem] text-lapis">Registro interno da turma, sem vínculo com a Caixa. A aposta que vale é a do bilhete oficial.</footer>
    </>
  );
}

function MinhaParte({ b, eu, url, setDados, recarregar }: { b: Pagina; eu: Eu; url: string; setDados: (b: Pagina) => void; recarregar: () => Promise<void> }) {
  const copiar = useCopiar();
  const ir = useNavigate();
  const confirmar = useConfirmar();
  const { ocupado, executar } = useAcao();
  async function sair() {
    if (!await confirmar({ titulo: 'Sair do bolão?', texto: 'O seu link pessoal deixa de abrir. Para voltar, entre de novo pelo link do bolão.', acao: 'Sair do bolão' })) return;
    void executar(async () => { await api('DELETE', url); esquecer(url.replace('/api/publico/participacao', '/p')); await ir(`/b/${b.token}`, { replace: true }); }, 'Você saiu do bolão.');
  }
  const [qr, setQr] = useState('');
  const pagar = b.status === 'aberto' && eu.pagamento !== 'pago';
  const codigo = useMemo(() => (b.pix ? pixCopiaECola({ ...b.pix, centavos: eu.valor }) : ''), [b.pix, eu.valor]);
  useEffect(() => { if (codigo && pagar) QRCode.toDataURL(codigo, { margin: 1, width: 440 }).then(setQr, () => setQr('')); }, [codigo, pagar]);
  const enviar = (texto: string, principal: boolean) => <BotaoEnviar url={`${url}/comprovante`} pronto={setDados} sucesso="Comprovante enviado. O organizador vai conferir." principal={principal}>{texto}</BotaoEnviar>;
  return (
    <Papel className="border-2! border-caneta!">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl">{eu.nome.split(' ')[0]}, sua parte é {reais(eu.valor)}</h2>
          <p className="text-lapis">{plural(eu.cotas, 'cota', 'cotas')} de {reais(b.valorCota)}</p>
        </div>
        <Situacao pagamento={eu.pagamento} encerrado={encerrado(b)} />
      </div>
      {eu.pagamento === 'pago' && b.status !== 'cancelado' && <p className="mt-4">Pagamento confirmado. Você está no bolão{eu.premio > 0 && <>, e sua parte no prêmio é de <strong>{reais(eu.premio)}</strong>{eu.premioPagoEm ? `, paga em ${diaHora(eu.premioPagoEm)}` : ''}</>}.</p>}
      {b.status !== 'aberto' && eu.pagamento !== 'pago' && b.status !== 'cancelado' && <p className="mt-4">O bolão fechou sem o seu pagamento confirmado, por isso você ficou fora deste. Se houve engano, fale com o organizador antes do sorteio.</p>}
      {b.status === 'cancelado' && <p className="mt-4">Este bolão foi cancelado. Se você já pagou, combine a devolução com o organizador.</p>}
      {pagar && eu.pagamento === 'em_analise' && <div className="mt-4 space-y-3"><p>Seu comprovante chegou e aguarda a conferência do organizador.</p>{enviar('Enviar outro comprovante', false)}</div>}
      {pagar && eu.pagamento === 'pendente' && (
        <>
          {eu.motivoRecusa && <p className="nota nota-erro mt-4"><strong>O organizador pediu outro comprovante:</strong> {eu.motivoRecusa}</p>}
          <ol className="mt-5 grid gap-6 sm:grid-cols-2">
            <li>
              <h3 className="mb-2 text-lg">1. Pague até {diaHora(b.pagarAte)}</h3>
              {b.pix ? (
                <div className="space-y-3">
                  {qr && <img src={qr} alt="QR Code do Pix" className="hidden size-44 sm:block" />}
                  <p>Pix para <strong>{b.pix.titular}</strong>.<br /><span className="text-lapis [overflow-wrap:anywhere]">Chave {b.pix.chave}</span></p>
                  <button type="button" className="botao botao-principal w-full" onClick={() => void copiar(codigo, 'Código Pix copiado. Cole no aplicativo do banco.')}><Copy size={18} aria-hidden /> Copiar código Pix</button>
                </div>
              ) : <p>O organizador ainda não cadastrou a chave Pix. Combine o pagamento direto com ele.</p>}
            </li>
            <li>
              <h3 className="mb-2 text-lg">2. Envie o comprovante</h3>
              <p className="mb-3">Pode ser o print da tela ou o PDF do banco. Só o organizador vê o arquivo.</p>
              {enviar('Enviar comprovante', false)}
            </li>
          </ol>
        </>
      )}
      {eu.podeMudar && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-linha pt-4">
          <Cotas valor={eu.cotas} max={Math.max(MAX_COTAS, eu.cotas)} disabled={ocupado} trocar={(cotas) => void executar(async () => { await api('PUT', `${url}/cotas`, { cotas }); await recarregar(); }, 'Cotas atualizadas.')} />
          <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={() => void sair()}>Sair do bolão</button>
        </div>
      )}
    </Papel>
  );
}
