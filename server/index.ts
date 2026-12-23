import { criarApp } from './app.ts';
import { criarPrimeiroUsuario } from './auth.ts';
import { bancoPostgres, migrar } from './db.ts';

const { ADMIN_NOME = 'Organizador', ADMIN_EMAIL, ADMIN_PASSWORD, PORT = '3000', PROXIES = '1', COOKIE_SEGURO = 'sim' } = process.env;

const db = bancoPostgres();
await migrar(db);
if (ADMIN_EMAIL && ADMIN_PASSWORD) {
  if (await criarPrimeiroUsuario(db, { nome: ADMIN_NOME, email: ADMIN_EMAIL, senha: ADMIN_PASSWORD })) console.log('Conta do organizador criada.');
} else if (!(await db.q('SELECT 1 FROM usuarios LIMIT 1')).length) {
  console.warn('Ainda não há conta de organizador. Defina ADMIN_EMAIL e ADMIN_PASSWORD e reinicie.');
}

const app = await criarApp({ db, seguro: COOKIE_SEGURO !== 'nao', proxies: Number(PROXIES), log: true });
await app.listen({ host: '0.0.0.0', port: Number(PORT) });
console.log(`Cota Certa no ar na porta ${PORT}.`);

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, async () => {
    await app.close();
    await db.fechar();
    process.exit(0);
  });
}
