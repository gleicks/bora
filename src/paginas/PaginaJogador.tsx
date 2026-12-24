import { ReceiptText } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import type { PaginaDoJogador } from '../../server/campanhas.ts';
import { descreverJogo, JOGOS, maiuscula, mestreJoga, termos } from '../../shared/jogos.ts';
import { api, useDados } from '../api.ts';
import { diaLongo, falta, hora, plural, reais } from '../formato.ts';
import { Campo, Carregando, Papel, useAcao } from '../ui/base.tsx';
import { PedirTurma } from '../ui/entrada.tsx';
import { linkInvalido } from '../ui/erro.tsx';
import { Classificacao, Faixa, Local, Opcoes, OPCOES_PRESENCA, papelNoJogo, PorNaAgenda, Times } from '../ui/evento.tsx';
import { TopoPublico, VoltarOuTurma } from './PaginaEvento.tsx';

type Sessao = PaginaDoJogador['sessoes'][number];
type Props = { k: PaginaDoJogador; url: string; setDados: (k: PaginaDoJogador) => void };

/** Um link por jogador, para todas as sessões da campanha. */
export function PaginaJogador() {
  const { token } = useParams();
  const url = `/api/publico/jogador/${token}`;
  const { dados: k, setDados, erro, recarregar } = useDados<PaginaDoJogador>(url);
  const { ocupado, executar } = useAcao();
  useEffect(() => { if (k) document.title = k.nome; return () => { document.title = 'BORA'; }; }, [k]);
  if (!k) return <Carregando erro={linkInvalido(erro)} tentar={recarregar} />;
  const futuras = k.sessoes.filter((s) => !s.passou);
  const passadas = k.sessoes.filter((s) => s.passou).reverse();
  const props = { k, url, setDados };
  const t = termos(k.jogo);
  const { detalhe } = JOGOS[k.jogo];
  return (
    <>
      <TopoPublico />
      <Faixa tipo="jogo" jogo={k.jogo} chapeu={descreverJogo(k.jogo, k.sistema)} titulo={k.nome} topo={<VoltarOuTurma turma={k.turma} />}>
        <p className="mt-3 text-lg">{k.regra}<br /><strong className="font-semibold">{maiuscula(t.mestre)}: {k.mestre}{k.status === 'encerrada' && `. ${maiuscula(t.conjunto)} encerrad${t.o}`}</strong></p>
        {(k.local || k.mapa) && <p className="mt-2 text-lg"><Local local={k.local} mapa={k.mapa} /></p>}
      </Faixa>
      <main className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          <h2 className="text-2xl">{futuras.length ? `${k.eu.nome.split(' ')[0]}, em quais você vai?` : `Nenhuma ${t.encontro} marcada`}</h2>
          {futuras.map((s, i) => <Proxima key={s.id} s={s} {...props} destaque={i === 0} />)}
          <PedirTurma tipo="jogador" token={token!} nome={k.eu.nome} />
          {passadas.length > 0 && <Papel><h2 className="mb-1 text-xl">{t.historico} d{t.o} {t.conjunto}</h2><ul className="divide-y divide-linha">{passadas.map((s) => <Passada key={s.id} s={s} {...props} />)}</ul></Papel>}
        </div>
        <div className="space-y-4">
          {k.recado && <Papel><h2 className="mb-1 text-xl">Recado</h2><p className="whitespace-pre-line [overflow-wrap:anywhere]">{k.recado}</p></Papel>}
          <Classificacao ranking={k.ranking} />
          <Papel>
            <h2 className="mb-1 text-xl">{k.jogo === 'rpg' ? 'Mesa' : 'Quem joga'}</h2>
            <ul className="divide-y divide-linha">{k.jogadores.map((j, i) => <li key={i} className="py-2"><span className="font-semibold">{j.nome}</span><span className="block text-lapis empty:hidden">{papelNoJogo(k.jogo, j)}</span></li>)}</ul>
          </Papel>
          {detalhe && (mestreJoga(k.jogo) || !k.eu.mestre) && <Papel><form key={k.eu.personagem} className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); const personagem = new FormData(ev.currentTarget).get('personagem'); void executar(async () => setDados(await api('POST', `${url}/personagem`, { personagem })), `${detalhe} ${detalhe === 'Posição' ? 'salva' : 'salvo'}.`); }}>
            <Campo rotulo={detalhe === 'Posição' ? 'Sua posição' : 'Seu personagem'}><input className="campo" name="personagem" defaultValue={k.eu.personagem} maxLength={60} /></Campo><button className="botao" disabled={ocupado}>Salvar {detalhe.toLowerCase()}</button></form></Papel>}
        </div>
      </main>
      <footer className="mx-auto max-w-6xl px-4 pb-10 text-[0.9375rem] text-lapis">Este link é só seu: quem abrir responde no seu lugar.</footer>
    </>
  );
}

