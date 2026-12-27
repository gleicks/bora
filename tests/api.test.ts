import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { criarApp } from '../server/app.ts';
import { criarPrimeiroUsuario, gerarHash } from '../server/auth.ts';
import type { ResultadoCaixa } from '../server/caixa.ts';
import { migrar } from '../server/db.ts';
import { bancoEmbutido } from '../scripts/pglite.ts';

const db = bancoEmbutido();
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
let app: FastifyInstance;
let naCaixa: ResultadoCaixa | null = null;
let ana = '';
let bia = '';

async function chamar(method: string, url: string, corpo?: unknown, cookie = ana, tipo?: string) {
  const r = await app.inject({
    method: method as any, url,
    headers: { ...(cookie ? { cookie } : {}), ...(tipo ? { 'content-type': tipo } : {}) },
    ...(corpo === undefined ? {} : { payload: corpo as any }),
  });
  return { status: r.statusCode, corpo: r.headers['content-type']?.toString().includes('json') ? r.json() : r.rawPayload, headers: r.headers };
}
async function ok(method: string, url: string, corpo?: unknown, cookie?: string, tipo?: string): Promise<any> {
  const r = await chamar(method, url, corpo, cookie, tipo);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.corpo;
}
async function recusa(status: number, texto: RegExp, method: string, url: string, corpo?: unknown, cookie?: string, tipo?: string) {
  const r = await chamar(method, url, corpo, cookie, tipo);
  assert.equal(r.status, status, JSON.stringify(r.corpo));
  assert.match(r.corpo.erro, texto);
}
async function entrar(email: string, senha: string) {
  const r = await chamar('POST', '/api/login', { email, senha }, '');
  assert.equal(r.status, 200);
  return String(r.headers['set-cookie']).split(';')[0]!;
}
const daqui = (horas: number) => new Date(Date.now() + horas * 3600_000).toISOString();

async function novoBolao(extra: object = {}) {
  const { id: turma } = await ok('POST', '/api/turmas', { nome: 'Turma', pixTipo: 'celular', pixChave: '43 99999-0000', pixTitular: 'Ana Souza', pixCidade: 'Cambé' });
  // Quem cria a turma também é pessoa dela. Fica inativo aqui para os cenários terem só os três amigos.
  await db.q('UPDATE pessoas SET ativo = false WHERE turma_id = $1', [turma]);
  await ok('POST', `/api/turmas/${turma}/pessoas`, { pessoas: [{ nome: 'Carlos Lima', telefone: '(43) 98888-1111' }, { nome: 'Duda Reis' }, { nome: 'Enzo Paz' }] });
  const { id } = await ok('POST', `/api/turmas/${turma}/boloes`, {
    titulo: 'Virada', loteria: 'megasena', concurso: 3100, sorteioEm: daqui(48), pagarAte: daqui(24), valorCota: 2000, incluirTodos: true, ...extra,
  });
  return { turma, id, b: await ok('GET', `/api/boloes/${id}`) };
}
/** Simula a passagem do tempo até depois do sorteio. */
const sortear = (id: string) => db.q(`UPDATE boloes SET sorteio_em = now() - interval '1 hour', pagar_ate = now() - interval '2 hours' WHERE id = $1`, [id]);

before(async () => {
  await migrar(db);
  await migrar(db);
  await criarPrimeiroUsuario(db, { nome: 'Ana', email: 'ana@exemplo.com', senha: 'senha-da-ana-1' });
  await db.q('INSERT INTO usuarios (nome, email, senha_hash) VALUES ($1, $2, $3)', ['Bia', 'bia@exemplo.com', await gerarHash('senha-da-bia-1')]);
  app = await criarApp({ db, buscar: async () => naCaixa });
  ana = await entrar('ANA@exemplo.com', 'senha-da-ana-1');
  bia = await entrar('bia@exemplo.com', 'senha-da-bia-1');
});
after(async () => { await app.close(); await db.fechar(); });

test('sem login nada do organizador abre', async () => {
  for (const url of ['/api/eu', '/api/inicio']) await recusa(401, /Entre/, 'GET', url, undefined, '');
  await recusa(401, /incorretos/, 'POST', '/api/login', { email: 'ana@exemplo.com', senha: 'errada' }, '');
});

