import { PGlite } from '@electric-sql/pglite';
import { naTurma, type Banco, type Consulta } from '../server/db.ts';

/** PostgreSQL embutido, para testes e demonstração. Não use em produção. */
export function bancoEmbutido(pasta?: string): Banco {
  const pg = new PGlite(pasta);
  const em = (alvo: { query: PGlite['query'] }): Consulta => async (sql, params) => (await alvo.query(sql, params as any[])).rows as any;
  const tx: Banco['tx'] = (fn) => pg.transaction((t) => fn(em(t as any))) as any;
  return { q: em(pg), tx, turma: naTurma(tx), fechar: () => pg.close() };
}
