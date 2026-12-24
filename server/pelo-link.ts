import type { Consulta } from './db.ts';

/** Apaga cadastros feitos pelo link que ficaram sem nenhum evento. Usar dentro de db.turma, que limita à turma aberta. */
export const limparDeFora = (q: Consulta) => q(`DELETE FROM pessoas p WHERE pelo_link AND usuario_id IS NULL AND pediu_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM participacoes x WHERE x.pessoa_id = p.id) AND NOT EXISTS (SELECT 1 FROM convidados x WHERE x.pessoa_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM campanha_jogadores x WHERE x.pessoa_id = p.id) AND NOT EXISTS (SELECT 1 FROM campanhas x WHERE x.mestre_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM eventos x WHERE x.homenageado_id = p.id) AND NOT EXISTS (SELECT 1 FROM convites x WHERE x.pessoa_id = p.id)`);

/** Nome de quem já estava na turma com o mesmo WhatsApp, para quem organiza perceber um cadastro repetido. `p` é a tabela de pessoas da consulta. */
export const MESMO_TELEFONE = `CASE WHEN p.pelo_link AND p.telefone <> '' THEN (SELECT o.nome FROM pessoas o WHERE o.turma_id = p.turma_id AND o.id <> p.id AND o.telefone = p.telefone ORDER BY o.pelo_link, o.criado_em LIMIT 1) END AS mesmo_telefone`;
