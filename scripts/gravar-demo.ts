import type { FastifyInstance } from 'fastify';
import type { Banco } from '../server/db.ts';
import { IDS_LOTERIAS } from '../shared/loterias.ts';

/** Guarda a resposta de cada tela da demonstração, vista pela conta de `cookie`. */
export async function gravar({ app, db, cookie, links }: { app: FastifyInstance; db: Banco; cookie: string; links: { convite: string } }) {
  const respostas: Record<string, any> = {};
  let n = 0;
  const guardar = async (url: string) => {
    // Um endereço por pedido, para a gravação não esbarrar no limite por minuto.
    const r = await app.inject({ url, headers: { cookie }, remoteAddress: `10.0.${n >> 8}.${n++ & 255}` });
    if (r.statusCode === 429 || r.statusCode >= 500) throw new Error(`${url}: ${r.body}`);
    if (r.statusCode === 200) respostas[url] = r.json();
    return respostas[url];
  };
  for (const url of ['/api/eu', '/api/eu/dados', '/api/avisos', '/api/avisos/novos', '/api/boloes/conta', '/api/publico/entrada', '/api/inicio', '/api/contas', '/api/erros', '/api/loterias', `/api/publico${links.convite}`]) await guardar(url);
  for (const l of IDS_LOTERIAS) {
    await guardar(`/api/loterias/${l}/proximo`);
    const ultimo = await guardar(`/api/loterias/${l}/resultado`);
    // O botão Anterior e a busca pelo número funcionam para os dois últimos concursos.
    if (ultimo) for (const n of [ultimo.concurso, ultimo.concurso - 1]) await guardar(`/api/loterias/${l}/resultado/${n}`);
  }
  for (const tabela of ['turmas', 'boloes', 'eventos', 'campanhas']) for (const { id } of await db.q(`SELECT id FROM ${tabela}`)) await guardar(`/api/${tabela}/${id}`);
  const pessoais = { participacao: 'participacoes', convidado: 'convidados', jogador: 'campanha_jogadores' };
  const tokens = { bolao: 'boloes', evento: 'eventos', enquete: 'enquetes', ...pessoais };
  for (const [rota, tabela] of Object.entries(tokens)) for (const { token } of await db.q(`SELECT token FROM ${tabela} WHERE token IS NOT NULL`)) await guardar(`/api/publico/${rota}/${token}`);
  // Só a página de quem veio pelo link mostra o convite para a turma, mas todas perguntam.
  for (const [rota, tabela] of Object.entries(pessoais)) for (const { token } of await db.q(`SELECT token FROM ${tabela}`)) await guardar(`/api/publico/pessoal/${rota}/${token}/turma`);
  for (const { token } of await db.q('SELECT token FROM campanhas WHERE token IS NOT NULL')) await guardar(`/api/publico/evento/${token}`);
  for (const { token } of await db.q('SELECT cartao_token AS token FROM eventos WHERE cartao_token IS NOT NULL')) await guardar(`/api/publico/cartao/${token}`);
  return respostas;
}
