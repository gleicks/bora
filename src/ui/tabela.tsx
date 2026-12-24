import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

export interface Coluna<T> {
  titulo: string;
  celula: (item: T) => ReactNode;
  /** Largura ou alinhamento no computador. */
  classe?: string;
  /** Coluna de botões: sem rótulo no celular e com título só para leitor de tela. */
  acoes?: boolean;
  /** No celular: `false` esconde, e um texto troca o rótulo por estas classes de posição. Sem isso, a coluna vira um par com rótulo. */
  celular?: string | false;
}

/** Tabela no computador. No celular, cada linha vira um bloco: a primeira coluna em cima e as outras em pares. */
export function Tabela<T>({ rotulo, colunas, itens, chave, apagado }: { rotulo: string; colunas: Coluna<T>[]; itens: T[]; chave: (i: T) => string; apagado?: (i: T) => boolean }) {
  const compacta = colunas.some((c) => c.celular);
  // Mudar o display tira o papel de tabela para leitores de tela, então ele vai escrito.
  return (
    <div className="overflow-hidden rounded-2xl border border-linha bg-papel">
      <table role="table" aria-label={rotulo} className="block w-full text-left text-[0.9375rem] lg:table">
        <thead role="rowgroup" className="max-lg:sr-only lg:table-header-group">
          <tr role="row" className="border-b border-linha bg-balcao">
            {colunas.map((c) => <th key={c.titulo} role="columnheader" scope="col" className={`px-3 py-2.5 text-sm font-semibold whitespace-nowrap text-lapis first:pl-5 last:pr-5 ${c.classe ?? ''}`}>{c.acoes ? <span className="sr-only">{c.titulo}</span> : c.titulo}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block divide-y divide-linha lg:table-row-group">
          {itens.map((i) => (
            <tr key={chave(i)} role="row" className={`group relative grid gap-x-4 p-4 ${compacta ? 'grid-cols-[minmax(0,1fr)_auto] gap-y-2' : 'grid-cols-2 gap-y-3'} transition-colors has-[a[data-linha]]:hover:bg-[#f7f9fc] lg:table-row ${apagado?.(i) ? 'text-lapis' : ''}`}>
              {colunas.map((c, n) => {
                const conteudo = c.celula(i);
                const vazio = conteudo === null || conteudo === undefined || conteudo === '' || conteudo === false;
                return (
                  <td key={c.titulo} role="cell" className={`min-w-0 align-middle [overflow-wrap:anywhere] lg:px-3 lg:py-3.5 lg:first:pl-5 lg:last:pr-5 ${c.celular || (n === 0 || c.acoes ? 'max-lg:col-span-2' : '')} ${vazio || c.celular === false ? 'max-lg:hidden' : ''} ${c.classe ?? ''}`}>
                    {n > 0 && !c.acoes && c.celular === undefined && <span aria-hidden className="mb-0.5 block text-sm text-lapis lg:hidden">{c.titulo}</span>}
                    {vazio ? <span className="text-lapis"><span aria-hidden>–</span><span className="sr-only">Não informado</span></span> : conteudo}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Nome da linha. Com `para`, a linha inteira abre o endereço. */
export function NomeLinha({ icone, para, state, titulo, abaixo }: { icone?: ReactNode; para?: string | null | undefined; state?: object; titulo: string; abaixo?: ReactNode }) {
  return (
    <span className="flex items-center gap-3">
      {icone}
      <span className="min-w-0">
        {para ? <Link data-linha to={para} state={state} className="text-base leading-tight font-bold text-tinta group-hover:text-caneta after:absolute after:inset-0">{titulo}</Link> : <span className="text-base leading-tight font-bold text-tinta">{titulo}</span>}
        {abaixo && <span className="block text-lapis">{abaixo}</span>}
      </span>
    </span>
  );
}

export function IconeLinha({ cor, texto = '#fff', children }: { cor: string; texto?: string; children: ReactNode }) {
  return <span className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: cor, color: texto }}>{children}</span>;
}

/** O que falta fazer. Em destaque quando depende de quem está olhando. */
export function Passo({ texto, urgente }: { texto: string; urgente: boolean }) {
  return urgente
    ? <span className="inline-flex items-center gap-1.5 rounded-xl bg-analise-claro px-2.5 py-1 font-semibold text-analise"><CircleAlert size={16} aria-hidden className="shrink-0" />{texto}</span>
    : <span>{texto}</span>;
}

/** "8 de 12", com a barra. */
export function Progresso({ feito, total }: { feito: number; total: number }) {
  return (
    <span className="block max-w-28">
      <span><strong className="text-tinta">{feito}</strong> de {total}</span>
      <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[#e3e9f1]"><span className="block h-full rounded-full bg-pago" style={{ width: `${total ? (100 * feito) / total : 0}%` }} /></span>
    </span>
  );
}

/** Números que resumem a página, em uma faixa só. */
export function Quadro({ itens }: { itens: { nome: string; valor: ReactNode; detalhe?: ReactNode; alerta?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-linha bg-linha lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {itens.map((i) => (
        <div key={i.nome} className="min-w-0 bg-papel px-4 py-2.5 sm:py-3.5 max-lg:last:odd:col-span-2 sm:px-5">
          <dt className="text-sm text-lapis">{i.nome}</dt>
          <dd className={`mt-0.5 text-lg leading-snug font-bold [overflow-wrap:anywhere] ${i.alerta ? 'text-analise' : ''}`}>{i.valor}{i.detalhe && <span className="block text-[0.9375rem] font-normal text-lapis">{i.detalhe}</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
