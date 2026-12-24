import type { FastifyInstance, FastifyRequest } from 'fastify';
import { IDS_JOGOS, maiuscula, termos, type Jogo } from '../shared/jogos.ts';
import type { Modulo } from '../shared/modulos.ts';
import type { Frequencia } from '../shared/sessoes.ts';
import { acessar, exigirGestao, type Alvo } from './acesso.ts';
import { exigirLogin, novoToken } from './auth.ts';
import { nomePublico } from './boloes.ts';
import { limparDeFora } from './pelo-link.ts';
import { carregarCampanha, completarSessoes, criarSessao, encerrarSessoes, incluirNaCampanha as incluir, INTOCADA, remarcarSessoes } from './campanhas.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { avisar } from './avisos.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import { comFila } from './eventos.ts';
import { dataHora, enderecoWeb, inteiro, objeto, texto, uuid } from './rotas-eventos.ts';
import { idUuid } from './rotas-turmas.ts';

const camposCampanha = {
  nome: texto(80, 1), jogo: { enum: IDS_JOGOS }, sistema: texto(60), mestreId: uuid, local: texto(200), mapa: enderecoWeb, recado: texto(1000),
  inicio: dataHora, frequencia: { enum: ['semanal', 'quinzenal', 'mensal', 'avulsa'] }, minimo: inteiro(0, 50), maximo: inteiro(0, 50),
};
interface CorpoCampanha { nome: string; jogo: Jogo; sistema?: string; mestreId: string; local?: string; mapa?: string; recado?: string; inicio: string; frequencia: Frequencia; minimo?: number; maximo?: number }
type Id = { Params: { id: string } };

