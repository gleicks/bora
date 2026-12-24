/**
 * Endereços que abrem uma tela. O servidor responde 404 para o resto, em vez de fingir que a página existe.
 * tests/paginas.test.ts compara esta lista com as rotas de src/main.tsx.
 */
export const PAGINAS = [
  '/b/:token', '/p/:token', '/e/:token', '/v/:token', '/m/:token', '/q/:token', '/c/:token', '/convite/:token', '/senha/:token',
  '/', '/boloes', '/modulos/:modulo', '/conta', '/avisos', '/pagar', '/resultados', '/resultados/:loteria/:concurso?', '/turmas', '/turmas/:id',
  '/turmas/:turmaId/novo-bolao', '/turmas/:turmaId/novo', '/turmas/:turmaId/novo/:tipo', '/eventos/:id', '/eventos/:id/editar',
  '/campanhas/:id', '/campanhas/:id/editar', '/boloes/:id', '/boloes/:id/editar',
];
