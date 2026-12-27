import { Check, Minus } from 'lucide-react';
import { useState } from 'react';
import type { Devolucao, Pedido } from '../../server/boloes.ts';
import { api } from '../api.ts';
import { diaHora, plural, reais } from '../formato.ts';
import { Dialogo, Papel, useAcao, useConfirmar } from './base.tsx';
import { Cotas } from './entrada.tsx';
import { nomePedido } from './pedidos.tsx';

export interface DevolucaoNaLista extends Devolucao { /** Quem recebe de volta, quando a lista mistura pessoas. */ de?: string }
interface Props { lista: DevolucaoNaLista[]; url: (id: string) => string; setDados: (r: any) => void }

/** Dinheiro de quem tirou cotas já pagas. Quem organiza marca o que já devolveu. */
export function Devolucoes({ lista, url, setDados }: Props) {
  const { ocupado, executar } = useAcao();
  const marcar = (d: DevolucaoNaLista, feita: boolean) => void executar(async () => setDados(await api('POST', url(d.id), { feita })), feita ? 'Devolução marcada. O valor saiu do total.' : 'Devolução desmarcada.');
  return (
    <ul className="divide-y divide-linha">
      {lista.map((d) => {
        const oQue = d.cotas ? `Tirou ${plural(d.cotas, 'cota', 'cotas')}` : 'Tirou a contribuição a mais';
        return (
          <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <div className="min-w-40 flex-1">
              <p className={`leading-tight font-semibold ${d.de ? 'text-lg' : ''}`}>{d.de ?? oQue}</p>
              <p className="text-lapis">{d.de && `${oQue}, `}{reais(d.valor)}{d.feitaEm ? `, devolvido em ${diaHora(d.feitaEm)}` : ' a devolver'}</p>
            </div>
            {d.feitaEm ? <button type="button" className="botao botao-pequeno botao-perigo ml-auto" disabled={ocupado} aria-label={`Desfazer a devolução de ${reais(d.valor)}`} onClick={() => marcar(d, false)}>Desfazer</button>
              : <button type="button" className="botao botao-pequeno ml-auto" disabled={ocupado} aria-label={`Já devolvi ${reais(d.valor)}${d.de ? ` a ${d.de}` : ''}`} onClick={() => marcar(d, true)}><Check size={18} aria-hidden /> Já devolvi</button>}
          </li>
        );
      })}
    </ul>
  );
}

/** Caixa no alto da tela de quem organiza. Some quando não há nada a devolver. */
export function DevolucoesAbertas({ lista, ...resto }: Props) {
  const abertas = lista.filter((d) => !d.feitaEm);
  if (!abertas.length) return null;
  return (
    <Papel className="border-2! border-caneta!">
      <h2 className="text-xl">Falta devolver {reais(abertas.reduce((t, d) => t + d.valor, 0))}</h2>
      <p className="text-lapis">Estas pessoas tiraram o que já tinham pagado. O valor sai do total quando você marcar que devolveu.</p>
      <Devolucoes lista={abertas} {...resto} />
    </Papel>
  );
}

/** Aviso, na página da pessoa, do que ela ainda tem a receber de volta. */
export function AReceberDeVolta({ lista }: { lista: Devolucao[] }) {
  const valor = lista.reduce((t, d) => t + (d.feitaEm ? 0 : d.valor), 0);
  return valor > 0 && <p className="nota nota-alerta mt-4">Você tem <strong>{reais(valor)}</strong> a receber de volta. Combine com quem organiza.</p>;
}

/** A pessoa escolhe quantas cotas já pagas quer tirar do bolão. */
export function TirarCotas({ url, cotas, valorCota, pronto }: { url: string; cotas: number; valorCota: number; pronto: (r: any) => void }) {
  const { ocupado, executar } = useAcao();
  const [aberto, setAberto] = useState(false);
  const [n, setN] = useState(1);
  const abrir = () => { setN(1); setAberto(true); };
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p>Quer menos cotas? <span className="text-lapis">Quem organiza devolve o valor.</span></p>
      <button type="button" className="botao" onClick={abrir}><Minus size={18} aria-hidden /> Tirar cotas</button>
      {aberto && (
        <Dialogo titulo="Tirar cotas" aoFechar={() => setAberto(false)}>
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><p className="font-semibold">Quantas a menos?</p><Cotas valor={n} max={cotas - 1} trocar={setN} /></div>
            <p>Você fica com {plural(cotas - n, 'cota', 'cotas')} e tem {reais(n * valorCota)} a receber de volta. O resto do seu pagamento continua valendo.</p>
            <button type="button" className="botao botao-perigo w-full" disabled={ocupado} onClick={async () => { if (await executar(async () => pronto(await api('POST', `${url}/remover`, { cotas: n })), 'Cotas atualizadas. Quem organiza foi avisado.')) setAberto(false); }}>Tirar {plural(n, 'cota', 'cotas')}</button>
          </div>
        </Dialogo>
      )}
    </div>
  );
}

/** Nos eventos, só o que foi pedido a mais pode sair. */
export function TirarPedidos({ url, pedidos, pronto }: { url: string; pedidos: Pedido[]; pronto: (r: any) => void }) {
  const { ocupado, executar } = useAcao();
  const confirmar = useConfirmar();
  const aprovados = pedidos.filter((d) => d.situacao === 'aprovado');
  async function tirar(d: Pedido) {
    if (!await confirmar({ titulo: `Tirar ${reais(d.valor)}?`, texto: 'O resto do que você pagou continua valendo. Quem organiza é avisado para devolver o valor.', acao: 'Tirar' })) return;
    void executar(async () => pronto(await api('POST', `${url}/pedidos/${d.id}/retirar`)), 'Pronto. Quem organiza foi avisado.');
  }
  return aprovados.length > 0 && (
    <ul className="mt-4 divide-y divide-linha">
      {aprovados.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
          <span>{nomePedido(d)}, {reais(d.valor)}</span>
          <button type="button" className="botao botao-pequeno" disabled={ocupado} aria-label={`Tirar: ${nomePedido(d).toLowerCase()}, ${reais(d.valor)}`} onClick={() => void tirar(d)}><Minus size={18} aria-hidden /> Tirar</button>
        </li>
      ))}
    </ul>
  );
}