/** Leva à página da pessoa naquela data, onde ficam os gastos e o acerto. */
function Dinheiro({ s }: { s: Sessao }) {
  const { state } = useLocation();
  if (!s.minhas) return null;
  const { token, devo, conferir } = s.minhas;
  return (
    <Link to={`/v/${token}`} state={state} className={`botao botao-pequeno ${devo || conferir ? 'botao-principal' : ''}`}><ReceiptText size={18} aria-hidden />
      {devo ? `Pague ${reais(devo)}` : conferir ? `Confira ${plural(conferir, 'comprovante', 'comprovantes')}` : s.gastos ? `Gastos de ${reais(s.gastos)}` : 'Registrar gasto'}</Link>
  );
}

function Proxima({ s, k, url, setDados, destaque }: Props & { s: Sessao; destaque: boolean }) {
  const { ocupado, executar } = useAcao();
  const cancelada = s.status === 'cancelado';
  const t = termos(k.jogo);
  const faltam = k.minimo - s.jogadoresVao;
  const cheia = k.maximo > 0 && s.jogadoresVao >= k.maximo;
  return (
    <Papel className={destaque && !cancelada ? 'border-2! border-caneta!' : ''}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div><h3 className={`text-lg first-letter:uppercase ${cancelada ? 'text-lapis line-through' : ''}`}>{diaLongo(s.em)}, às {hora(s.em)}</h3>
          <p className="text-lapis">{cancelada ? `${maiuscula(t.encontro)} cancelada` : <>{falta(s.em).replace(/^./, (l) => l.toUpperCase())}{s.mudada && '. Data diferente da habitual'}</>}</p></div>
        {!cancelada && <p className="text-lapis">{s.mestreVai === 'nao' ? <span className="font-semibold text-falta">O {t.mestre} não vai</span> : faltam > 0 ? `${faltam === 1 ? 'Falta' : 'Faltam'} ${plural(faltam, 'jogador', 'jogadores')}` : k.maximo ? `${s.jogadoresVao} de ${plural(k.maximo, 'vaga', 'vagas')}` : plural(s.jogadoresVao, 'jogador confirmado', 'jogadores confirmados')}</p>}
      </div>
      {!cancelada && s.local && (s.local !== k.local || s.mapa !== k.mapa) && <p className="mb-3"><Local local={s.local} mapa={s.mapa} /></p>}
      {s.recado && <p className="nota mb-3 whitespace-pre-line [overflow-wrap:anywhere]">{s.recado}</p>}
      {s.status === 'marcado' && s.espera && <p className="nota nota-alerta mb-3">As vagas acabaram, e você está em <strong>{s.espera}º lugar na fila</strong>. Se alguém desistir, a vaga passa para você. Confira aqui antes de ir.</p>}
      {s.status === 'marcado' && cheia && s.convidado && s.minha !== 'vou' && <p className="mb-3">As vagas acabaram. Quem confirmar agora entra na fila de espera.</p>}
      {s.status === 'marcado' && s.convidado && <Opcoes rotulo={`Presença em ${diaLongo(s.em)}`} opcoes={OPCOES_PRESENCA} valor={s.minha} disabled={ocupado} trocar={(resposta) => void executar(async () => setDados(await api('POST', `${url}/sessoes/${s.id}/presenca`, { resposta })), 'Resposta salva.')} />}
      {!cancelada && s.vao.length > 0 && <p className="mt-3 text-[0.9375rem] text-lapis">{s.vao.length === 1 ? 'Vai' : 'Vão'}: {s.vao.join(', ')}{s.fila.length > 0 && `. Na fila: ${s.fila.join(', ')}`}</p>}
      {s.times.length > 0 && !cancelada && <div className="mt-3"><Times times={s.times} /></div>}
      {s.minha === 'vou' && !cancelada && <div className="mt-3 flex flex-wrap gap-2"><Dinheiro s={s} /><PorNaAgenda titulo={k.nome} em={s.em} local={s.local} mapa={s.mapa} classe="botao botao-pequeno" /></div>}
    </Papel>
  );
}

function Passada({ s, k, url, setDados }: Props & { s: Sessao }) {
  const { ocupado, executar } = useAcao();
  return (
    <li className="py-3">
      <h3 className="first-letter:uppercase">{diaLongo(s.em)}</h3>
      {s.times.length > 0 && <div className="my-2"><Times times={s.times} /></div>}
      {s.resumo && <p className="whitespace-pre-line [overflow-wrap:anywhere]">{s.resumo}</p>}
      {(s.gastos > 0 || s.minha === 'vou') && <div className="my-2"><Dinheiro s={s} /></div>}
      {k.eu.mestre ? (
        <details><summary className="link flex min-h-11 items-center">{s.resumo ? 'Editar resumo' : 'Escrever resumo'}</summary>
          <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); const resumo = new FormData(ev.currentTarget).get('resumo'); void executar(async () => setDados(await api('POST', `${url}/sessoes/${s.id}/resumo`, { resumo })), 'Resumo salvo.'); }}>
            <Campo rotulo={`Resumo da ${termos(k.jogo).encontro}`}><textarea className="campo min-h-40" name="resumo" defaultValue={s.resumo} maxLength={5000} /></Campo><button className="botao" disabled={ocupado}>Salvar resumo</button>
          </form></details>
      ) : !s.resumo && <p className="text-lapis">O {termos(k.jogo).mestre} ainda não escreveu o resumo.</p>}
    </li>
  );
}
