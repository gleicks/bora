import { Plus, Share2, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Enquete, Voto } from '../../server/rotas-enquetes.ts';
import { api, useDados } from '../api.ts';
import { diaHora, diaLongo, doCampo, hora, paraCampo, plural } from '../formato.ts';
import { RAIZ } from '../links.ts';
import { Campo, Carregando, Dialogo, LinkPronto, Papel, useAcao, useAviso, useConfirmar } from '../ui/base.tsx';
import { linkInvalido } from '../ui/erro.tsx';
import { Faixa, Opcoes } from '../ui/evento.tsx';
import { TopoPublico, VoltarOuTurma } from './PaginaEvento.tsx';

type Data = Enquete['datas'][number];
const OPCOES: { id: Voto; nome: string }[] = [{ id: 'sim', nome: 'Posso' }, { id: 'talvez', nome: 'Talvez' }, { id: 'nao', nome: 'Não posso' }];
const FEITOS: [Voto, string, string][] = [['sim', 'Pode', 'Podem'], ['talvez', 'Talvez', 'Talvez'], ['nao', 'Não pode', 'Não podem']];

// Quem vota sem conta recebe um código, guardado neste aparelho, para mudar o voto depois.
const CHAVE = 'bora-votei:';
function lembrado(token: string): { id: string; codigo: string } | null {
  try { return JSON.parse(localStorage.getItem(CHAVE + token) ?? 'null'); } catch { return null; }
}
function lembrar(token: string, voto: { id: string; codigo: string }) {
  try { localStorage.setItem(CHAVE + token, JSON.stringify(voto)); } catch { /* Navegador sem armazenamento: o voto vale, mas não dá para mudar depois. */ }
}

const quem = (e: Enquete, d: Data, voto: Voto) => e.votantes.filter((v) => v.votos[d.id] === voto).map((v) => v.nome);
/** As datas em que mais gente pode. O "talvez" só desempata. */
function melhores(e: Enquete): Data[] {
  const nota = (d: Data) => quem(e, d, 'sim').length * 1000 + quem(e, d, 'talvez').length;
  const livres = e.datas.filter((d) => !d.passou);
  const maior = Math.max(0, ...livres.map(nota));
  return maior ? livres.filter((d) => nota(d) === maior) : [];
}

/** Página da enquete, para votar e acompanhar. Quem criou também encerra por aqui. */
export function PaginaEnquete() {
  const { token } = useParams();
  const url = `/api/publico/enquete/${token}`;
  const { dados: e, setDados, erro, recarregar } = useDados<Enquete>(url);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => { if (e) document.title = e.titulo; return () => { document.title = 'BORA'; }; }, [e]);
  if (!e) return <Carregando erro={linkInvalido(erro)} tentar={recarregar} />;
  const aberta = !e.encerradaEm;
  return (
    <>
      <TopoPublico />
      <Faixa tipo={null} chapeu="Enquete de data" titulo={e.titulo} topo={<VoltarOuTurma turma={e.turma} />}
        acoes={aberta ? <button type="button" className="botao botao-faixa-cheio" onClick={() => setEnviando(true)}><Share2 size={18} aria-hidden /> Compartilhar</button>
          : e.gestao && e.escolhida && <Link className="botao botao-faixa-cheio" to={`/turmas/${e.gestao.turmaId}/novo?${new URLSearchParams({ em: paraCampo(e.escolhida), titulo: e.titulo })}`}><Plus size={18} aria-hidden /> Marcar evento nesta data</Link>}>
        <p className="mt-3 text-lg">{e.escolhida ? <>Data escolhida:<br /><strong className="font-semibold">{diaLongo(e.escolhida)}, às {hora(e.escolhida)}</strong></> : aberta ? <>Em que dia você pode?{e.organizador && <><br /><strong className="font-semibold">Quem pergunta: {e.organizador}</strong></>}</> : 'Enquete encerrada, sem data escolhida.'}</p>
      </Faixa>
      <main className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-6 lg:grid-cols-[1fr_20rem]">
        <Datas key={String(aberta)} e={e} url={url} token={token!} setDados={setDados} />
        <div className="space-y-4">
          {e.gestao && <Gerir e={e} gestao={e.gestao} setDados={setDados} />}
          <Papel>
            <h2 className="mb-1 text-xl">Quem votou</h2>
            {e.votantes.length ? <ul className="divide-y divide-linha">{e.votantes.map((v) => <li key={v.id} className="py-2 font-semibold">{v.nome}</li>)}</ul> : <p className="text-lapis">Ninguém votou ainda.</p>}
          </Papel>
        </div>
      </main>
      <footer className="mx-auto max-w-6xl px-4 pb-10 text-[0.9375rem] text-lapis">Quem tem o link vê os votos de todos.</footer>
      {enviando && <CompartilharEnquete token={token!} titulo={e.titulo} aoFechar={() => setEnviando(false)} />}
    </>
  );
}

