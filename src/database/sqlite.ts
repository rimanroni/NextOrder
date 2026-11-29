import type { Database, SqlJsStatic } from 'sql.js';
import { MIGRATIONS } from './schema';

export type Bind = string | number | null | Uint8Array;
export interface SQLiteState { SQL: SqlJsStatic; db: Database }
export interface TransactionAccess {
  run(sql: string, params?: Bind[]): Promise<number>;
  all<T = Record<string, unknown>>(sql: string, params?: Bind[]): Promise<T[]>;
  first<T = Record<string, unknown>>(sql: string, params?: Bind[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
}
export function readRows<T>(db: Database, sql: string, params: Bind[] = []): T[] {
  const statement = db.prepare(sql);
  try {
    statement.bind(params);
    const result: T[] = [];
    while (statement.step()) result.push(statement.getAsObject() as T);
    return result;
  } finally { statement.free(); }
}
export function migrateDatabase(db: Database): void {
  db.run('PRAGMA foreign_keys = ON');
  db.run('CREATE TABLE IF NOT EXISTS schema_meta (version INTEGER NOT NULL)');
  const version = readRows<{ version: number }>(db, 'SELECT version FROM schema_meta LIMIT 1')[0]?.version ?? 0;
  for (const migration of MIGRATIONS.filter((item) => item.version > version).sort((a, b) => a.version - b.version)) {
    db.run('BEGIN TRANSACTION');
    try {
      for (const statement of migration.statements) db.run(statement);
      db.run('DELETE FROM schema_meta');
      db.run('INSERT INTO schema_meta (version) VALUES (?)', [migration.version]);
      db.run('COMMIT');
    } catch (error) {
      db.run('ROLLBACK');
      throw error;
    }
  }
  // A note POST can have succeeded before interruption; require review instead of duplicating it.
  db.run("UPDATE pending_ops SET status = 'failed', attempts = 5, last_error = 'Note delivery was interrupted. Check the order notes before retrying.' WHERE status = 'processing' AND action = 'add_order_note'");
  db.run("UPDATE pending_ops SET status = 'pending' WHERE status = 'processing'");
}
function transactionAccess(db: Database): TransactionAccess {
  return {
    async run(sql, params = []) { db.run(sql, params); return db.getRowsModified(); },
    async all<T>(sql: string, params: Bind[] = []) { return readRows<T>(db, sql, params); },
    async first<T>(sql: string, params: Bind[] = []) { return readRows<T>(db, sql, params)[0] ?? null; },
    async exec(sql) { db.run(sql); },
  };
}
/** Memory and durable storage either both advance, or the in-memory database is restored. */
export async function mutateSqlite<T>(
  state: SQLiteState,
  work: (tx: TransactionAccess) => Promise<T> | T,
  persist: () => Promise<void>,
): Promise<T> {
  const previous = state.db.export();
  let committed = false;
  state.db.run('BEGIN TRANSACTION');
  try {
    const result = await work(transactionAccess(state.db));
    state.db.run('COMMIT');
    committed = true;
    await persist();
    return result;
  } catch (error) {
    if (!committed) {
      try { state.db.run('ROLLBACK'); } catch { /* Restore the previous snapshot below. */ }
    }
    state.db.close();
    state.db = new state.SQL.Database(previous);
    state.db.run('PRAGMA foreign_keys = ON');
    throw error;
  }
}
