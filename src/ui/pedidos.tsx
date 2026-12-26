import { Check } from 'lucide-react';
import { useState } from 'react';
import type { Pedido } from '../../server/boloes.ts';
import { api } from '../api.ts';
import { plural, reais } from '../formato.ts';
import { arquivo } from '../links.ts';
import { Campo, Papel, Situacao, useAcao } from './base.tsx';

/** Na vaquinha não há cota, só o valor. */
export const nomePedido = (d: Pedido) => (d.cotas ? `Mais ${plural(d.cotas, 'cota', 'cotas')}` : 'Contribuição a mais');
export interface PedidoNaLista extends Pedido { /** Quem pediu, quando a lista mistura pessoas. */ de?: string; /** Quem recebe o dinheiro, quando não é o próprio evento ou bolão. */ para?: string | null }
interface Props { lista: PedidoNaLista[]; /** Só quem organiza responde. Sem este endereço, a lista apenas informa. */ url?: ((id: string) => string) | undefined; anexo: (id: string) => string; setDados: (r: any) => void }

/** Cotas a mais que alguém pediu depois de pagar. */
export function Pedidos({ lista, url, anexo, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  const [recusando, setRecusando] = useState<string | null>(null);
  const responder = (d: PedidoNaLista, corpo: object, sucesso: string) => executar(async () => setDados(await api('POST', url!(d.id), corpo)), sucesso);
  const dele = (d: PedidoNaLista) => (d.de ? `o pedido de ${d.de}` : `o pedido: ${nomePedido(d).toLowerCase()}`);
  return (
    <ul className="divide-y divide-linha">
      {lista.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
          <div className="min-w-40 flex-1">
            <p className={`leading-tight font-semibold ${d.de ? 'text-lg' : ''}`}>{d.de ?? nomePedido(d)}{d.de && <span className="font-normal"> {d.cotas ? `pede ${nomePedido(d).toLowerCase()}` : 'quer contribuir com mais'}</span>}</p>
            <p className="text-lapis">{reais(d.valor)}{d.para && ` para ${d.para}`}{d.comprovantes.length ? d.comprovantes.map((c, i) => <span key={c.id}>, <a className="link" href={arquivo(anexo(c.id))} target="_blank" rel="noreferrer">{i ? 'comprovante anterior' : 'ver comprovante'}</a></span>) : ', sem comprovante no BORA'}</p>
          </div>
          {(!url || d.situacao !== 'aberto') && <Situacao pagamento={d.situacao} />}
          {d.motivoRecusa && <p className="basis-full text-lapis">Motivo: {d.motivoRecusa}</p>}
          {url && d.situacao === 'aberto' && recusando !== d.id && (
            <div className="ml-auto flex flex-wrap gap-2">
              <button type="button" className="botao botao-pequeno" disabled={ocupado} aria-label={`Recusar ${dele(d)}`} onClick={() => setRecusando(d.id)}>Recusar</button>
              <button type="button" className={`botao botao-pequeno ${d.comprovantes.length ? 'botao-principal' : ''}`} disabled={ocupado} aria-label={`Aprovar ${dele(d)}`} onClick={() => void responder(d, { acao: 'aprovar' }, 'Pedido aprovado.')}><Check size={18} aria-hidden /> Aprovar</button>
            </div>
          )}
          {url && d.situacao === 'aprovado' && <button type="button" className="botao botao-pequeno botao-perigo ml-auto" disabled={ocupado} aria-label={`Desfazer a aprovação: ${nomePedido(d).toLowerCase()}`} onClick={() => void responder(d, { acao: 'desfazer' }, 'Aprovação desfeita. O pedido voltou a esperar resposta.')}>Desfazer</button>}
          {recusando === d.id && (
            <form className="basis-full space-y-3" onSubmit={async (ev) => { ev.preventDefault(); if (await responder(d, { acao: 'recusar', motivo: new FormData(ev.currentTarget).get('motivo') }, 'Pedido recusado. A pessoa lê o motivo no link dela.')) setRecusando(null); }}>
              <Campo rotulo="Por que não?" dica="A pessoa lê este texto no link dela. Se ela já pagou, combine a devolução."><input className="campo" name="motivo" maxLength={200} required autoFocus /></Campo>
              <div className="flex gap-2"><button type="button" className="botao" onClick={() => setRecusando(null)}>Voltar</button><button className="botao botao-principal flex-1" disabled={ocupado}>Recusar pedido</button></div>
            </form>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Caixa no alto da tela de quem organiza. Some quando ninguém espera resposta. */
export function PedidosAbertos({ lista, ajuda, ...resto }: Props & { ajuda: string }) {
  const abertos = lista.filter((d) => d.situacao === 'aberto');
  if (!abertos.length) return null;
  return (
    <Papel className="border-2! border-caneta!">
      <h2 className="text-xl">{plural(abertos.length, 'pedido espera', 'pedidos esperam')} a sua resposta</h2>
      <p className="text-lapis">{ajuda}</p>
      <Pedidos lista={abertos} {...resto} />
    </Papel>
  );
}
