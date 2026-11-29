import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type { IDBPDatabase } from 'idb';
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { migrateDatabase, mutateSqlite, readRows as rows, type Bind, type TransactionAccess } from './sqlite';
import { openSnapshotStorage, loadSnapshot, writeSnapshot, removeSnapshot } from './persistence';
export type { Bind, TransactionAccess } from './sqlite';

const DB_LOCK_NAME = 'nextorder-sqlite-owner';

export class DatabaseBusyError extends Error {
  constructor() {
    super('NextOrder is already open in another browser tab. Close that tab, then try again.');
    this.name = 'DatabaseBusyError';
  }
}

interface State {
  SQL: SqlJsStatic;
  db: Database;
  storage: IDBPDatabase;
}
interface Runtime {
  initialized: Promise<State> | null;
  tail: Promise<unknown>;
  releaseLock: (() => void) | null;
}

const globals = globalThis as typeof globalThis & { __nextorderSqlRuntime?: Runtime };
const runtime = globals.__nextorderSqlRuntime ??= {
  initialized: null, tail: Promise.resolve(), releaseLock: null,
};

async function acquireOwnerLock(): Promise<void> {
  if (runtime.releaseLock || typeof navigator === 'undefined' || !navigator.locks) return;
  await new Promise<void>((resolve, reject) => {
    let release!: () => void;
    const held = new Promise<void>((done) => { release = done; });
    void navigator.locks.request(DB_LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (!lock) { reject(new DatabaseBusyError()); return; }
      runtime.releaseLock = release;
      resolve();
      await held;
    }).catch(reject);
  });
}

async function saveSnapshot(state: State): Promise<void> {
  await writeSnapshot(state.storage, state.db.export());
}

async function initialize(): Promise<State> {
  await acquireOwnerLock();
  let storage: IDBPDatabase | undefined;
  let db: Database | undefined;
  try {
    if (typeof indexedDB === 'undefined') {
      throw new Error('This browser does not support the local storage NextOrder needs.');
    }
    storage = await openSnapshotStorage();
    const [SQL, snapshot] = await Promise.all([
      initSqlJs({ locateFile: () => sqlWasmUrl }),
      loadSnapshot(storage),
    ]);
    db = snapshot ? new SQL.Database(new Uint8Array(snapshot)) : new SQL.Database();
    migrateDatabase(db);
    const state = { SQL, db, storage };
    await saveSnapshot(state);
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage.persist().catch(() => false);
    }
    return state;
  } catch (error) {
    db?.close();
    storage?.close();
    runtime.releaseLock?.();
    runtime.releaseLock = null;
    throw error;
  }
}

function statePromise(): Promise<State> {
  if (!runtime.initialized) {
    const pending = initialize();
    runtime.initialized = pending;
    void pending.catch(() => {
      if (runtime.initialized === pending) runtime.initialized = null;
    });
  }
  return runtime.initialized;
}

function serialized<T>(work: (state: State) => Promise<T> | T): Promise<T> {
  const next = runtime.tail.then(async () => work(await statePromise()));
  runtime.tail = next.catch(() => undefined);
  return next;
}

export async function getDb(): Promise<Database> {
  return (await statePromise()).db;
}
export function all<T = Record<string, unknown>>(sql: string, params: Bind[] = []): Promise<T[]> {
  return serialized((state) => rows<T>(state.db, sql, params));
}
export function first<T = Record<string, unknown>>(sql: string, params: Bind[] = []): Promise<T | null> {
  return serialized((state) => rows<T>(state.db, sql, params)[0] ?? null);
}
export function run(sql: string, params: Bind[] = []): Promise<number> {
  return serialized((state) => mutateSqlite(state, (tx) => tx.run(sql, params), () => saveSnapshot(state)));
}
export function exec(sql: string): Promise<void> {
  return serialized((state) => mutateSqlite(state, (tx) => tx.exec(sql), () => saveSnapshot(state)));
}
/** Use the supplied transaction methods inside work; other operations wait until commit. */
export function transaction(work: (tx: TransactionAccess) => Promise<void> | void): Promise<void> {
  return serialized((state) => mutateSqlite(state, work, () => saveSnapshot(state)));
}
/**
 * Plan a mutation with reads under the same queue lock as its eventual write.
 * Returning null skips the rollback snapshot, transaction and durable export.
 * Other reads/writes cannot interleave between the check and commit.
 */
export function conditionalTransaction<Plan, Result>(
  prepare: (read: Pick<TransactionAccess, 'all' | 'first'>) => Promise<Plan | null> | Plan | null,
  work: (tx: TransactionAccess, plan: Plan) => Promise<Result> | Result,
): Promise<Result | undefined> {
  return serialized(async (state) => {
    const read: Pick<TransactionAccess, 'all' | 'first'> = {
      async all<T>(sql: string, params: Bind[] = []) { return rows<T>(state.db, sql, params); },
      async first<T>(sql: string, params: Bind[] = []) { return rows<T>(state.db, sql, params)[0] ?? null; },
    };
    const plan = await prepare(read);
    if (plan === null) return undefined;
    return mutateSqlite(state, (tx) => work(tx, plan), () => saveSnapshot(state));
  });
}
export async function count(sql: string, params: Bind[] = []): Promise<number> {
  return (await first<{ c: number }>(sql, params))?.c ?? 0;
}
export function deleteDatabaseFile(): Promise<void> {
  return serialized(async (state) => {
    await removeSnapshot(state.storage);
    state.db.close();
    state.storage.close();
    runtime.initialized = null;
    runtime.releaseLock?.();
    runtime.releaseLock = null;
  });
}
