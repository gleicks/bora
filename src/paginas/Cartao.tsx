import { useEffect } from 'react';
import { useParams } from 'react-router';
import { useDados } from '../api.ts';
import { plural } from '../formato.ts';
import { Carregando, Papel } from '../ui/base.tsx';
import { linkInvalido } from '../ui/erro.tsx';
import { Faixa } from '../ui/evento.tsx';
import { TopoPublico, VoltarOuTurma } from './PaginaEvento.tsx';

/** O cartão que a turma escreveu, para quem recebe o presente. Nada aqui leva à vaquinha nem aos valores. */
export function PaginaCartao() {
  const { token } = useParams();
  const { dados: c, erro, recarregar } = useDados<{ para: string; turma: string; mensagens: { nome: string; texto: string }[] }>(`/api/publico/cartao/${token}`);
  useEffect(() => { if (c) document.title = `Cartão para ${c.para}`; return () => { document.title = 'BORA'; }; }, [c]);
  if (!c) return <Carregando erro={linkInvalido(erro)} tentar={recarregar} />;
  return (
    <>
      <TopoPublico />
      <Faixa tipo="festa" chapeu="Cartão da turma" titulo={`Para ${c.para}`} topo={<VoltarOuTurma turma={c.turma} />}>
        <p className="mt-3 text-lg">{plural(c.mensagens.length, 'pessoa escreveu', 'pessoas escreveram')} para você.</p>
      </Faixa>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {c.mensagens.map((m, i) => <li key={i}><Papel className="flex h-full flex-col justify-between gap-4"><p className="text-lg whitespace-pre-line [overflow-wrap:anywhere]">{m.texto}</p><p className="font-semibold">{m.nome}</p></Papel></li>)}
        </ul>
      </main>
    </>
  );
}