function Datas({ e, url, token, setDados }: { e: Enquete; url: string; token: string; setDados: (e: Enquete) => void }) {
  const { ocupado, executar } = useAcao();
  const guardado = lembrado(token);
  const eu = e.votantes.find((v) => (e.membro ? v.eu : v.id === guardado?.id));
  const [votos, setVotos] = useState<Record<string, Voto>>(eu?.votos ?? {});
  const votando = !e.encerradaEm && e.datas.some((d) => !d.passou);
  const destaque = melhores(e);
  function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const nome = new FormData(ev.currentTarget).get('nome');
    void executar(async () => {
      const r = await api<{ enquete: Enquete; votanteId: string; codigo: string | null }>('POST', `${url}/votos`, {
        ...(nome ? { nome } : {}), ...(eu && !e.membro && guardado ? { codigo: guardado.codigo } : {}), votos: Object.entries(votos).map(([data, voto]) => ({ data, voto })),
      });
      if (r.codigo) lembrar(token, { id: r.votanteId, codigo: r.codigo });
      setDados(r.enquete);
    }, 'Voto salvo.');
  }
  return (
    <Papel className={votando && !eu ? 'min-w-0 border-2! border-caneta!' : 'min-w-0'}>
      <h2 className="text-xl">{votando ? 'Marque os dias em que você pode' : 'Votos por data'}</h2>
      {votando && <p className="text-lapis">{eu ? 'Seu voto está salvo. Dá para mudar até a enquete terminar.' : e.membro ? `Você vota como ${e.membro}.` : 'Não precisa de conta.'}</p>}
      <form onSubmit={enviar}>
        <ul className="divide-y divide-linha">
          {e.datas.map((d) => {
            const podem = quem(e, d, 'sim').length;
            return (
              <li key={d.id} className="space-y-3 py-4">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0"><h3 className={`text-lg first-letter:uppercase ${d.passou ? 'text-lapis' : ''}`}>{diaLongo(d.em)}, às {hora(d.em)}</h3>
                    {FEITOS.map(([voto, um, varios]) => [voto, quem(e, d, voto), um, varios] as const).filter(([, nomes]) => nomes.length).map(([voto, nomes, um, varios]) => <p key={voto} className="text-lapis">{nomes.length === 1 ? um : varios}: {nomes.join(', ')}</p>)}</div>
                  <p className="sm:text-right"><strong>{plural(podem, 'pode', 'podem')}</strong><span className="block font-semibold text-pago empty:hidden">{destaque.includes(d) && !e.encerradaEm && 'Melhor data até agora'}</span></p>
                </div>
                {votando && !d.passou && <Opcoes rotulo={`Seu voto para ${diaLongo(d.em)}`} opcoes={OPCOES} valor={votos[d.id] ?? null} disabled={ocupado} trocar={(voto) => setVotos({ ...votos, [d.id]: voto })} />}
              </li>
            );
          })}
        </ul>
        {votando && (
          <div className="space-y-3 border-t border-linha pt-4">
            {!e.membro && !eu && <Campo rotulo="Seu nome" dica="Aparece para quem tem o link."><input className="campo" name="nome" autoComplete="name" maxLength={60} required /></Campo>}
            <button className="botao botao-principal w-full" disabled={ocupado || !Object.keys(votos).length}>{eu ? 'Mudar voto' : 'Votar'}</button>
          </div>
        )}
      </form>
    </Papel>
  );
}

