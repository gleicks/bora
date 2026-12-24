import { lazy, StrictMode, Suspense, useLayoutEffect, type ComponentType, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter, Route, Routes, useLocation, useNavigationType } from 'react-router';
import './estilo.css';
import { Area } from './paginas/Area.tsx';
import { Inicio } from './paginas/Inicio.tsx';
import { Carregando, ProvedorAviso, ProvedorConfirmar } from './ui/base.tsx';
import { NaoEncontrada, ProvedorErro, Protecao } from './ui/erro.tsx';
import { Marca } from './ui/marca.tsx';

/** Cada tela é baixada quando alguém a abre. Quem recebe um convite não baixa a área de quem organiza. */
const tela = <M extends Record<N, ComponentType<any>>, N extends string>(baixar: () => Promise<M>, nome: N) => lazy(async () => ({ default: (await baixar())[nome] as M[N] }));
const Avisos = tela(() => import('./paginas/Avisos.tsx'), 'Avisos');
const Bolao = tela(() => import('./paginas/Bolao.tsx'), 'Bolao');
const Boloes = tela(() => import('./paginas/Boloes.tsx'), 'Boloes');
const Campanha = tela(() => import('./paginas/Campanha.tsx'), 'Campanha');
const EditarCampanha = tela(() => import('./paginas/Campanha.tsx'), 'EditarCampanha');
const Conta = tela(() => import('./paginas/Conta.tsx'), 'Conta');
const Convite = tela(() => import('./paginas/Convite.tsx'), 'Convite');
const NovaSenha = tela(() => import('./paginas/Convite.tsx'), 'NovaSenha');
const Evento = tela(() => import('./paginas/Evento.tsx'), 'Evento');
const FormBolao = tela(() => import('./paginas/FormBolao.tsx'), 'FormBolao');
const FormEvento = tela(() => import('./paginas/FormEvento.tsx'), 'FormEvento');
const PaginaModulo = tela(() => import('./paginas/Modulo.tsx'), 'PaginaModulo');
const NovoEvento = tela(() => import('./paginas/NovoEvento.tsx'), 'NovoEvento');
const PaginaCartao = tela(() => import('./paginas/Cartao.tsx'), 'PaginaCartao');
const PaginaEnquete = tela(() => import('./paginas/Enquete.tsx'), 'PaginaEnquete');
const PaginaEvento = tela(() => import('./paginas/PaginaEvento.tsx'), 'PaginaEvento');
const PaginaJogador = tela(() => import('./paginas/PaginaJogador.tsx'), 'PaginaJogador');
const PaginaPublica = tela(() => import('./paginas/Publica.tsx'), 'PaginaPublica');
const Pagar = tela(() => import('./paginas/Pagar.tsx'), 'Pagar');
const Resultado = tela(() => import('./paginas/Resultados.tsx'), 'Resultado');
const Resultados = tela(() => import('./paginas/Resultados.tsx'), 'Resultados');
const Turma = tela(() => import('./paginas/Turma.tsx'), 'Turma');
const Turmas = tela(() => import('./paginas/Turmas.tsx'), 'Turmas');

// Uma aba aberta antes de uma atualização procura arquivos que não existem mais. Recarregar traz os novos.
window.addEventListener('vite:preloadError', (e) => {
  const ultima = Number(sessionStorage.getItem('recarregou') ?? 0);
  if (Date.now() - ultima < 30_000) return;
  e.preventDefault();
  sessionStorage.setItem('recarregou', String(Date.now()));
  location.reload();
});

/** Página nova começa no topo. Ao voltar, o navegador cuida da posição. */
function AoTopo() {
  const { pathname } = useLocation();
  const tipo = useNavigationType();
  useLayoutEffect(() => { if (tipo !== 'POP') window.scrollTo(0, 0); }, [pathname, tipo]);
  return null;
}
/** Sem servidor, só o que vem depois do # pode mudar sem levar a um endereço que não existe. */
const Roteador = __DEMO__ ? HashRouter : BrowserRouter;
function Protegido({ children }: { children: ReactNode }) {
  return <Protecao local={useLocation().pathname}><Suspense fallback={<Carregando />}>{children}</Suspense></Protecao>;
}

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <ProvedorAviso>
    <ProvedorErro>
    <ProvedorConfirmar>
      <Roteador>
        <AoTopo />
        <Protegido>
          <Routes>
            {/* Tela nova entra também em shared/paginas.ts, para o servidor saber que ela existe. */}
            <Route path="/b/:token" element={<PaginaPublica />} />
            <Route path="/p/:token" element={<PaginaPublica pessoal />} />
            <Route path="/e/:token" element={<PaginaEvento />} />
            <Route path="/v/:token" element={<PaginaEvento pessoal />} />
            <Route path="/m/:token" element={<PaginaJogador />} />
            <Route path="/q/:token" element={<PaginaEnquete />} />
            <Route path="/c/:token" element={<PaginaCartao />} />
            <Route path="/convite/:token" element={<Convite />} />
            <Route path="/senha/:token" element={<NovaSenha />} />
            <Route element={<Area />}>
              <Route path="/" element={<Inicio />} />
              <Route path="/boloes" element={<Boloes />} />
              <Route path="/modulos/:modulo" element={<PaginaModulo />} />
              <Route path="/conta" element={<Conta />} />
              <Route path="/avisos" element={<Avisos />} />
              <Route path="/pagar" element={<Pagar />} />
              <Route path="/resultados" element={<Resultados />} />
              <Route path="/resultados/:loteria/:concurso?" element={<Resultado />} />
              <Route path="/turmas" element={<Turmas />} />
              <Route path="/turmas/:id" element={<Turma />} />
              <Route path="/turmas/:turmaId/novo-bolao" element={<FormBolao />} />
              <Route path="/turmas/:turmaId/novo" element={<NovoEvento />} />
              <Route path="/turmas/:turmaId/novo/:tipo" element={<FormEvento />} />
              <Route path="/eventos/:id" element={<Evento />} />
              <Route path="/eventos/:id/editar" element={<FormEvento />} />
              <Route path="/campanhas/:id" element={<Campanha />} />
              <Route path="/campanhas/:id/editar" element={<EditarCampanha />} />
              <Route path="/boloes/:id" element={<Bolao />} />
              <Route path="/boloes/:id/editar" element={<FormBolao />} />
            </Route>
            <Route path="*" element={<><header className="border-b border-linha bg-papel"><div className="mx-auto flex min-h-15 max-w-6xl items-center px-4"><a href={import.meta.env.BASE_URL} aria-label="BORA, ir para o início"><Marca /></a></div></header><NaoEncontrada /></>} />
          </Routes>
        </Protegido>
      </Roteador>
    </ProvedorConfirmar>
    </ProvedorErro>
    </ProvedorAviso>
  </StrictMode>,
);
