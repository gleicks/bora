import { StrictMode, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation, useNavigationType } from 'react-router';
import './estilo.css';
import { Area } from './paginas/Area.tsx';
import { Bolao } from './paginas/Bolao.tsx';
import { Boloes } from './paginas/Boloes.tsx';
import { Campanha, EditarCampanha } from './paginas/Campanha.tsx';
import { Conta } from './paginas/Conta.tsx';
import { Convite, NovaSenha } from './paginas/Convite.tsx';
import { Evento } from './paginas/Evento.tsx';
import { FormBolao } from './paginas/FormBolao.tsx';
import { FormEvento } from './paginas/FormEvento.tsx';
import { Inicio } from './paginas/Inicio.tsx';
import { PaginaModulo } from './paginas/Modulo.tsx';
import { NovoEvento } from './paginas/NovoEvento.tsx';
import { PaginaEvento } from './paginas/PaginaEvento.tsx';
import { PaginaJogador } from './paginas/PaginaJogador.tsx';
import { PaginaPublica } from './paginas/Publica.tsx';
import { Resultado, Resultados } from './paginas/Resultados.tsx';
import { Turma } from './paginas/Turma.tsx';
import { Turmas } from './paginas/Turmas.tsx';
import { Carregando, ProvedorAviso, ProvedorConfirmar } from './ui/base.tsx';

/** Página nova começa no topo. Ao voltar, o navegador cuida da posição. */
function AoTopo() {
  const { pathname } = useLocation();
  const tipo = useNavigationType();
  useLayoutEffect(() => { if (tipo !== 'POP') window.scrollTo(0, 0); }, [pathname, tipo]);
  return null;
}

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <ProvedorAviso>
    <ProvedorConfirmar>
      <BrowserRouter>
        <AoTopo />
        <Routes>
          <Route path="/b/:token" element={<PaginaPublica />} />
          <Route path="/p/:token" element={<PaginaPublica pessoal />} />
          <Route path="/e/:token" element={<PaginaEvento />} />
          <Route path="/v/:token" element={<PaginaEvento pessoal />} />
          <Route path="/m/:token" element={<PaginaJogador />} />
          <Route path="/convite/:token" element={<Convite />} />
          <Route path="/senha/:token" element={<NovaSenha />} />
          <Route element={<Area />}>
            <Route path="/" element={<Inicio />} />
            <Route path="/boloes" element={<Boloes />} />
            <Route path="/modulos/:modulo" element={<PaginaModulo />} />
            <Route path="/conta" element={<Conta />} />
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
          <Route path="*" element={<Carregando erro={new Error('Esta página não existe. Confira se o link foi copiado inteiro.')} />} />
        </Routes>
      </BrowserRouter>
    </ProvedorConfirmar>
    </ProvedorAviso>
  </StrictMode>,
);