export async function rotasCampanhas(app: FastifyInstance, { db, modulos }: { db: Banco; modulos: Modulo[] }) {
  app.addHook('preParsing', exigirLogin(db));
  const ligado = modulos.includes('games');

  async function entrar(req: FastifyRequest, alvo: Alvo) {
    const a = await acessar(db, req.usuario.id, alvo);
    if (!ligado) throw naoEncontrado('Grupo de jogo');
    return exigirGestao(a);
  }
  async function alterar(req: FastifyRequest, alvo: Alvo, fn: (q: Consulta, k: Linha) => Promise<unknown>, estado = 'ativa') {
    const a = await entrar(req, alvo);
    return db.turma(a.turmaId, async (q) => {
      const [k] = await q('SELECT * FROM campanhas WHERE id = $1 FOR UPDATE', [a.campanhaId]);
      if (!k) throw naoEncontrado('Grupo de jogo');
      const t = termos(k.jogo);
      const este = `${maiuscula(t.este)} ${t.conjunto}`;
      if (k.status !== estado) throw new Aviso(k.status === 'ativa' ? `${este} já está ativ${t.o}.` : `${este} está encerrad${t.o}. Reabra antes de mudar algo.`, 409);
      await fn(q, k);
      return carregarCampanha(q, k.id, a.pessoaId);
    });
  }

  /** Um aviso por jogo, e não um por data. Ele abre a página da pessoa, que reúne todas. */
  async function chamar(q: Consulta, id: string, nome: string, pessoaIds: string[], quem: { id: string; nome: string }) {
    const [e] = await q(`SELECT id FROM eventos WHERE campanha_id = $1 AND status = 'marcado' AND em > now() ORDER BY em LIMIT 1`, [id]);
    if (e) await avisar(q, pessoaIds, { evento: e.id, chave: `jogo:${id}`, titulo: nome, texto: `${nomePublico(quem.nome)} incluiu você. Veja as datas e responda se vai.` }, quem.id);
  }
  const exigirVagas = (c: CorpoCampanha) => { if (c.maximo && c.maximo < (c.minimo ?? 0)) throw new Aviso('O número de vagas está menor que o mínimo de jogadores.'); };
  /** As datas que ainda vão acontecer, para a fila andar quando sobra vaga. */
  const datasFuturas = (q: Consulta, id: string) => q(`SELECT * FROM eventos WHERE campanha_id = $1 AND status = 'marcado' AND em > now()`, [id]);
  const exigirPessoa = async (q: Consulta, id: string) => { if (!(await q('SELECT 1 FROM pessoas WHERE id = $1', [id])).length) throw naoEncontrado('Pessoa'); };

  app.post<Id & { Body: CorpoCampanha & { jogadorIds: string[] } }>('/api/turmas/:id/campanhas', {
    schema: { params: idUuid, body: objeto({ ...camposCampanha, jogadorIds: { type: 'array', maxItems: 50, uniqueItems: true, items: uuid } }, ['nome', 'jogo', 'mestreId', 'inicio', 'frequencia', 'jogadorIds']) },
  }, async (req) => {
    const c = req.body;
    const a = await acessar(db, req.usuario.id, { turma: req.params.id });
    if (!ligado) throw new Aviso('Este módulo está desligado neste servidor.', 403);
    exigirVagas(c);
    return db.turma(a.turmaId, async (q) => {
      await exigirPessoa(q, c.mestreId);
      const [k] = await q(`INSERT INTO campanhas (nome, sistema, mestre_id, organizador_id, local, mapa, recado, inicio, frequencia, minimo, jogo, maximo) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
        [c.nome.trim(), c.sistema?.trim() ?? '', c.mestreId, req.usuario.id, c.local?.trim() ?? '', c.mapa ?? '', c.recado?.trim() ?? '', c.inicio, c.frequencia, c.minimo ?? 0, c.jogo, c.maximo ?? 0]);
      await incluir(q, k!.id, [...new Set([c.mestreId, ...c.jogadorIds])]);
      if (c.frequencia === 'avulsa') await criarSessao(q, k!.id, new Date(c.inicio), false, req.usuario.nome);
      else await completarSessoes(q, k!.id, req.usuario.nome);
      await chamar(q, k!.id, c.nome.trim(), [c.mestreId, ...c.jogadorIds], req.usuario);
      return { id: k!.id as string };
    });
  });

  app.get<Id>('/api/campanhas/:id', { schema: { params: idUuid } }, async (req) => {
    const a = await entrar(req, { campanha: req.params.id });
    return db.turma(a.turmaId, (q) => carregarCampanha(q, a.campanhaId!, a.pessoaId));
  });

  app.put<Id & { Body: CorpoCampanha }>('/api/campanhas/:id', { schema: { params: idUuid, body: objeto(camposCampanha, ['nome', 'jogo', 'mestreId', 'inicio', 'frequencia']) } }, (req) => {
    const c = req.body;
    exigirVagas(c);
    return alterar(req, { campanha: req.params.id }, async (q, k) => {
      await exigirPessoa(q, c.mestreId);
      const local = c.local?.trim() ?? '';
      const mapa = c.mapa ?? '';
      await comFila(q, await datasFuturas(q, k.id), () => q(`UPDATE campanhas SET nome = $2, sistema = $3, mestre_id = $4, local = $5, mapa = $6, recado = $7, inicio = $8, frequencia = $9, minimo = $10, jogo = $11, maximo = $12 WHERE id = $1`,
        [k.id, c.nome.trim(), c.sistema?.trim() ?? '', c.mestreId, local, mapa, c.recado?.trim() ?? '', c.inicio, c.frequencia, c.minimo ?? 0, c.jogo, c.maximo ?? 0]));
      // Sessões com nome ou local próprios ficam como estão.
      await q(`UPDATE eventos SET titulo = $2 WHERE campanha_id = $1 AND status = 'marcado' AND em > now() AND titulo = $3`, [k.id, c.nome.trim(), k.nome]);
      await q(`UPDATE eventos SET local = $2, mapa = $3 WHERE campanha_id = $1 AND status = 'marcado' AND em > now() AND local = $4 AND mapa = $5`, [k.id, local, mapa, k.local, k.mapa]);
      if (c.frequencia !== k.frequencia || +new Date(c.inicio) !== +new Date(k.inicio)) {
        await q(`DELETE FROM eventos WHERE ${INTOCADA}`, [k.id]);
        // O que sobrou da regra antiga vira sessão avulsa e não atrapalha a conta da nova.
        await q('UPDATE eventos SET previsto_em = NULL WHERE campanha_id = $1', [k.id]);
      }
      await incluir(q, k.id, [c.mestreId]);
      await completarSessoes(q, k.id, req.usuario.nome);
    });
  });

  app.post<Id & { Body: { status: 'ativa' | 'encerrada' } }>('/api/campanhas/:id/situacao', { schema: { params: idUuid, body: objeto({ status: { enum: ['ativa', 'encerrada'] } }, ['status']) } }, (req) => {
    const { status } = req.body;
    return alterar(req, { campanha: req.params.id }, async (q, k) => {
      await q('UPDATE campanhas SET status = $2 WHERE id = $1', [k.id, status]);
      if (status === 'encerrada') return encerrarSessoes(q, k, req.usuario.nome);
      await remarcarSessoes(q, k, req.usuario.nome);
      await completarSessoes(q, k.id, req.usuario.nome);
    }, status === 'ativa' ? 'encerrada' : 'ativa');
  });

  app.post<Id & { Body: { em: string } }>('/api/campanhas/:id/sessoes', { schema: { params: idUuid, body: objeto({ em: dataHora }, ['em']) } },
    (req) => alterar(req, { campanha: req.params.id }, async (q, k) => {
      const em = new Date(req.body.em);
      if (+em < Date.now()) throw new Aviso('Escolha uma data que ainda não passou.');
      if ((await q(`SELECT 1 FROM eventos WHERE campanha_id = $1 AND em = $2 AND status = 'marcado'`, [k.id, em])).length) throw new Aviso(`Já existe uma ${termos(k.jogo).encontro} neste horário.`, 409);
      await criarSessao(q, k.id, em, false, req.usuario.nome);
    }));

  app.post<Id & { Body: { pessoaIds: string[] } }>('/api/campanhas/:id/jogadores', {
    schema: { params: idUuid, body: objeto({ pessoaIds: { type: 'array', minItems: 1, maxItems: 50, uniqueItems: true, items: uuid } }, ['pessoaIds']) },
  }, (req) => alterar(req, { campanha: req.params.id }, async (q, k) => {
    if (!(await incluir(q, k.id, req.body.pessoaIds))) throw new Aviso(`Estas pessoas já estão n${termos(k.jogo).o} ${termos(k.jogo).conjunto}.`, 409);
    await chamar(q, k.id, k.nome, req.body.pessoaIds, req.usuario);
  }));
  app.put<Id & { Body: { personagem: string } }>('/api/jogadores/:id', { schema: { params: idUuid, body: objeto({ personagem: texto(60) }, ['personagem']) } },
    (req) => alterar(req, { jogador: req.params.id }, (q) => q('UPDATE campanha_jogadores SET personagem = $2 WHERE id = $1', [req.params.id, req.body.personagem.trim()])));
  /** Para quando o link caiu em mãos erradas. O anterior deixa de valer na hora, inclusive nas sessões. */
  app.post<Id>('/api/jogadores/:id/novo-link', { schema: { params: idUuid } }, async (req) => {
    const a = await entrar(req, { jogador: req.params.id });
    return db.turma(a.turmaId, async (q) => {
      const [j] = await q('UPDATE campanha_jogadores SET token = $2 WHERE id = $1 RETURNING pessoa_id', [req.params.id, novoToken()]);
      const datas = (await q('SELECT c.id FROM convidados c JOIN eventos e ON e.id = c.evento_id WHERE e.campanha_id = $1 AND c.pessoa_id = $2', [a.campanhaId, j!.pessoa_id])).map((c) => c.id as string);
      await q('UPDATE convidados c SET token = x.token FROM unnest($1::uuid[], $2::text[]) AS x(id, token) WHERE c.id = x.id', [datas, datas.map(novoToken)]);
      return carregarCampanha(q, a.campanhaId!, a.pessoaId);
    });
  });
  app.delete<Id>('/api/jogadores/:id', { schema: { params: idUuid } }, (req) => alterar(req, { jogador: req.params.id }, async (q, k) => {
    const [j] = await q('SELECT pessoa_id FROM campanha_jogadores WHERE id = $1', [req.params.id]);
    if (j!.pessoa_id === k.mestre_id) throw new Aviso(`Esta pessoa é ${termos(k.jogo).mestre} d${termos(k.jogo).o} ${termos(k.jogo).conjunto}. Escolha outro ${termos(k.jogo).mestre} antes de remover.`, 409);
    // As sessões que já aconteceram continuam com a presença dela.
    const datas = await datasFuturas(q, k.id);
    const [uso] = await q(`SELECT 1 FROM convidados c WHERE c.pessoa_id = $1 AND c.evento_id = ANY($2::uuid[]) AND (EXISTS (SELECT 1 FROM despesas d WHERE d.convidado_id = c.id) OR EXISTS (SELECT 1 FROM pagamentos g WHERE c.id IN (g.de_id, g.para_id))) LIMIT 1`, [j!.pessoa_id, datas.map((d) => d.id)]);
    if (uso) throw new Aviso('Esta pessoa tem gastos ou pagamentos em uma data que ainda não passou. Acerte as contas antes de remover.', 409);
    await comFila(q, datas, () => q('DELETE FROM convidados WHERE pessoa_id = $1 AND evento_id = ANY($2::uuid[])', [j!.pessoa_id, datas.map((d) => d.id)]));
    await q('DELETE FROM campanha_jogadores WHERE id = $1', [req.params.id]);
    await limparDeFora(q);
  }));
}
