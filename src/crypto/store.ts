import type { Sealed, VaultMeta } from './vault';

/** IndexedDB holding only the vault metadata and sealed location records. */
const DB = 'drive-planner-vault', META = 'meta', LOC = 'locations';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}

export async function openDb(idb: IDBFactory = indexedDB): Promise<IDBDatabase> {
  const r = idb.open(DB, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore(META); r.result.createObjectStore(LOC); };
  return req(r);
}

const tx = (db: IDBDatabase, store: string, mode: IDBTransactionMode) => db.transaction(store, mode).objectStore(store);

export const getMeta = async (db: IDBDatabase) => (await req(tx(db, META, 'readonly').get('vault'))) as VaultMeta | undefined;
export const putMeta = async (db: IDBDatabase, m: VaultMeta) => { await req(tx(db, META, 'readwrite').put(m, 'vault')); };
export const getSealed = async (db: IDBDatabase, id: string) => (await req(tx(db, LOC, 'readonly').get(id))) as Sealed | undefined;
export const putSealed = async (db: IDBDatabase, id: string, s: Sealed) => { await req(tx(db, LOC, 'readwrite').put(s, id)); };

export async function allSealed(db: IDBDatabase): Promise<Record<string, Sealed>> {
  const store = tx(db, LOC, 'readonly');
  const [keys, vals] = await Promise.all([req(store.getAllKeys()), req(store.getAll())]);
  return Object.fromEntries(keys.map((k, i) => [String(k), vals[i] as Sealed]));
}

export async function replaceAll(db: IDBDatabase, meta: VaultMeta, records: Record<string, Sealed>): Promise<void> {
  const t = db.transaction([META, LOC], 'readwrite');
  t.objectStore(META).put(meta, 'vault');
  const loc = t.objectStore(LOC);
  loc.clear();
  for (const [id, s] of Object.entries(records)) loc.put(s, id);
  await new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
}
export const deleteSealed = async (db: IDBDatabase, id: string) => { await req(tx(db, LOC, 'readwrite').delete(id)); };
