import type { FastifyInstance, FastifyRequest } from 'fastify';
import { moduloDe, type Modulo } from '../shared/modulos.ts';
import { acessar, exigirAdmin, exigirGestao, type Modo } from './acesso.ts';
import { exigirLogin, gerarHash, lerSessao, novoToken } from './auth.ts';
import { avisar } from './avisos.ts';
import { carregarBolao } from './boloes.ts';
import { carregarCampanha } from './campanhas.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { acharEvento, entrarPeloLink, mudarMinhaParte, type CorpoEntrada, type Onde } from './entrada.ts';
import { Aviso, naoEncontrado } from './erros.ts';
import { carregarEvento, travarEvento, visaoGestao } from './eventos.ts';
import { exigirEspaco } from './rotas-contas.ts';
import { ligarConta } from './rotas-convites.ts';
import { inteiro, objeto } from './rotas-eventos.ts';
import { exigirVaga, idUuid, nomeLimpo, texto } from './rotas-turmas.ts';

const token = { type: 'string', pattern: '^[A-Za-z0-9_-]{24}$' };
type Id = { Params: { id: string } };
type T = { Params: { token: string } };

const PESSOAIS = {
  participacao: `SELECT x.pessoa_id, x.turma_id, 'boloes' AS modulo FROM participacoes x WHERE x.token = $1`,
  convidado: 'SELECT x.pessoa_id, x.turma_id, e.modulo FROM convidados x JOIN eventos e ON e.id = x.evento_id WHERE x.token = $1',
  jogador: `SELECT x.pessoa_id, x.turma_id, 'jogo' AS modulo FROM campanha_jogadores x WHERE x.token = $1`,
};
type P = { Params: { tipo: keyof typeof PESSOAIS; token: string } };
export interface OfertaTurma { turma: string; situacao: 'livre' | 'pedido' | 'membro'; conta: string | null }

