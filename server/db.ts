import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

export type Linha = Record<string, any>;
export interface Consulta {
  <T extends Linha = Linha>(sql: string, params?: unknown[]): Promise<T[]>;
}
export interface Banco {
  q: Consulta;
  /** Executa tudo ou nada, com acesso ao banco inteiro. Só para contas, convites e buscas que descobrem a turma. */
  tx<T>(fn: (q: Consulta) => Promise<T>): Promise<T>;
  /** Executa tudo ou nada enxergando uma única turma. O banco esconde as linhas das outras. */
  turma<T>(turmaId: string, fn: (q: Consulta) => Promise<T>): Promise<T>;
  fechar(): Promise<void>;
}

// Os valores em centavos cabem com folga no inteiro seguro do JavaScript.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

/** Fecha a transação em uma turma. As duas configurações somem no fim dela. */
export function naTurma(tx: Banco['tx']): Banco['turma'] {
  return (turmaId, fn) => tx(async (q) => {
    await q(`SELECT set_config('bora.turma', $1, true)`, [turmaId]);
    await q('SET LOCAL ROLE bora_app');
    return fn(q);
  });
}

export function bancoPostgres(): Banco {
  const pool = new pg.Pool({
    ...(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {}),
    max: 10,
    // Sem isso, um banco travado ou uma espera sem fim ocuparia as dez conexões, e ninguém mais entraria.
    connectionTimeoutMillis: 10_000,
    statement_timeout: 30_000,
    idle_in_transaction_session_timeout: 60_000,
  });
  pool.on('error', (e) => console.error('Conexão ociosa com o banco caiu:', e.message));
  const tx: Banco['tx'] = async (fn) => {
    const c = await pool.connect();
    let quebrada: Error | undefined;
    // Se o banco cair no meio, a conexão avisa por este evento. Sem ninguém ouvindo, o processo inteiro terminaria.
    const caiu = (e: Error) => { quebrada = e; };
    c.on('error', caiu);
    try {
      await c.query('BEGIN');
      const r = await fn(async (sql, params) => (await c.query(sql, params as any[])).rows as any);
      await c.query('COMMIT');
      return r;
    } catch (e) {
      // Sem ROLLBACK, a conexão guardaria a turma e o papel: melhor descartá-la.
      await c.query('ROLLBACK').catch(caiu);
      throw e;
    } finally {
      c.off('error', caiu);
      c.release(quebrada);
    }
  };
  return {
    q: async (sql, params) => (await pool.query(sql, params as any[])).rows as any,
    tx,
    turma: naTurma(tx),
    fechar: () => pool.end(),
  };
}

/** Aplica as migrações que faltam. `ate` para em um arquivo, para testar a passagem entre versões. */
export async function migrar(db: Banco, ate?: string): Promise<void> {
  const pasta = new URL('./migrations/', import.meta.url);
  await db.q('CREATE TABLE IF NOT EXISTS migracoes (nome text PRIMARY KEY, em timestamptz NOT NULL DEFAULT now())');
  const feitas = new Set((await db.q('SELECT nome FROM migracoes')).map((l) => l.nome));
  for (const nome of (await readdir(pasta)).filter((n) => n.endsWith('.sql')).sort()) {
    if (ate && nome > ate) break;
    if (feitas.has(nome)) continue;
    const sql = await readFile(new URL(nome, pasta), 'utf8');
    await db.tx(async (q) => {
      // Mudar uma tabela grande pode passar do limite de um pedido comum.
      await q('SET LOCAL statement_timeout = 0');
      for (const comando of sql.replace(/^\s*--.*$/gm, '').split(/;\s*$/m)) {
        if (comando.trim()) await q(comando);
      }
      await q('INSERT INTO migracoes (nome) VALUES ($1)', [nome]);
    });
  }
}
