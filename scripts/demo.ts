import { criarApp } from '../server/app.ts';
import { criarPrimeiroUsuario } from '../server/auth.ts';
import { migrar } from '../server/db.ts';
import { bancoEmbutido } from './pglite.ts';

/** Demonstração com dados fictícios em memória. Tudo some ao encerrar. */
const db = bancoEmbutido();
await migrar(db);
const conta = { nome: 'Organizador', email: 'demo@cotacerta.local', senha: 'demonstracao' };
await criarPrimeiroUsuario(db, conta);
const app = await criarApp({ db });

const login = await app.inject({ method: 'POST', url: '/api/login', payload: { email: conta.email, senha: conta.senha } });
const cookie = String(login.headers['set-cookie']).split(';')[0]!;
async function api(method: 'GET' | 'POST' | 'PUT', url: string, payload?: any, tipo?: string): Promise<any> {
  const r = await app.inject({ method, url, headers: { cookie, ...(tipo ? { 'content-type': tipo } : {}) }, payload });
  if (r.statusCode !== 200) throw new Error(`${method} ${url}: ${r.body}`);
  return r.json();
}
const emHoras = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const IMAGEM = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const { id: grupo } = await api('POST', '/api/grupos', {
  nome: 'Turma do Fim de Ano', descricao: 'Nossos bolões das datas comemorativas.',
  pixTipo: 'aleatoria', pixChave: '123e4567-e12b-12d1-a456-426655440000', pixTitular: 'Conta de Exemplo', pixCidade: 'Cambé',
});
await api('POST', `/api/grupos/${grupo}/pessoas`, {
  pessoas: ['Ana Prado', 'Bruno Teles', 'Carla Nunes', 'Diego Rocha', 'Elisa Moura', 'Fábio Lins', 'Gabi Torres', 'Heitor Dias'].map((nome, i) => ({ nome, telefone: i < 6 ? `43 90000-000${i}` : '' })),
});

const antesDaVirada = Date.now() < Date.parse('2026-12-30T00:00:00-03:00');
const datas = antesDaVirada ? { sorteioEm: '2027-01-01T11:00:00-03:00', pagarAte: '2026-12-30T20:00:00-03:00' } : { sorteioEm: emHoras(212), pagarAte: emHoras(172) };
const virada = await api('POST', `/api/grupos/${grupo}/boloes`, {
  titulo: 'Mega da Virada', loteria: 'megasena', concurso: 3100, ...datas, valorCota: 5000, incluirTodos: true,
  recado: 'Saldo e prêmios abaixo de R$ 50 ficam no caixa do próximo bolão.',
});
let b = await api('GET', `/api/boloes/${virada.id}`);
await api('PUT', `/api/participacoes/${b.participacoes[0].id}`, { cotas: 2 });
for (const p of b.participacoes.slice(0, 4)) await api('POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'confirmar' });
await api('POST', `/api/publico/participacao/${b.participacoes[4].token}/comprovante`, IMAGEM, 'image/png');
await api('POST', `/api/boloes/${virada.id}/jogos`, { jogos: [
  { dezenas: [4, 11, 23, 35, 42, 56, 58] }, { dezenas: [5, 10, 23, 33, 41, 53] }, { dezenas: [7, 14, 23, 35, 44, 60] }, { dezenas: [4, 10, 17, 27, 37, 53] }, { dezenas: [1, 11, 23, 30, 42, 59] },
] });

const loto = await api('POST', `/api/grupos/${grupo}/boloes`, {
  titulo: 'Lotofácil da Independência', loteria: 'lotofacil', sorteioEm: emHoras(24), pagarAte: emHoras(12), valorCota: 2000, incluirTodos: true,
});
b = await api('GET', `/api/boloes/${loto.id}`);
for (const p of b.participacoes.slice(0, 7)) await api('POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'confirmar' });
await api('POST', `/api/boloes/${loto.id}/jogos`, { jogos: [
  { dezenas: [1, 2, 4, 5, 7, 8, 10, 11, 13, 14, 17, 19, 20, 22, 25] }, { dezenas: [2, 3, 5, 6, 9, 10, 11, 12, 13, 15, 18, 20, 21, 23, 24, 25] },
] });
await api('POST', `/api/boloes/${loto.id}/fechar`);
await db.q(`UPDATE boloes SET sorteio_em = '2026-09-07T20:00:00-03:00', pagar_ate = '2026-09-06T20:00:00-03:00' WHERE id = $1`, [loto.id]);
await api('POST', `/api/boloes/${loto.id}/resultado`, { origem: 'manual', dezenas: [1, 2, 4, 5, 7, 8, 10, 11, 13, 14, 17, 20, 21, 23, 24] });
b = await api('POST', `/api/boloes/${loto.id}/premio`, { premio: 6000 });
await api('POST', `/api/participacoes/${b.participacoes[0].id}/premio`, { pago: true });

b = await api('GET', `/api/boloes/${virada.id}`);
const porta = Number(process.env.PORT ?? 3000);
await app.listen({ host: '127.0.0.1', port: porta });
const base = `http://localhost:${porta}`;
console.log(`
Demonstração no ar, com dados fictícios que somem ao encerrar (Ctrl+C).

  Organizador      ${base}
                   ${conta.email} / ${conta.senha}
  Link do grupo    ${base}/b/${b.token}
  Link de um amigo ${base}/p/${b.participacoes[5].token}
`);
