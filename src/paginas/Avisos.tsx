import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { AvisoVisto } from '../../server/avisos.ts';
import { api, useDados } from '../api.ts';
import { diaHora } from '../formato.ts';
import { AVISOS_DO_CELULAR, NO_APP, PROXIMO_NA_TELA, VERSAO_APP } from '../links.ts';
import { Carregando, Papel, useAcao } from '../ui/base.tsx';
import { useUsuario } from './Area.tsx';

/** Tudo o que o BORA avisou nesta conta. Abrir a página conta como leitura. */
export function Avisos() {
  const { usuario, setDados: setUsuario } = useUsuario();
  const { dados, erro, recarregar } = useDados<{ avisos: AvisoVisto[]; chavePush: string }>('/api/avisos');
  const ultimo = dados?.avisos.some((a) => !a.lido) ? dados.avisos[0]!.id : null;
  useEffect(() => {
    if (ultimo === null) return;
    // Se falhar, os avisos só continuam como novos.
    api<{ avisos: number }>('POST', '/api/avisos/lidos', { ate: ultimo }).then(({ avisos }) => setUsuario({ ...usuario, avisos }), () => {});
    // Só um aviso mais novo pede outra marcação, e não uma mudança na conta.
  }, [ultimo]);
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-5 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-3xl">Avisos</h1><Link to="/pagar" className="botao">O que falta pagar</Link></div>
      <Papel>
        {dados.avisos.length ? (
          <ul className="divide-y divide-linha">
            {dados.avisos.map((a) => (
              <li key={a.id}>
                <Link to={a.para} state={{ app: true }} className="group flex items-start gap-3 py-3">
                  <span aria-hidden className={`mt-2 size-2.5 shrink-0 rounded-full ${a.lido ? '' : 'bg-falta'}`} />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <span className={`block text-lg leading-tight group-hover:text-caneta ${a.lido ? 'font-semibold' : 'font-bold'}`}>{!a.lido && <span className="sr-only">Novo: </span>}{a.titulo}</span>
                    <span className="block">{a.texto}</span>
                    <span className="block text-[0.9375rem] text-lapis">{diaHora(a.em)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p>Nada por aqui ainda. O BORA avisa quando chega um convite, muda uma data, um prazo aperta ou um pagamento é aprovado.</p>}
      </Papel>
      <NesteAparelho chave={dados.chavePush} />
    </main>
  );
}

const ACEITA = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const IPHONE = /iPhone|iPad/.test(navigator.userAgent);

/** Liga os avisos na tela deste navegador. O pedido de permissão só pode sair de um toque. */
function NesteAparelho({ chave }: { chave: string }) {
  const { ocupado, executar } = useAcao();
  const [ligado, setLigado] = useState<boolean | null>(null);
  useEffect(() => {
    if (ACEITA) void navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((i) => setLigado(Boolean(i) && Notification.permission === 'granted'), () => setLigado(false));
  }, []);
  async function ligar() {
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('O navegador bloqueou os avisos do BORA. Libere as notificações deste site nas configurações do navegador e tente de novo.');
    await navigator.serviceWorker.register('/sw.js');
    const { pushManager } = await navigator.serviceWorker.ready;
    // Uma inscrição feita com a chave de outra instalação seria recusada.
    await (await pushManager.getSubscription())?.unsubscribe();
    const { endpoint } = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
    await api('POST', '/api/aparelhos', { endereco: endpoint, ligar: true });
    setLigado(true);
  }
  async function desligar() {
    const inscricao = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (inscricao) {
      await api('POST', '/api/aparelhos', { endereco: inscricao.endpoint, ligar: false });
      await inscricao.unsubscribe();
    }
    setLigado(false);
  }
  if (__DEMO__) return null;
  return (
    <Papel>
      <h2 className="text-xl">Avisos na tela {NO_APP ? 'do celular' : 'deste aparelho'}</h2>
      {NO_APP ? (VERSAO_APP < 2 ? <p className="mt-1 text-lapis">Esta versão do aplicativo não mostra avisos. Peça a nova a quem cuida do servidor.</p>
        : <><p className="mt-1 mb-3 text-lapis">O aplicativo procura avisos novos a cada 15 minutos, mesmo fechado. Com pouca bateria, pode demorar mais.</p>
          <div className="flex flex-wrap gap-2"><a className="botao" href={AVISOS_DO_CELULAR}>Ligar ou desligar avisos</a><a className="botao" href={PROXIMO_NA_TELA}>Pôr próximo evento na tela inicial</a></div></>)
        : !ACEITA ? <p className="mt-1 text-lapis">{IPHONE ? 'No iPhone, toque em Compartilhar e em Adicionar à Tela de Início. Abra o BORA por lá e volte a esta página.' : window.isSecureContext ? 'Este navegador não recebe avisos de páginas.' : 'Para receber, abra o BORA por um endereço que comece com https.'}</p>
          : <>
            <p className="mt-1 mb-3 text-lapis">Receba também com o BORA fechado. Vale para este navegador, enquanto você não sair da conta.</p>
            {ligado !== null && (ligado
              ? <button type="button" className="botao" disabled={ocupado} onClick={() => void executar(desligar, 'Avisos desligados neste aparelho.')}>Desligar avisos</button>
              : <button type="button" className="botao botao-principal" disabled={ocupado} onClick={() => void executar(ligar, 'Avisos ligados neste aparelho.')}>Ligar avisos</button>)}
          </>}
    </Papel>
  );
}
