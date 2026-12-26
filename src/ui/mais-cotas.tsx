import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { Pedido } from '../../server/boloes.ts';
import { api } from '../api.ts';
import { centavos, reais } from '../formato.ts';
import { DE_ONDE } from '../links.ts';
import { Campo, Dialogo, Situacao, useAcao, useConfirmar } from './base.tsx';
import { Cotas } from './entrada.tsx';
import { BotaoEnviar } from './enviar.tsx';
import { nomePedido } from './pedidos.tsx';
import { PagarPix, type DestinoPix } from './pix.tsx';

interface Oferta {
  /** Página pessoal de quem pede. */
  url: string;
  /** Valor de uma cota. Nulo na vaquinha, em que cada um escolhe quanto dá. */
  valorCota: number | null;
  /** O que é uma cota, onde isso não é óbvio. */
  explica?: string;
  pix: DestinoPix | null;
  para?: string;
  pronto: (r: any) => void;
}

/** Para quem já teve o pagamento confirmado: pedir mais cotas, pagar, enviar o comprovante e acompanhar a resposta. */
export function MaisCotas({ pedidos, pode, ...o }: Oferta & { /** Todos os da pessoa, do mais antigo para o mais novo. */ pedidos: Pedido[]; /** Dá para pedir agora. */ pode: boolean }) {
  const [aberto, setAberto] = useState(false);
  const { ocupado, executar } = useAcao();
  const confirmar = useConfirmar();
  const livre = o.valorCota === null;
  const espera = pedidos.find((d) => d.situacao === 'aberto');
  const recusado = pedidos.at(-1)?.situacao === 'recusado' ? pedidos.at(-1)! : null;
  if (!espera && !recusado && !pode) return null;
  async function desistir(d: Pedido) {
    if (!await confirmar({ titulo: 'Desistir do pedido?', texto: 'O que você já pagou continua valendo.', acao: 'Desistir do pedido' })) return;
    void executar(async () => o.pronto(await api('DELETE', `${o.url}/pedidos/${d.id}`)), 'Pedido retirado.');
  }
  return (
    <div className="mt-6 space-y-3 border-t border-linha pt-4">
      {espera ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg">{nomePedido(espera)}, {reais(espera.valor)}</h3><Situacao pagamento="aberto" /></div>
          <p>{espera.comprovantes.length ? 'O comprovante chegou. ' : ''}Quem organiza ainda vai aprovar. Até lá, {livre ? 'este valor não entra na vaquinha' : 'nada muda na sua parte'}.</p>
          {!espera.comprovantes.length && (o.pix ? <div className="max-w-sm"><PagarPix pix={o.pix} para={o.para ?? ''} centavos={espera.valor} /></div> : <p>Falta a chave Pix. Combine o pagamento direto com {o.para || 'quem organiza'}.</p>)}
          <div className="flex flex-wrap gap-2">
            <BotaoEnviar url={`${o.url}/pedidos/${espera.id}/comprovante`} pronto={o.pronto} sucesso="Comprovante enviado. Quem organiza vai conferir.">{espera.comprovantes.length ? 'Enviar outro comprovante' : 'Enviar comprovante'}</BotaoEnviar>
            {!espera.comprovantes.length && <button type="button" className="botao botao-perigo" disabled={ocupado} onClick={() => void desistir(espera)}>Desistir do pedido</button>}
          </div>
        </>
      ) : (
        <>
          {recusado && <p className="nota nota-erro"><strong>Pedido não aprovado:</strong> {nomePedido(recusado).toLowerCase()}, {reais(recusado.valor)}. {recusado.motivoRecusa}{recusado.comprovantes.length > 0 && <span className="block">Se você já pagou, combine a devolução com quem organiza.</span>}</p>}
          {pode && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p>{livre ? 'Quer dar mais um valor?' : 'Quer mais cotas?'} <span className="text-lapis">Quem organiza precisa aprovar.</span></p>
              <button type="button" className="botao" onClick={() => setAberto(true)}><Plus size={18} aria-hidden /> {livre ? 'Contribuir com mais' : 'Adicionar cotas'}</button>
            </div>
          )}
        </>
      )}
      {aberto && pode && <Dialogo titulo={livre ? 'Contribuir com mais' : 'Adicionar cotas'} largo aoFechar={() => setAberto(false)}><NovoPedido {...o} aoFechar={() => setAberto(false)} /></Dialogo>}
    </div>
  );
}

function NovoPedido({ url, valorCota, explica, pix, para, pronto, aoFechar }: Oferta & { aoFechar: () => void }) {
  const { ocupado, executar } = useAcao();
  const [cotas, setCotas] = useState(1);
  const [texto, setTexto] = useState('');
  const valor = valorCota === null ? centavos(texto) ?? 0 : cotas * valorCota;
  const destino = `${url}/pedidos?${valorCota === null ? `valor=${valor}` : `cotas=${cotas}`}`;
  const concluir = (r: any) => { aoFechar(); pronto(r); };
  return (
    <div className="space-y-6">
      {valorCota === null
        ? <Campo rotulo="Quanto a mais (R$)" dica={texto && !valor ? 'Escreva o valor assim: 50,00.' : 'Soma no que você já deu.'}><input className="campo max-w-44" inputMode="decimal" placeholder="50,00" value={texto} onChange={(e) => setTexto(e.target.value)} data-foco /></Campo>
        : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="font-semibold">Quantas a mais?</p><p className="text-lapis">{reais(valorCota)} cada.{explica && ` ${explica}`}</p></div>
            <Cotas valor={cotas} trocar={setCotas} />
          </div>
        )}
      {valor > 0 && (
        <ol className="grid gap-6 sm:grid-cols-2">
          <li>
            <h3 className="mb-2 text-lg">1. Pague {reais(valor)}</h3>
            {pix ? <PagarPix pix={pix} para={para ?? ''} centavos={valor} /> : <p>Falta a chave Pix. Combine o pagamento direto com {para || 'quem organiza'}.</p>}
          </li>
          <li>
            <h3 className="mb-2 text-lg">2. Envie o pedido</h3>
            <p className="mb-3">{DE_ONDE} Quem organiza confere e aprova.</p>
            <div className="grid gap-2">
              <BotaoEnviar url={destino} pronto={concluir} sucesso="Pedido enviado com o comprovante.">Enviar com comprovante</BotaoEnviar>
              <button type="button" className="botao" disabled={ocupado} onClick={() => void executar(async () => concluir(await api('POST', destino)), 'Pedido enviado. Dá para mandar o comprovante depois.')}>Enviar sem comprovante</button>
            </div>
          </li>
        </ol>
      )}
    </div>
  );
}
