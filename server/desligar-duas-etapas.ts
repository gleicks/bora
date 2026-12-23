import { bancoPostgres } from './db.ts';
import { desligar } from './duas-etapas.ts';

/** Para o dono do servidor que perdeu o celular e os códigos de reserva: node server/desligar-duas-etapas.ts email@exemplo.com */
const email = process.argv[2]?.trim().toLowerCase();
const db = bancoPostgres();
try {
  const [u] = email ? await db.q('SELECT id FROM usuarios WHERE email = $1 AND totp_ativo_em IS NOT NULL', [email]) : [];
  if (u) await db.tx((q) => desligar(q, u.id));
  else process.exitCode = 1;
  console.log(u ? 'Verificação em duas etapas desligada. Entre só com a senha.' : 'Informe o e-mail de uma conta que use a verificação em duas etapas.');
} finally {
  await db.fechar();
}
