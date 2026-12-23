import { spawn } from 'node:child_process';

/** Servidor da API e Vite juntos. Usa o PostgreSQL das variáveis PG* ou DATABASE_URL do .env. */
const filhos = [
  spawn(process.execPath, ['--env-file-if-exists=.env', '--watch', 'server/index.ts'], { stdio: 'inherit', env: { COOKIE_SEGURO: 'nao', PROXIES: '0', ...process.env } }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' }),
];
const encerrar = () => filhos.forEach((f) => f.kill());
process.once('SIGINT', encerrar);
process.once('SIGTERM', encerrar);
filhos.forEach((f) => f.once('exit', encerrar));
