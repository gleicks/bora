import { lerModulos } from '../shared/modulos.ts';
import type { Modo } from './acesso.ts';
import { criarApp, lerProxies } from './app.ts';
import { criarPrimeiroUsuario } from './auth.ts';
import { buscarResultado, comMemoria } from './caixa.ts';
import { lerGoogle } from './google.ts';
import { bancoPostgres, migrar } from './db.ts';
import { ligarRelogio } from './relogio.ts';

const { ADMIN_NOME = 'Organizador', ADMIN_EMAIL, ADMIN_PASSWORD, PORT = '3000', PROXIES = '1', COOKIE_SEGURO = 'sim', MODO = 'privado', MODULOS } = process.env;

if (MODO !== 'privado') {
  console.error(MODO === 'publico'
    ? 'MODO=publico ainda não está liberado: faltam a confirmação de e-mail e as regras do site. Use MODO=privado.'
    : `MODO=${MODO} não existe. Use privado.`);
  process.exit(1);
}

let modulos: ReturnType<typeof lerModulos>;
let google: ReturnType<typeof lerGoogle>;
let proxies: number;
try {
  proxies = lerProxies(PROXIES);
  google = lerGoogle(process.env);
  modulos = lerModulos(MODULOS, false);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}

const db = bancoPostgres();
await migrar(db);
if (ADMIN_EMAIL && ADMIN_PASSWORD) {
  if (await criarPrimeiroUsuario(db, { nome: ADMIN_NOME, email: ADMIN_EMAIL, senha: ADMIN_PASSWORD })) console.log('Conta do dono do servidor criada.');
} else if (!(await db.q('SELECT 1 FROM usuarios LIMIT 1')).length) {
  console.warn('Ainda não há conta do dono do servidor. Defina ADMIN_EMAIL e ADMIN_PASSWORD e reinicie.');
}

// A mesma memória serve às telas e à busca automática, para a Caixa receber um pedido só.
const buscar = comMemoria(buscarResultado);
const app = await criarApp({ db, buscar, modo: MODO as Modo, modulos, google, seguro: COOKIE_SEGURO !== 'nao', proxies, log: true });
await app.listen({ host: '0.0.0.0', port: Number(PORT) });
console.log(`BORA no ar na porta ${PORT}.`);

const parar = await ligarRelogio(db, modulos.includes('boloes') ? buscar : null);

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, async () => {
    parar();
    await app.close();
    await db.fechar();
    process.exit(0);
  });
}