function Gerir({ e, gestao, setDados }: { e: Enquete; gestao: NonNullable<Enquete['gestao']>; setDados: (e: Enquete) => void }) {
  const ir = useNavigate();
  const confirmar = useConfirmar();
  const { ocupado, executar } = useAcao();
  const mudar = (corpo: object, sucesso: string) => void executar(async () => setDados(await api('POST', `/api/enquetes/${gestao.id}/situacao`, corpo)), sucesso);
  const melhor = melhores(e)[0]?.id ?? '';
  return (
    <Papel>
      <h2 className="mb-2 text-xl">Organizar</h2>
      <div className="space-y-2">
        {e.encerradaEm ? <button type="button" className="botao w-full" disabled={ocupado} onClick={() => mudar({ aberta: true }, 'Enquete reaberta.')}>Reabrir enquete</button> : (
          <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); mudar({ aberta: false, dataId: new FormData(ev.currentTarget).get('data') || null }, 'Enquete encerrada.'); }}>
            <Campo rotulo="Data escolhida" dica="Quem tem conta na turma recebe um aviso."><select key={melhor} className="campo" name="data" defaultValue={melhor}><option value="">Nenhuma delas</option>{e.datas.map((d) => <option key={d.id} value={d.id}>{diaHora(d.em)}</option>)}</select></Campo>
            <button className="botao botao-principal w-full" disabled={ocupado}>Encerrar enquete</button>
          </form>
        )}
        <button type="button" className="botao botao-perigo w-full" disabled={ocupado} onClick={async () => { if (await confirmar({ titulo: 'Excluir esta enquete?', texto: 'Os votos são apagados, e o link deixa de abrir.', acao: 'Excluir enquete' })) void executar(async () => { await api('DELETE', `/api/enquetes/${gestao.id}`); await ir(`/turmas/${gestao.turmaId}`, { replace: true }); }, 'Enquete excluída.'); }}>Excluir enquete</button>
      </div>
    </Papel>
  );
}

export function CompartilharEnquete({ token, titulo, aoFechar }: { token: string; titulo: string; aoFechar: () => void }) {
  return <LinkPronto titulo="Compartilhar a enquete" texto="O mesmo link serve para todos. Quem abrir vota, mesmo sem conta." link={`${RAIZ}/q/${token}`} mensagem={`Bora marcar? ${titulo}: diga em que dia você pode.`} aoFechar={aoFechar} />;
}

const MAXIMO = 10;
/** Janela de criar a enquete, aberta na página da turma. */
export function NovaEnquete({ turmaId, aoFechar, pronto }: { turmaId: string; aoFechar: () => void; pronto: (e: { token: string; titulo: string }) => void }) {
  const avisar = useAviso();
  const { ocupado, executar } = useAcao();
  const [datas, setDatas] = useState(['', '']);
  function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const titulo = String(new FormData(ev.currentTarget).get('titulo')).trim();
    const diferentes = [...new Set(datas)];
    if (diferentes.length < 2) return avisar('Escolha pelo menos duas datas diferentes.', true);
    void executar(async () => {
      const { token } = await api<{ token: string }>('POST', `/api/turmas/${turmaId}/enquetes`, { titulo, datas: diferentes.map(doCampo) });
      pronto({ token, titulo });
    }, 'Enquete criada.');
  }
  /** A data nova já vem no dia seguinte à última, no mesmo horário. */
  function outra() {
    const ultima = datas.at(-1);
    setDatas([...datas, ultima ? paraCampo(new Date(+new Date(doCampo(ultima)) + 86_400_000)) : '']);
  }
  return (
    <Dialogo titulo="Enquete de data" aoFechar={aoFechar}>
      <form className="space-y-4" onSubmit={enviar}>
        <p>Proponha de 2 a {MAXIMO} datas. A turma vota, e você escolhe a melhor. Quem tem conta na turma vê a enquete e recebe um aviso, então ela não serve para festa surpresa.</p>
        <Campo rotulo="O que vocês vão marcar?" dica="Como Churrasco de janeiro."><input className="campo" name="titulo" maxLength={80} required data-foco /></Campo>
        <fieldset className="space-y-2">
          <legend className="mb-1.5 font-semibold">Datas</legend>
          {datas.map((d, i) => (
            <div key={i} className="flex items-center gap-2">
              <input className="campo" type="datetime-local" aria-label={`Data ${i + 1}`} value={d} onChange={(ev) => setDatas(datas.map((x, n) => (n === i ? ev.target.value : x)))} required />
              {datas.length > 2 && <button type="button" className="botao-icone hover:text-falta!" aria-label={`Remover data ${i + 1}`} onClick={() => setDatas(datas.filter((_, n) => n !== i))}><Trash2 size={18} /></button>}
            </div>
          ))}
          {datas.length < MAXIMO && <button type="button" className="botao botao-pequeno" onClick={outra}><Plus size={18} aria-hidden /> Outra data</button>}
        </fieldset>
        <button className="botao botao-principal w-full" disabled={ocupado}>Criar enquete</button>
      </form>
    </Dialogo>
  );
}
