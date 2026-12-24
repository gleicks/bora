import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import test, { after, before } from 'node:test';
import { apurarSozinho } from '../server/apurar.ts';
import type { ResultadoCaixa } from '../server/caixa.ts';
import { lembrar, quando } from '../server/lembretes.ts';
import { enviarAvisos, servicoDePush } from '../server/push.ts';
import { cenario, convidado, daqui, PNG, type Cenario } from './apoio.ts';

let s: Cenario;
before(async () => { s = await cenario(); });
after(() => s.fechar());

async function bolao(turma: string, corpo: object = {}) {
  const { id } = await s.ok(s.dono, 'POST', `/api/turmas/${turma}/boloes`, { titulo: 'Virada', loteria: 'megasena', concurso: 3100, sorteioEm: daqui(48), pagarAte: daqui(30), valorCota: 2000, incluirTodos: true, ...corpo });
  return s.ok(s.dono, 'GET', `/api/boloes/${id}`);
}
const parte = (b: any, nome: string) => b.participacoes.find((p: any) => p.nome.startsWith(nome));

test('pagamento aprovado à mão: funciona sem comprovante, fica no histórico e a pessoa é avisada', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  let b = await bolao(t.id);
  assert.match((await s.avisos(ana.cookie))[0]!.texto, /Você está no bolão com 1 cota: R\$ 20,00/);
  assert.equal(parte(b, 'Ana').pagamento, 'pendente');
  b = await s.ok(s.dono, 'POST', `/api/participacoes/${parte(b, 'Ana').id}/pagamento`, { acao: 'confirmar' });
  assert.equal(parte(b, 'Ana').pagamento, 'pago');
  assert.match(b.historico[0].texto, /^Confirmou o pagamento de Ana P\., R\$ 20,00, sem comprovante no BORA\.$/);
  const aviso = (await s.avisos(ana.cookie))[0]!;
  assert.deepEqual([aviso.texto, aviso.para, aviso.lido], ['O seu pagamento de R$ 20,00 foi confirmado.', `/p/${parte(b, 'Ana').token}`, false]);

  // Com comprovante, o caminho é o mesmo, e quem organiza sabe na hora.
  await s.ok('', 'POST', `/api/publico/participacao/${parte(b, 'Beto').token}/comprovante`, PNG);
  const doDono = (await s.avisos(s.dono))[0]!;
  assert.deepEqual([doDono.para, /Beto R\. enviou/.test(doDono.texto)], [`/boloes/${b.id}`, true], doDono.texto);
  b = await s.ok(s.dono, 'POST', `/api/participacoes/${parte(b, 'Beto').id}/pagamento`, { acao: 'confirmar' });
  assert.match(b.historico[0].texto, /^Confirmou o pagamento de Beto R\., R\$ 20,00\.$/);
});

test('acerto do evento aprovado à mão por quem organiza, sem comprovante', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const beto = await s.comConta(t.id, t.p.Beto!, 'Beto');
  for (const modulo of ['churrasco', 'almoco', 'festa']) {
    const { id, c } = await s.evento(t.id, { modulo, ...(modulo === 'festa' ? { homenageadoId: t.p.Dono } : {}) });
    for (const x of [c.Ana, c.Beto]) await s.vou(x.token);
    await s.ok(s.dono, 'POST', `/api/eventos/${id}/despesas`, { convidadoId: c.Ana.id, descricao: 'Compras', valor: 10000 });
    let e = await s.ok(s.dono, 'POST', `/api/eventos/${id}/contas`, { fechar: true });
    const p = e.pagamentos.find((x: any) => x.de === 'Beto Reis');
    e = await s.ok(s.dono, 'POST', `/api/pagamentos/${p.id}`, { acao: 'confirmar' });
    assert.equal(e.pagamentos.find((x: any) => x.id === p.id).situacao, 'pago', modulo);
    assert.match(e.historico[0].texto, /sem comprovante no BORA/);
    assert.match((await s.avisos(beto.cookie))[0]!.texto, /foi confirmado/);
  }
});

