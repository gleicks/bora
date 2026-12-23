import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import './estilo.css';
import { Area } from './paginas/Area.tsx';
import { Bolao } from './paginas/Bolao.tsx';
import { FormBolao } from './paginas/FormBolao.tsx';
import { Grupo } from './paginas/Grupo.tsx';
import { Painel } from './paginas/Painel.tsx';
import { PaginaPublica } from './paginas/Publica.tsx';
import { Resultado, Resultados } from './paginas/Resultados.tsx';
import { Carregando, ProvedorAviso, ProvedorConfirmar } from './ui/base.tsx';

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <ProvedorAviso>
    <ProvedorConfirmar>
      <BrowserRouter>
        <Routes>
          <Route path="/b/:token" element={<PaginaPublica />} />
          <Route path="/p/:token" element={<PaginaPublica pessoal />} />
          <Route element={<Area />}>
            <Route path="/" element={<Painel />} />
            <Route path="/resultados" element={<Resultados />} />
            <Route path="/resultados/:loteria/:concurso?" element={<Resultado />} />
            <Route path="/grupos/:id" element={<Grupo />} />
            <Route path="/grupos/:grupoId/novo-bolao" element={<FormBolao />} />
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
