import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Modo } from './acesso.ts';
import { abrirSessao, confere, exigirDono, exigirLogin, novoToken, resumo, verConta } from './auth.ts';
import { chaveDe, cifrar, decifrar } from './cofre.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { Aviso } from './erros.ts';
import { idUuid } from './rotas-turmas.ts';
import type { Modulo } from '../shared/modulos.ts';

/** Verificação em duas etapas com aplicativo autenticador, no padrão TOTP (RFC 6238): 6 números, 30 segundos, SHA-1. */
const PASSO = 30;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const ERROS = 5;
const ESPERA = 15;
const QUANTOS = 10;

export function base32(b: Buffer): string {
  let bits = '';
  for (const x of b) bits += x.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? []).map((p) => BASE32[parseInt(p.padEnd(5, '0'), 2)]).join('');
}
export function gerarCodigo(segredo: Buffer, passo: number): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const h = createHmac('sha1', segredo).update(contador).digest();
  return String((h.readUInt32BE(h[19]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
/** Aceita um intervalo antes e um depois, para relógios um pouco fora. Devolve o intervalo usado, que não pode se repetir. */
export function conferirCodigo(segredo: Buffer, codigo: string, ultimo: number, agora = Date.now()): number | null {
  if (!/^\d{6}$/.test(codigo)) return null;
  const atual = Math.floor(agora / 1000 / PASSO);
  let achado: number | null = null;
  for (const passo of [atual - 1, atual, atual + 1]) {
    if (passo > ultimo && timingSafeEqual(Buffer.from(gerarCodigo(segredo, passo)), Buffer.from(codigo))) achado = passo;
  }
  return achado;
}

const limpar = (codigo: string) => codigo.replace(/[\s-]/g, '').toUpperCase();
const novosCodigos = () => Array.from({ length: QUANTOS }, () => base32(randomBytes(10)).slice(0, 10).replace(/^(.{5})/, '$1-'));
const conferencia = (usuarioId: string, codigo: string) => resumo(`${usuarioId}:${limpar(codigo)}`);

async function trocarCodigos(q: Consulta, usuarioId: string): Promise<string[]> {
  const codigos = novosCodigos();
  await q('DELETE FROM codigos_reserva WHERE usuario_id = $1', [usuarioId]);
  for (const c of codigos) await q('INSERT INTO codigos_reserva VALUES ($1, $2)', [usuarioId, conferencia(usuarioId, c)]);
  return codigos;
}

/**
 * Confere o código do aplicativo ou um de reserva. Os erros contam na conta, e não no endereço:
 * trocar de rede não dá mais tentativas. Devolve o aviso em vez de lançar, para a contagem ficar gravada.
 */
async function validarCodigo(q: Consulta, chave: Buffer, u: Linha, codigo: string): Promise<Aviso | null> {
  if (u.totp_ate && +new Date(u.totp_ate) > Date.now()) return new Aviso(`Foram muitos códigos errados. Espere ${ESPERA} minutos e tente de novo.`, 429);
  const limpo = limpar(codigo);
  const passo = conferirCodigo(Buffer.from(decifrar(chave, u.id, u.totp_segredo), 'base64'), limpo, u.totp_passo);
  const reserva = passo === null && limpo.length === 10 && (await q('DELETE FROM codigos_reserva WHERE usuario_id = $1 AND codigo_hash = $2 RETURNING 1', [u.id, conferencia(u.id, limpo)])).length > 0;
  if (passo === null && !reserva) {
    const travou = u.totp_erros + 1 >= ERROS;
    await q(`UPDATE usuarios SET totp_erros = $2, totp_ate = CASE WHEN $3::boolean THEN now() + interval '${ESPERA} minutes' END WHERE id = $1`, [u.id, travou ? 0 : u.totp_erros + 1, travou]);
    return new Aviso('Código incorreto ou já usado. Confira o aplicativo e a hora do celular.');
  }
  await q('UPDATE usuarios SET totp_erros = 0, totp_ate = NULL, totp_passo = GREATEST(totp_passo, $2) WHERE id = $1', [u.id, passo ?? 0]);
  return null;
}

/** Desliga e apaga tudo o que era da verificação. */
export async function desligar(q: Consulta, usuarioId: string) {
  await q('UPDATE usuarios SET totp_segredo = NULL, totp_ativo_em = NULL, totp_erros = 0, totp_ate = NULL WHERE id = $1', [usuarioId]);
  await q('DELETE FROM codigos_reserva WHERE usuario_id = $1', [usuarioId]);
}

const cookiePendente = (seguro: boolean) => (seguro ? '__Host-codigo' : 'codigo');
/** Termina a entrada de quem já provou quem é. Com as duas etapas ligadas, falta o código, e a sessão ainda não abre. */
export async function concluirEntrada(db: Banco, reply: FastifyReply, seguro: boolean, u: Linha): Promise<'dentro' | 'codigo'> {
  if (!u.totp_ativo_em) {
    await abrirSessao(db, reply, seguro, u.id);
    return 'dentro';
  }
  const token = novoToken();
  await db.q('DELETE FROM entradas_pendentes WHERE expira_em < now()');
  await db.q(`INSERT INTO entradas_pendentes VALUES ($1, $2, now() + interval '10 minutes')`, [resumo(token), u.id]);
  reply.setCookie(cookiePendente(seguro), token, { path: '/', httpOnly: true, sameSite: 'lax', secure: seguro, maxAge: 600 });
  return 'codigo';
}

export async function rotasDuasEtapas(app: FastifyInstance, { db, modo, modulos, seguro }: { db: Banco; modo: Modo; modulos: Modulo[]; seguro: boolean }) {
  const chave = await chaveDe(db, 'totp');
  const preParsing = exigirLogin(db);
  const COOKIE = cookiePendente(seguro);
  const config = { rateLimit: { max: 20, timeWindow: '10 minutes' } };
  const corpoCodigo = { body: { type: 'object', required: ['codigo'], additionalProperties: false, properties: { codigo: { type: 'string', minLength: 6, maxLength: 20 } } } };
  type ComCodigo = { Body: { codigo: string } };

  /** Trava a conta, confere o código e só então faz a mudança. */
  async function comCodigo<T>(usuarioId: string, codigo: string, fn: (q: Consulta, u: Linha) => Promise<T>): Promise<T> {
    const r = await db.tx(async (q) => {
      const [u] = await q('SELECT * FROM usuarios WHERE id = $1 FOR UPDATE', [usuarioId]);
      if (!u?.totp_ativo_em) throw new Aviso('A verificação em duas etapas não está ligada nesta conta.', 409);
      const aviso = await validarCodigo(q, chave, u, codigo);
      return aviso ? { aviso } : { valor: await fn(q, u) };
    });
    if ('aviso' in r) throw r.aviso;
    return r.valor;
  }

  /** Segunda etapa da entrada. */
  app.post<ComCodigo>('/api/login/codigo', { config, schema: corpoCodigo }, async (req, reply) => {
    const token = req.cookies[COOKIE];
    const [p] = token ? await db.q('SELECT usuario_id FROM entradas_pendentes WHERE token_hash = $1 AND expira_em > now()', [resumo(token)]) : [];
    if (!p) throw new Aviso('O tempo para digitar o código acabou. Entre de novo.', 410);
    const u = await comCodigo(p.usuario_id, req.body.codigo, async (q, u) => {
      // Duas telas com o mesmo código: só a primeira encontra a entrada.
      if (!(await q('DELETE FROM entradas_pendentes WHERE token_hash = $1 RETURNING 1', [resumo(token!)])).length) throw new Aviso('O tempo para digitar o código acabou. Entre de novo.', 410);
      return u;
    });
    reply.clearCookie(COOKIE, { path: '/', secure: seguro });
    await abrirSessao(db, reply, seguro, u.id);
    const [n] = modo === 'privado' && u.dono_servidor ? await db.q('SELECT count(*) AS n FROM usuarios WHERE NOT aprovado') : [];
    return { ...verConta(u, modo, modulos), pendentes: (n?.n ?? 0) as number };
  });

  /** Cria o segredo. Nada muda na entrada até a pessoa provar, com um código, que o aplicativo ficou certo. */
  app.post<{ Body: { senha?: string } }>('/api/duas-etapas/iniciar', {
    preParsing, config, schema: { body: { type: 'object', additionalProperties: false, properties: { senha: { type: 'string', maxLength: 200 } } } },
  }, async (req) => {
    const [u] = await db.q('SELECT id, email, senha_hash, totp_ativo_em FROM usuarios WHERE id = $1', [req.usuario.id]);
    if (u!.totp_ativo_em) throw new Aviso('A verificação em duas etapas já está ligada.', 409);
    if (u!.senha_hash && !(await confere(req.body.senha ?? '', u!.senha_hash))) throw new Aviso('A senha não confere.');
    const segredo = randomBytes(20);
    const r = await db.q('UPDATE usuarios SET totp_segredo = $2, totp_passo = 0 WHERE id = $1 AND totp_ativo_em IS NULL RETURNING 1', [u!.id, cifrar(chave, u!.id, segredo.toString('base64'))]);
    if (!r.length) throw new Aviso('A verificação em duas etapas já está ligada.', 409);
    const texto = base32(segredo);
    return { segredo: texto, endereco: `otpauth://totp/BORA:${encodeURIComponent(u!.email)}?secret=${texto}&issuer=BORA&algorithm=SHA1&digits=6&period=${PASSO}` };
  });

  app.post<ComCodigo>('/api/duas-etapas/ativar', { preParsing, config, schema: corpoCodigo }, (req) => db.tx(async (q) => {
    const [u] = await q('SELECT * FROM usuarios WHERE id = $1 FOR UPDATE', [req.usuario.id]);
    if (u!.totp_ativo_em) throw new Aviso('A verificação em duas etapas já está ligada.', 409);
    if (!u!.totp_segredo) throw new Aviso('Comece de novo: o código para ler no aplicativo não foi criado.', 409);
    const passo = conferirCodigo(Buffer.from(decifrar(chave, u!.id, u!.totp_segredo), 'base64'), limpar(req.body.codigo), 0);
    if (passo === null) throw new Aviso('Código incorreto. Confira o aplicativo e a hora do celular.');
    const [novo] = await q('UPDATE usuarios SET totp_ativo_em = now(), totp_passo = $2, totp_erros = 0, totp_ate = NULL WHERE id = $1 RETURNING *', [u!.id, passo]);
    // Quem já estava dentro, em outro aparelho, passa a precisar do código também.
    await q('DELETE FROM sessoes WHERE usuario_id = $1 AND token_hash <> $2', [u!.id, resumo(req.cookies[app.cookieSessao]!)]);
    return { codigos: await trocarCodigos(q, u!.id), duasEtapas: verConta(novo!, modo, modulos).duasEtapas };
  }));

  app.post<ComCodigo>('/api/duas-etapas/codigos', { preParsing, config, schema: corpoCodigo },
    (req) => comCodigo(req.usuario.id, req.body.codigo, async (q, u) => ({ codigos: await trocarCodigos(q, u.id) })));
  app.post<ComCodigo>('/api/duas-etapas/desligar', { preParsing, config, schema: corpoCodigo },
    (req) => comCodigo(req.usuario.id, req.body.codigo, async (q, u) => { await desligar(q, u.id); return { ok: true }; }));

  /** Para quem perdeu o celular e os códigos. A própria conta do dono só sai com um código, ou pelo terminal do servidor. */
  app.delete<{ Params: { id: string } }>('/api/contas/:id/duas-etapas', { preParsing, schema: { params: idUuid } }, async (req) => {
    exigirDono(req.usuario, modo);
    if (req.params.id === req.usuario.id) throw new Aviso('Na sua própria conta, desligue com um código em Verificação em duas etapas.', 409);
    if (!(await db.q('SELECT 1 FROM usuarios WHERE id = $1 AND totp_ativo_em IS NOT NULL', [req.params.id])).length) throw new Aviso('Esta conta não usa a verificação em duas etapas.', 404);
    await db.tx((q) => desligar(q, req.params.id));
    return { ok: true };
  });
}