test('avisos: lidos até o que apareceu na tela, sumem para quem sai da turma, e o aniversariante não recebe os da vaquinha', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const beto = await s.comConta(t.id, t.p.Beto!, 'Beto');
  await s.ok(s.dono, 'POST', `/api/turmas/${t.id}/eventos`, { modulo: 'vaquinha', titulo: 'Surpresa', em: daqui(90), homenageadoId: t.p.Beto, incluirTodos: true, pixTipo: 'email', pixChave: 'a@b.co', pixTitular: 'A' });
  const { id, c } = await s.evento(t.id, { modulo: 'churrasco', titulo: 'Churras' });
  assert.deepEqual((await s.avisos(beto.cookie)).map((a) => a.titulo), ['Churras']);
  const [novo, velho] = await s.avisos(ana.cookie);
  assert.deepEqual([novo!.titulo, velho!.titulo, novo!.para], ['Churras', 'Surpresa', `/v/${c.Ana.token}`]);
  assert.equal((await s.ok(ana.cookie, 'GET', '/api/eu')).avisos, 2);
  assert.deepEqual(await s.ok(ana.cookie, 'POST', '/api/avisos/lidos', { ate: velho!.id }), { avisos: 1 });
  assert.deepEqual((await s.ok(ana.cookie, 'GET', '/api/avisos/novos')).avisos.map((a: any) => a.titulo), ['Churras']);
  assert.deepEqual((await s.ok(ana.cookie, 'GET', `/api/avisos/novos?depois=${novo!.id}`)).avisos, []);
  assert.deepEqual((await s.ok(ana.cookie, 'GET', '/api/avisos/novos?depois=999999')).avisos.map((a: any) => a.titulo), ['Churras'], 'com o banco de volta a uma cópia antiga, o aparelho não fica mudo');
  assert.equal((await s.ok(ana.cookie, 'GET', '/api/avisos/novos')).proximo.titulo, 'Churras');

  // Mudança de data e cancelamento chegam a quem ainda vai, e não a quem mudou.
  await s.ok('', 'POST', `${convidado(c.Beto.token)}/presenca`, { resposta: 'nao' });
  await s.ok(s.dono, 'PUT', `/api/eventos/${id}`, { titulo: 'Churras', em: daqui(120), local: 'Chácara' });
  assert.match((await s.avisos(ana.cookie))[0]!.texto, /^Mudou de .+ para .+\. Agora é em: Chácara\.$/);
  assert.equal((await s.avisos(beto.cookie)).length, 1);
  assert.ok(!(await s.avisos(s.dono)).some((a) => /Mudou/.test(a.texto)));
  await s.ok(s.dono, 'POST', `/api/pessoas/${t.p.Ana}/desvincular`);
  assert.deepEqual(await s.avisos(ana.cookie), []);
});

test('lembretes: prazo, véspera e resposta que falta, uma vez só', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const b = await bolao(t.id, { titulo: 'Lembrete', sorteioEm: daqui(40), pagarAte: daqui(20) });
  const { c } = await s.evento(t.id, { modulo: 'almoco', titulo: 'Almoço', em: daqui(20), local: 'Casa da Ana' });
  const { c: sem } = await s.evento(t.id, { modulo: 'almoco', titulo: 'Sem resposta', em: daqui(40) });
  await s.vou(c.Ana.token);
  assert.ok(sem.Ana);
  const textos = async () => (await s.avisos(ana.cookie)).map((a) => `${a.titulo}: ${a.texto}`);
  await lembrar(s.db);
  const depois = await textos();
  assert.ok(depois.some((x) => /^Lembrete: O prazo para pagar R\$ 20,00 termina (hoje|amanhã) às \d\d:\d\d\.$/.test(x)), depois.join('\n'));
  assert.ok(depois.some((x) => /^Almoço: É (hoje|amanhã) às \d\d:\d\d, em Casa da Ana\.$/.test(x)), depois.join('\n'));
  assert.ok(depois.some((x) => /^Sem resposta: Falta a sua resposta/.test(x)), depois.join('\n'));
  await lembrar(s.db);
  assert.equal((await textos()).length, depois.length, 'passar de novo não repete');
  await s.ok(s.dono, 'POST', `/api/participacoes/${parte(b, 'Ana').id}/pagamento`, { acao: 'confirmar' });
  await s.db.q(`DELETE FROM avisos WHERE chave LIKE 'prazo:%'`);
  await lembrar(s.db);
  assert.ok(!(await textos()).some((x) => /O prazo para pagar/.test(x)), 'quem pagou não é cobrado');
});

test('datas dos lembretes usam o dia de Brasília', () => {
  const agora = new Date('2026-12-28T02:00:00Z'); // 27/12, 23h
  assert.equal(quando('2026-12-28T02:30:00Z', agora), 'hoje às 23:30');
  assert.equal(quando('2026-12-28T22:00:00Z', agora), 'amanhã às 19:00');
  assert.equal(quando('2026-12-30T22:00:00Z', agora), '30/12 às 19:00');
});

