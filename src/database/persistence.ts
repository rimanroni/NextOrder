import { openDB, type IDBPDatabase } from 'idb';

const STORAGE_NAME = 'nextorder-local-data';
const SNAPSHOT_KEY = 'nextorder.db';
export async function openSnapshotStorage(): Promise<IDBPDatabase> {
  return openDB(STORAGE_NAME, 1, {
    upgrade(database) { database.createObjectStore('snapshots'); },
  });
}
export async function loadSnapshot(storage: IDBPDatabase): Promise<Uint8Array | null> {
  const stored = await storage.get('snapshots', SNAPSHOT_KEY);
  return stored ? new Uint8Array(stored) : null;
}
export async function writeSnapshot(storage: IDBPDatabase, bytes: Uint8Array): Promise<void> {
  await storage.put('snapshots', new Uint8Array(bytes), SNAPSHOT_KEY);
}
export async function removeSnapshot(storage: IDBPDatabase): Promise<void> {
  await storage.delete('snapshots', SNAPSHOT_KEY);
}