test('um organizador não vê nem altera dados de outro', async () => {
  const { turma, b } = await novoBolao();
  const p = b.participacoes[0];
  await recusa(404, /não encontrad/, 'GET', `/api/turmas/${turma}`, undefined, bia);
  await recusa(404, /não encontrad/, 'GET', `/api/boloes/${b.id}`, undefined, bia);
  await recusa(404, /não encontrad/, 'PUT', `/api/pessoas/${p.pessoaId}`, { nome: 'X' }, bia);
  await recusa(404, /não encontrad/, 'POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'confirmar' }, bia);
  await recusa(404, /não encontrad/, 'POST', `/api/boloes/${b.id}/jogos`, { jogos: [{ dezenas: [1, 2, 3, 4, 5, 6] }] }, bia);
  await recusa(404, /não encontrad/, 'POST', `/api/boloes/${b.id}/resultado`, { origem: 'manual', dezenas: [1, 2, 3, 4, 5, 6] }, bia);
  await ok('POST', `/api/publico/participacao/${p.token}/comprovante`, PNG, '', 'image/png');
  const arquivo = (await ok('GET', `/api/boloes/${b.id}`)).participacoes[0].comprovantes[0].id;
  await recusa(404, /não encontrad/, 'GET', `/api/arquivos/${arquivo}`, undefined, bia);
});

test('resultado de bolão alheio responde 404 antes de qualquer consulta', async () => {
  const { b } = await novoBolao({ concurso: null });
  await recusa(404, /não encontrad/, 'POST', `/api/boloes/${b.id}/resultado`, { origem: 'caixa' }, bia);
});

test('pessoa de outra turma não entra no bolão', async () => {
  const { b } = await novoBolao();
  const outro = await novoBolao();
  await recusa(409, /já estão/, 'POST', `/api/boloes/${b.id}/participacoes`, { pessoaIds: [outro.b.participacoes[0].pessoaId], cotas: 1 });
});

test('link público não expõe contato, Pix, links pessoais nem comprovantes', async () => {
  const { b } = await novoBolao();
  await ok('POST', `/api/publico/participacao/${b.participacoes[0].token}/comprovante`, PNG, '', 'image/png');
  const publico = await ok('GET', `/api/publico/bolao/${b.token}`, undefined, '');
  const texto = JSON.stringify(publico);
  for (const segredo of ['98888', '99999', 'Lima', 'pix', 'telefone', 'comprovantes', b.participacoes[0].token, b.participacoes[0].id]) {
    assert.ok(!texto.includes(segredo), `vazou ${segredo}`);
  }
  // Campo novo no bolão só chega aqui se alguém decidir que ele é público.
  assert.deepEqual(Object.keys(publico).sort(), ['bilhetes', 'concurso', 'entrada', 'historico', 'jogos', 'loteria', 'organizador', 'outrosCustos', 'pagarAte', 'participacoes', 'premio', 'recado', 'resultado', 'sorteioEm', 'status', 'titulo', 'token', 'totais', 'turma', 'valorCota']);
  assert.deepEqual(Object.keys(publico.participacoes[0]).sort(), ['cotas', 'nome', 'pagamento', 'premio', 'premioPagoEm']);
  const arquivo = (await ok('GET', `/api/boloes/${b.id}`)).participacoes[0].comprovantes[0].id;
  await recusa(404, /não encontrad/, 'GET', `/api/publico/bolao/${b.token}/bilhete/${arquivo}`, undefined, '');
  await recusa(404, /não encontrad/, 'GET', `/api/publico/participacao/${b.participacoes[1].token}/comprovante/${arquivo}`, undefined, '');
  assert.equal((await chamar('GET', `/api/publico/participacao/${b.participacoes[0].token}/comprovante/${arquivo}`, undefined, '')).status, 200);
});

test('comprovante: envio, recusa com motivo, novo envio e confirmação', async () => {
  const { b } = await novoBolao();
  const p = b.participacoes[0];
  const envio = `/api/publico/participacao/${p.token}/comprovante`;
  await recusa(400, /foto/, 'POST', envio, Buffer.from('<script>alert(1)</script>'), '', 'image/png');
  await recusa(415, /foto/, 'POST', envio, Buffer.from('<html>'), '', 'text/html');
  assert.equal((await ok('POST', envio, PNG, '', 'image/png')).eu.pagamento, 'em_analise');
  await recusa(400, /motivo/, 'POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'recusar' });
  await ok('POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'recusar', motivo: 'Valor menor que a cota' });
  assert.equal((await ok('GET', `/api/publico/participacao/${p.token}`, undefined, '')).eu.motivoRecusa, 'Valor menor que a cota');
  await ok('POST', envio, PNG, '', 'image/png');
  const depois = await ok('POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'confirmar' });
  assert.equal(depois.totais.arrecadado, 2000);
  await recusa(409, /já foi confirmado/, 'POST', envio, PNG, '', 'image/png');
  assert.equal((await ok('PUT', `/api/participacoes/${p.id}`, { cotas: 5 })).totais.arrecadado, 10000, 'quem organiza corrige sem desfazer o pagamento');
  assert.equal((await ok('DELETE', `/api/participacoes/${p.id}`)).totais.arrecadado, 0, 'excluir quem pagou tira o valor do total');
});

test('ciclo completo: fechar congela, apurar divide só entre quem pagou', async () => {
  const { b } = await novoBolao();
  const [carlos, duda, enzo] = b.participacoes;
  await ok('PUT', `/api/participacoes/${carlos.id}`, { cotas: 2 });
  await recusa(409, /pelo menos um jogo/, 'POST', `/api/boloes/${b.id}/fechar`);
  let x = await ok('POST', `/api/boloes/${b.id}/jogos`, { jogos: [{ dezenas: [6, 5, 4, 3, 2, 1] }, { dezenas: [1, 2, 3, 4, 5, 10, 11] }] });
  assert.deepEqual(x.jogos[0].dezenas, [1, 2, 3, 4, 5, 6]);
  assert.equal(x.totais.custoJogos, 4800);
  await recusa(400, /Jogo 2/, 'POST', `/api/boloes/${b.id}/jogos`, { jogos: [{ dezenas: [1, 2, 3, 4, 5, 6] }, { dezenas: [1] }] });
  assert.equal((await ok('GET', `/api/boloes/${b.id}`)).jogos.length, 2, 'lote com erro não grava nada');
  await recusa(409, /Nenhum pagamento/, 'POST', `/api/boloes/${b.id}/fechar`);
  await ok('POST', `/api/participacoes/${carlos.id}/pagamento`, { acao: 'confirmar' });
  await ok('POST', `/api/participacoes/${duda.id}/pagamento`, { acao: 'confirmar' });
  await ok('POST', `/api/participacoes/${enzo.id}/comprovante`, PNG, undefined, 'image/png');
  await recusa(409, /Enzo Paz/, 'POST', `/api/boloes/${b.id}/fechar`);
  await ok('POST', `/api/participacoes/${enzo.id}/pagamento`, { acao: 'recusar', motivo: 'Ilegível' });
  await recusa(409, /Feche/, 'POST', `/api/boloes/${b.id}/resultado`, { origem: 'manual', dezenas: [1, 2, 3, 4, 5, 6] });
  x = await ok('POST', `/api/boloes/${b.id}/fechar`);
  assert.match(x.historico[0].texto, /3 cotas pagas e 2 jogos.*Enzo P\./);

  for (const [m, u, c] of [
    ['POST', `/api/boloes/${b.id}/jogos`, { jogos: [{ dezenas: [7, 8, 9, 10, 11, 12] }] }],
    ['DELETE', `/api/jogos/${x.jogos[0].id}`, undefined],
    ['PUT', `/api/participacoes/${carlos.id}`, { cotas: 9 }],
    ['POST', `/api/participacoes/${enzo.id}/pagamento`, { acao: 'confirmar' }],
    ['DELETE', `/api/boloes/${b.id}`, undefined],
  ] as const) assert.equal((await chamar(m, u, c)).status, 409, `${m} ${u} deveria estar bloqueado`);
  await recusa(409, /não recebe mais/, 'POST', `/api/publico/participacao/${enzo.token}/comprovante`, PNG, '', 'image/png');
  await recusa(409, /pode ser registrado depois/, 'POST', `/api/boloes/${b.id}/resultado`, { origem: 'manual', dezenas: [1, 2, 3, 4, 5, 6] });

  await sortear(b.id);
  await recusa(409, /não pode ser reaberto/, 'POST', `/api/boloes/${b.id}/reabrir`, { motivo: 'trocar jogos' });
  naCaixa = null;
  await recusa(503, /ainda não está disponível/, 'POST', `/api/boloes/${b.id}/resultado`, { origem: 'caixa' });
  naCaixa = {
    concurso: 3100, dezenas: [1, 2, 3, 4, 5, 6], dezenas2: null, extra: null, proximo: null, faixas: [], data: '2027-01-01', local: '', acumulou: false, fonte: 'caixa',
    rateio: [{ sorteio: 1, acertos: 6, valor: 1_000_000 }, { sorteio: 1, acertos: 5, valor: 10_000 }, { sorteio: 1, acertos: 4, valor: 100 }],
  };
  x = await ok('POST', `/api/boloes/${b.id}/resultado`, { origem: 'caixa' });
  assert.deepEqual(x.jogos.map((j: any) => j.acertos), [6, 5]);
  assert.equal(x.premioEstimado, 1_000_000 + 2 * 10_000 + 5 * 100);
  x = await ok('POST', `/api/boloes/${b.id}/premio`, { premio: 100_000_000_001 });
  assert.deepEqual(x.participacoes.map((p: any) => p.premio), [66_666_666_666, 33_333_333_333, 0]);
  assert.equal(x.totais.premioSobra, 2);
  await ok('POST', `/api/participacoes/${carlos.id}/premio`, { pago: true });
  await recusa(409, /começou a ser pago/, 'POST', `/api/boloes/${b.id}/premio`, { premio: 1 });
  await recusa(409, /Não há prêmio/, 'POST', `/api/participacoes/${enzo.id}/premio`, { pago: true });
});

test('jogo registrado depois do sorteio fica marcado e não sai mais', async () => {
  const { b } = await novoBolao();
  await sortear(b.id);
  const x = await ok('POST', `/api/boloes/${b.id}/jogos`, { jogos: [{ dezenas: [1, 2, 3, 4, 5, 6] }] });
  assert.equal(x.jogos[0].aposSorteio, true);
  assert.match(x.historico[0].texto, /depois do horário do sorteio/);
  await recusa(409, /não podem ser removidos/, 'DELETE', `/api/jogos/${x.jogos[0].id}`);
});

test('valor da cota trava depois do primeiro pagamento', async () => {
  const { b } = await novoBolao();
  const campos = { titulo: b.titulo, loteria: b.loteria, concurso: b.concurso, sorteioEm: b.sorteioEm, pagarAte: b.pagarAte, valorCota: 3000 };
  assert.equal((await ok('PUT', `/api/boloes/${b.id}`, campos)).valorCota, 3000);
  await ok('POST', `/api/participacoes/${b.participacoes[0].id}/pagamento`, { acao: 'confirmar' });
  await recusa(409, /desfaça/, 'PUT', `/api/boloes/${b.id}`, { ...campos, valorCota: 100 });
  await recusa(400, /antes do sorteio/, 'PUT', `/api/boloes/${b.id}`, { ...campos, pagarAte: daqui(100) });
});

test('envio vindo de outro site é barrado', async () => {
  const r = await app.inject({ method: 'POST', url: '/api/turmas', headers: { cookie: ana, origin: 'https://malicioso.example' }, payload: { nome: 'X' } });
  assert.equal(r.statusCode, 403);
});

test('recusas do servidor explicam o que houve', async (t) => {
  await recusa(413, /texto/, 'POST', '/api/turmas', { nome: 'x'.repeat(300 * 1024) });
  await recusa(413, /6 MB/, 'POST', `/api/publico/participacao/${'a'.repeat(24)}/comprovante`, Buffer.alloc(7 * 1024 * 1024), '', 'image/png');
  await recusa(400, /atualize/i, 'POST', '/api/turmas', '{"nome":', ana, 'application/json');
  // O conflito também vai para o registro de erros do servidor.
  t.mock.method(console, 'error', () => {});
  const conflito = await criarApp({ db, buscar: async () => { throw Object.assign(new Error('duplicate key value'), { code: '23505' }); } });
  const r = await conflito.inject({ url: '/api/loterias', headers: { cookie: ana } });
  assert.deepEqual([r.statusCode, /outra tela/.test(r.json().erro)], [409, true]);
  await conflito.close();
});

test('trocar a senha derruba as outras sessões', async () => {
  const outra = await entrar('bia@exemplo.com', 'senha-da-bia-1');
  await recusa(400, /não confere/, 'POST', '/api/senha', { atual: 'errada', nova: 'nova-senha-123' }, bia);
  await ok('POST', '/api/senha', { atual: 'senha-da-bia-1', nova: 'nova-senha-123' }, bia);
  assert.equal((await chamar('GET', '/api/eu', undefined, outra)).status, 401);
});

test('muitas tentativas de senha são bloqueadas', async () => {
  let ultimo = 0;
  for (let i = 0; i < 12; i++) ultimo = (await chamar('POST', '/api/login', { email: 'ana@exemplo.com', senha: 'x' }, '')).status;
  assert.equal(ultimo, 429);
});

// Revisão de dezembro de 2026

const camposDe = (b: any) => ({ titulo: b.titulo, loteria: b.loteria, concurso: b.concurso, sorteioEm: b.sorteioEm, pagarAte: b.pagarAte, valorCota: b.valorCota, recado: b.recado });

test('depois do sorteio, data, loteria e concurso não mudam mais', async () => {
  const { b } = await novoBolao();
  await sortear(b.id);
  const agora = await ok('GET', `/api/boloes/${b.id}`);
  await recusa(409, /sorteio já aconteceu/, 'PUT', `/api/boloes/${b.id}`, { ...camposDe(agora), sorteioEm: daqui(48) });
  await recusa(409, /sorteio já aconteceu/, 'PUT', `/api/boloes/${b.id}`, { ...camposDe(agora), concurso: 3101 });
  await recusa(409, /sorteio já aconteceu/, 'PUT', `/api/boloes/${b.id}`, { ...camposDe(agora), loteria: 'quina' });
  assert.equal((await ok('PUT', `/api/boloes/${b.id}`, { ...camposDe(agora), titulo: 'Outro nome' })).titulo, 'Outro nome');
});

test('depois do sorteio ninguém entra nem muda de cotas, e pagamentos ficam marcados', async () => {
  const { turma, b } = await novoBolao();
  const [carlos, duda] = b.participacoes;
  await ok('POST', `/api/turmas/${turma}/pessoas`, { pessoas: [{ nome: 'Novato Tardio' }] });
  const novato = (await ok('GET', `/api/turmas/${turma}`)).pessoas.find((p: any) => p.nome === 'Novato Tardio');
  await sortear(b.id);
  await recusa(409, /sorteio já aconteceu/, 'POST', `/api/boloes/${b.id}/participacoes`, { pessoaIds: [novato.id], cotas: 1 });
  await recusa(409, /sorteio já aconteceu/, 'PUT', `/api/participacoes/${carlos.id}`, { cotas: 9 });
  const x = await ok('POST', `/api/participacoes/${carlos.id}/pagamento`, { acao: 'confirmar' });
  assert.match(x.historico[0].texto, /depois do horário do sorteio/);
  await ok('POST', `/api/publico/participacao/${duda.token}/comprovante`, PNG, '', 'image/png');
  assert.match((await ok('GET', `/api/boloes/${b.id}`)).historico[0].texto, /depois do horário do sorteio/);
});

test('bolão que já teve pagamento não some, mesmo com o pagamento desfeito', async () => {
  const { b } = await novoBolao();
  const p = b.participacoes[0];
  await ok('POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'confirmar' });
  await ok('POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'desfazer' });
  await recusa(409, /Cancele/, 'DELETE', `/api/boloes/${b.id}`);
  const limpo = await novoBolao();
  await ok('DELETE', `/api/boloes/${limpo.b.id}`);
});

test('mudança no recado entra no histórico', async () => {
  const { b } = await novoBolao();
  const x = await ok('PUT', `/api/boloes/${b.id}`, { ...camposDe(b), recado: 'Prêmio pequeno fica no caixa.' });
  assert.match(x.historico[0].texto, /recado/);
});

test('link público esconde o sobrenome do organizador', async () => {
  await db.q(`UPDATE usuarios SET nome = 'Ana Sobrenomesecreto' WHERE email = 'ana@exemplo.com'`);
  const { b } = await novoBolao();
  const texto = JSON.stringify(await ok('GET', `/api/publico/bolao/${b.token}`, undefined, ''));
  assert.ok(!texto.includes('Sobrenomesecreto'));
});

test('resultados exigem login e aceitam só loterias e concursos válidos', async () => {
  await recusa(401, /Entre/, 'GET', '/api/loterias', undefined, '');
  naCaixa = null;
  assert.equal((await ok('GET', '/api/loterias')).length, 9);
  await recusa(503, /não responderam/, 'GET', '/api/loterias/megasena/resultado');
  await recusa(404, /3100/, 'GET', '/api/loterias/megasena/resultado/3100');
  for (const url of ['/api/loterias/outra/resultado', '/api/loterias/megasena/resultado/0', '/api/loterias/megasena/resultado/1abc']) assert.equal((await chamar('GET', url)).status, 400);
});