test('resultado sozinho: espera o sorteio e os valores, confere a data do concurso e avisa quem pagou', async () => {
  const t = await s.turmaCom('Ana Prado', 'Beto Reis');
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const beto = await s.comConta(t.id, t.p.Beto!, 'Beto');
  let b = await bolao(t.id, { titulo: 'Sozinho', concurso: 3200 });
  await s.ok(s.dono, 'POST', `/api/boloes/${b.id}/jogos`, { jogos: [{ dezenas: [1, 2, 3, 4, 50, 60] }] });
  for (const nome of ['Ana', 'Dono']) await s.ok(s.dono, 'POST', `/api/participacoes/${parte(b, nome).id}/pagamento`, { acao: 'confirmar' });
  b = await s.ok(s.dono, 'POST', `/api/boloes/${b.id}/fechar`);
  const saiu = new Date(Date.now() - 3600_000);
  await s.db.q(`UPDATE boloes SET sorteio_em = $2, pagar_ate = $2::timestamptz - interval '1 hour' WHERE id = $1`, [b.id, saiu]);
  const dia = saiu.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const daCaixa = (extra: object) => ({ concurso: 3200, data: dia, dezenas: [1, 2, 3, 4, 5, 6], dezenas2: null, extra: null, rateio: [{ faixa: 1, acertos: 4, ganhadores: 10, valor: 100_000 }], acumulou: false, proximo: null, fonte: 'caixa', ...extra }) as unknown as ResultadoCaixa;
  const pedidos: unknown[] = [];
  const com = (extra: object) => apurarSozinho(s.db, async (_l, n) => { pedidos.push(n); return daCaixa(extra); });
  const situacao = async () => (await s.ok(s.dono, 'GET', `/api/boloes/${b.id}`)).status;
  await com({ data: '2020-01-01' });
  assert.equal(await situacao(), 'fechado', 'concurso de outro dia não vale');
  await com({ rateio: [{ faixa: 1, acertos: 4, ganhadores: 0, valor: 0 }] });
  assert.equal(await situacao(), 'fechado', 'sem os valores, ainda espera');
  await com({});
  assert.deepEqual([await situacao(), [...new Set(pedidos)]], ['apurado', [3200]]);
  b = await s.ok(s.dono, 'GET', `/api/boloes/${b.id}`);
  assert.match(b.historico[0].texto, /^Registrou o resultado: .+consultado na Caixa/);
  assert.equal(b.historico[0].autor, 'BORA');
  assert.match((await s.avisos(ana.cookie))[0]!.texto, /^Saiu o resultado/);
  assert.ok(!(await s.avisos(beto.cookie)).some((a) => /Saiu o resultado/.test(a.texto)));
  const antes = (await s.avisos(ana.cookie)).length;
  await com({});
  assert.equal((await s.avisos(ana.cookie)).length, antes, 'depois de apurado, não mexe mais');
});

test('avisos na tela: só para serviços conhecidos, envio vazio e assinado, e o aparelho morto sai da lista', async () => {
  const t = await s.turmaCom('Ana Prado');
  const ana = await s.comConta(t.id, t.p.Ana!, 'Ana');
  const { chavePush } = await s.ok(ana.cookie, 'GET', '/api/avisos');
  assert.equal(Buffer.from(chavePush, 'base64url').length, 65);
  for (const endereco of ['http://fcm.googleapis.com/a', 'https://192.168.0.1/a', 'https://fcm.googleapis.com.mal.com/a', 'https://fcm.googleapis.com:8080/a', 'https://a@fcm.googleapis.com/a', 'nada']) {
    await s.recusa(400, /não conhece/, ana.cookie, 'POST', '/api/aparelhos', { endereco, ligar: true });
  }
  const endereco = 'https://fcm.googleapis.com/fcm/send/abc';
  await s.ok(ana.cookie, 'POST', '/api/aparelhos', { endereco: 'https://updates.push.services.mozilla.com/antigo', ligar: true });
  await s.ok(ana.cookie, 'POST', '/api/aparelhos', { endereco, ligar: true });
  assert.deepEqual((await s.db.q('SELECT endereco FROM aparelhos')).map((a) => a.endereco), [endereco], 'cada sessão tem um endereço só');

  const push = await servicoDePush(s.db);
  assert.equal(push.chave, chavePush, 'a chave é a mesma depois de reiniciar');
  await enviarAvisos(s.db, push, async () => new Response());
  await s.evento(t.id, { modulo: 'churrasco', titulo: 'Festa junina' });
  const idas: [string, RequestInit][] = [];
  const responde = (status: number) => (async (u: string, o: RequestInit) => { idas.push([u, o]); return new Response(null, { status }); }) as unknown as typeof fetch;
  await enviarAvisos(s.db, push, responde(201));
  assert.equal(idas.length, 1);
  const [para, pedido] = idas[0]!;
  assert.deepEqual([para, pedido.body, (pedido.headers as any).ttl], [endereco, undefined, '86400'], 'nenhum conteúdo passa pelo serviço do navegador');
  const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec((pedido.headers as any).authorization)!;
  const [cabeca, corpo, assinatura] = jwt!.split('.');
  const xy = Buffer.from(k!, 'base64url');
  const publica = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: xy.subarray(1, 33).toString('base64url'), y: xy.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(`${cabeca}.${corpo}`), { key: publica, dsaEncoding: 'ieee-p1363' }, Buffer.from(assinatura!, 'base64url')));
  const dados = JSON.parse(Buffer.from(corpo!, 'base64url').toString());
  assert.deepEqual([dados.aud, dados.exp > Date.now() / 1000], ['https://fcm.googleapis.com', true]);

  await enviarAvisos(s.db, push, responde(201));
  assert.equal(idas.length, 1, 'aviso já levado não acorda de novo');
  await s.evento(t.id, { modulo: 'churrasco', titulo: 'Outra' });
  await enviarAvisos(s.db, push, responde(410));
  assert.deepEqual(await s.db.q('SELECT 1 FROM aparelhos'), []);
  await s.ok(ana.cookie, 'POST', '/api/aparelhos', { endereco, ligar: true });
  await s.ok(ana.cookie, 'POST', '/api/logout');
  assert.deepEqual(await s.db.q('SELECT 1 FROM aparelhos'), [], 'sair da conta desliga os avisos deste navegador');
});