/** Entrar em um evento pelo link geral, e pedir para entrar na turma depois. */
export async function rotasEntrada(app: FastifyInstance, { db, modo, modulos }: { db: Banco; modo: Modo; modulos: Modulo[] }) {
  const preParsing = exigirLogin(db);
  const ligado = (modulo: string) => modulos.includes(modulo === 'boloes' ? 'boloes' : moduloDe(modulo as any));
  const config = { rateLimit: { max: 20, timeWindow: '10 minutes' } };

  async function achar(tipo: 'bolao' | 'evento', t: string): Promise<{ turmaId: string; onde: Onde }> {
    if (tipo === 'evento') {
      const e = await acharEvento(db.q, t);
      if (!e || !ligado(e.modulo)) throw naoEncontrado('Evento');
      return e;
    }
    const [b] = await db.q('SELECT id, turma_id FROM boloes WHERE token = $1', [t]);
    if (!b || !ligado('boloes')) throw naoEncontrado('Bolão');
    return { turmaId: b.turma_id, onde: { tipo: 'bolao', id: b.id } };
  }

  app.post<{ Params: { tipo: 'bolao' | 'evento'; token: string }; Body: CorpoEntrada }>('/api/publico/entrar/:tipo/:token', {
    config,
    schema: { params: { type: 'object', properties: { tipo: { enum: ['bolao', 'evento'] }, token } }, body: objeto({ nome: texto(100), telefone: texto(30), cotas: inteiro(1, 20) }) },
  }, async (req) => {
    const u = await lerSessao(db, req);
    const { turmaId, onde } = await achar(req.params.tipo, req.params.token);
    return { link: await db.turma(turmaId, (q) => entrarPeloLink(q, onde, req.body, u?.id)) };
  });

  // A própria pessoa muda de ideia antes de pagar

  const minhaParte = async (t: string, cotas: number | null) => {
    const [p] = ligado('boloes') ? await db.q('SELECT id, bolao_id, turma_id FROM participacoes WHERE token = $1', [t]) : [];
    if (!p) throw naoEncontrado('Participante');
    await db.turma(p.turma_id, (q) => mudarMinhaParte(q, p.bolao_id, p.id, cotas));
    return { ok: true };
  };
  const params = { type: 'object', properties: { token } };
  app.put<T & { Body: { cotas: number } }>('/api/publico/participacao/:token/cotas', { schema: { params, body: objeto({ cotas: inteiro(1, 1000) }, ['cotas']) } }, (req) => minhaParte(req.params.token, req.body.cotas));
  app.delete<T>('/api/publico/participacao/:token', { schema: { params } }, (req) => minhaParte(req.params.token, null));

  // Quem organiza decide se aceita gente de fora

  const aceitar = { schema: { params: idUuid, body: objeto({ aceita: { type: 'boolean' } }, ['aceita']) }, preParsing };
  type Aceita = Id & { Body: { aceita: boolean } };
  const doJogo = (q: Consulta, id: string, aceita: boolean) => q('UPDATE campanhas SET aceita_de_fora = $2, token = coalesce(token, $3) WHERE id = $1', [id, aceita, novoToken()]);
  async function entrar(req: FastifyRequest, alvo: Parameters<typeof acessar>[2]) {
    const a = await acessar(db, req.usuario.id, alvo);
    if (a.modulo && !ligado(a.modulo)) throw naoEncontrado('Evento');
    return exigirGestao(a);
  }

  if (ligado('boloes')) app.put<Aceita>('/api/boloes/:id/entrada', aceitar, async (req) => {
    const a = await entrar(req, { bolao: req.params.id });
    return db.turma(a.turmaId, async (q) => {
      await q('UPDATE boloes SET aceita_de_fora = $2 WHERE id = $1', [req.params.id, req.body.aceita]);
      return (await carregarBolao(q, req.params.id))!;
    });
  });
  app.put<Aceita>('/api/eventos/:id/entrada', aceitar, async (req) => {
    const a = await entrar(req, { evento: req.params.id });
    return db.turma(a.turmaId, async (q) => {
      const e = await travarEvento(q, a.eventoId!);
      if (e.modulo === 'vaquinha') throw new Aviso('A vaquinha é surpresa e não tem link geral.', 409);
      if (e.campanha_id) await doJogo(q, e.campanha_id, req.body.aceita);
      else await q('UPDATE eventos SET aceita_de_fora = $2 WHERE id = $1', [e.id, req.body.aceita]);
      return visaoGestao(await carregarEvento(q, e.id), { pessoaId: a.pessoaId, usuarioId: req.usuario.id });
    });
  });
  app.put<Aceita>('/api/campanhas/:id/entrada', aceitar, async (req) => {
    const a = await entrar(req, { campanha: req.params.id });
    return db.turma(a.turmaId, async (q) => {
      await doJogo(q, req.params.id, req.body.aceita);
      return carregarCampanha(q, req.params.id, a.pessoaId);
    });
  });
  app.post<Id>('/api/campanhas/:id/novo-link', { schema: { params: idUuid }, preParsing }, async (req) => {
    const a = await entrar(req, { campanha: req.params.id });
    return db.turma(a.turmaId, async (q) => {
      await q('UPDATE campanhas SET token = $2 WHERE id = $1', [req.params.id, novoToken()]);
      return carregarCampanha(q, req.params.id, a.pessoaId);
    });
  });

  // Pedir para entrar na turma

  const pessoal = '/api/publico/pessoal/:tipo/:token/turma';
  const paramsPessoal = { type: 'object', properties: { tipo: { enum: Object.keys(PESSOAIS) }, token } };
  async function dono(p: P['Params']): Promise<{ pessoaId: string; turmaId: string }> {
    const [x] = await db.q(PESSOAIS[p.tipo], [p.token]);
    if (!x || !ligado(x.modulo)) throw naoEncontrado('Participante');
    return { pessoaId: x.pessoa_id, turmaId: x.turma_id };
  }
  const naTurma = async (q: Consulta, turmaId: string, usuarioId: string) => (await q('SELECT 1 FROM pessoas WHERE turma_id = $1 AND usuario_id = $2', [turmaId, usuarioId])).length > 0;

  app.get<P>(pessoal, { schema: { params: paramsPessoal } }, async (req): Promise<OfertaTurma> => {
    const { pessoaId, turmaId } = await dono(req.params);
    const u = await lerSessao(db, req);
    const [p] = await db.q('SELECT p.pelo_link, p.usuario_id, p.pediu_id, t.nome AS turma FROM pessoas p JOIN turmas t ON t.id = p.turma_id WHERE p.id = $1', [pessoaId]);
    const membro = !p!.pelo_link || p!.usuario_id || (u && await naTurma(db.q, turmaId, u.id));
    return { turma: p!.turma, situacao: membro ? 'membro' : p!.pediu_id ? 'pedido' : 'livre', conta: u?.nome ?? null };
  });

  /** Com a conta aberta, o corpo vem vazio. Sem ela, cria uma, que só vale depois da aprovação. */
  app.post<P & { Body: { nome?: string; email?: string; senha?: string } }>(pessoal, {
    config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
    schema: { params: paramsPessoal, body: objeto({ nome: texto(100, 1), email: { ...texto(200), pattern: '^\\s*[^\\s@]+@[^\\s@]+\\.[^\\s@]+\\s*$' }, senha: texto(200, 10) }) },
  }, async (req) => {
    const { pessoaId, turmaId } = await dono(req.params);
    let u: Linha | undefined = await lerSessao(db, req);
    const { nome, email, senha } = req.body;
    if (!u && !(nome && email && senha)) throw new Aviso('Informe nome, e-mail e senha para criar a sua conta.');
    if (!u) await exigirEspaco(db);
    const hash = u ? '' : await gerarHash(senha!);
    await db.tx(async (q) => {
      const [p] = await q('SELECT pelo_link, usuario_id, pediu_id FROM pessoas WHERE id = $1 FOR UPDATE', [pessoaId]);
      if (!p) throw naoEncontrado('Participante');
      if (!p.pelo_link || p.usuario_id) throw new Aviso('Você já faz parte desta turma.', 409);
      if (p.pediu_id) throw new Aviso('O seu pedido já foi enviado. Agora é com quem administra a turma.', 409);
      // Uma conta ou um pedido com o mesmo e-mail nunca é trocado por quem só tem o link do evento.
      if (!u) [u] = await q('INSERT INTO usuarios (nome, email, senha_hash, aprovado) VALUES ($1, $2, $3, false) ON CONFLICT (email) DO NOTHING RETURNING id', [nomeLimpo(nome!), email!.trim().toLowerCase(), hash]);
      if (!u) throw new Aviso('Já existe uma conta com este e-mail. Toque em Já tenho conta e entre com ela.', 409);
      if (await naTurma(q, turmaId, u.id)) throw new Aviso('A sua conta já faz parte desta turma.', 409);
      if ((await q('SELECT 1 FROM pessoas WHERE turma_id = $1 AND pediu_id = $2', [turmaId, u.id])).length) throw new Aviso('A sua conta já pediu para entrar nesta turma.', 409);
      await q('UPDATE pessoas SET pediu_id = $2 WHERE id = $1', [pessoaId, u.id]);
    });
    await db.turma(turmaId, async (q) => {
      const [p] = await q('SELECT nome, pediu_id FROM pessoas WHERE id = $1', [pessoaId]);
      if (p) await avisar(q, (await q(`SELECT id FROM pessoas WHERE papel = 'admin'`)).map((x) => x.id), { chave: `entrar:${pessoaId}:${p.pediu_id}`, titulo: 'Pedido para entrar na turma', texto: `${p.nome} quer entrar na turma e espera a sua resposta.` });
    });
    return { ok: true };
  });

  app.post<Id & { Body: { aceitar: boolean } }>('/api/pessoas/:id/pedido', { schema: { params: idUuid, body: objeto({ aceitar: { type: 'boolean' } }, ['aceitar']) }, preParsing }, async (req) => {
    const a = exigirAdmin(await acessar(db, req.usuario.id, { pessoa: req.params.id }));
    await db.tx(async (q) => {
      if (req.body.aceitar) await exigirVaga(q, modo, a.turmaId, 1);
      const [p] = await q('SELECT pediu_id FROM pessoas WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!p?.pediu_id) throw new Aviso('Este pedido já foi respondido.', 409);
      if (!req.body.aceitar) return q('UPDATE pessoas SET pediu_id = NULL WHERE id = $1', [req.params.id]);
      if (await naTurma(q, a.turmaId, p.pediu_id)) throw new Aviso('Esta conta já está na turma com outro cadastro. Recuse o pedido.', 409);
      // Como no convite, quem administra uma turma já respondeu pela pessoa.
      const [u] = await q('UPDATE usuarios SET aprovado = true WHERE id = $1 RETURNING id, email', [p.pediu_id]);
      return ligarConta(q, req.params.id, u as { id: string; email: string });
    });
    return { ok: true };
  });
}
