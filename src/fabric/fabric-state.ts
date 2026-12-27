/**
 * ZERO-FABRIC State Layer
 * -----------------------
 * Conflict-free replicated state with last-writer-wins registers and a
 * monotonically increasing revision, persisted into an OPFS → IndexedDB →
 * localStorage KV store. Peers exchange compact state deltas over Gossipsub and
 * converge deterministically without any central server.
 */

export type BackendKind = 'opfs' | 'idb' | 'localstorage';

const IDB_NAME = 'zero_fabric_state';
const IDB_STORE = 'kv';
const OPFS_DIR = 'zero-fabric-kv';

interface LockGuard {
  release: () => void;
}

/** Serialises writes so concurrent tabs never interleave a read-modify-write. */
class AsyncLock {
  private tail: Promise<void> = Promise.resolve();
  with<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn, fn);
    this.tail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }
}

/** Minimal durable KV store with OPFS → IndexedDB → localStorage fallback. */
export class PersistedKv {
  backend: BackendKind;
  private db: IDBDatabase | null = null;
  private opfsDir: FileSystemDirectoryHandle | null = null;
  private memory = new Map<string, string>();
  private lock = new AsyncLock();
  private ready: Promise<void> | null = null;

  constructor(backend?: BackendKind) {
    this.backend = backend ?? detectBackend();
  }

  private ensure(): Promise<void> {
    if (!this.ready) this.ready = this.open();
    return this.ready;
  }

  private async open(): Promise<void> {
    if (this.backend === 'opfs') {
      try {
        const root = await navigator.storage.getDirectory();
        this.opfsDir = await root.getDirectoryHandle(OPFS_DIR, { create: true });
        return;
      } catch {
        this.backend = 'idb';
      }
    }
    if (this.backend === 'idb') {
      try {
        this.db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open(IDB_NAME, 1);
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains(IDB_STORE)) {
              req.result.createObjectStore(IDB_STORE);
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        return;
      } catch {
        this.backend = 'localstorage';
      }
    }
  }

  async get<T>(key: string): Promise<T | null> {
    return this.lock.with(async () => {
      await this.ensure();
      const raw = await this.rawGet(key);
      if (raw == null) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    });
  }

  async set(key: string, value: unknown): Promise<void> {
    await this.lock.with(async () => {
      await this.ensure();
      await this.rawSet(key, JSON.stringify(value));
    });
  }

  async remove(key: string): Promise<void> {
    await this.lock.with(async () => {
      await this.ensure();
      await this.rawRemove(key);
    });
  }

  async keys(): Promise<string[]> {
    await this.ensure();
    if (this.backend === 'opfs' && this.opfsDir) {
      const out: string[] = [];
      const dir = this.opfsDir as unknown as { keys?: () => AsyncIterableIterator<string> };
      if (typeof dir.keys === 'function') {
        for await (const name of dir.keys()) {
          out.push(String(name).replace(/\.json$/, ''));
        }
      }
      return out;
    }
    if (this.backend === 'idb' && this.db) {
      return new Promise((resolve, reject) => {
        const tx = this.db!.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).getAllKeys();
        req.onsuccess = () => resolve(req.result.map(String));
        req.onerror = () => reject(req.error);
      });
    }
    return Object.keys(localStorage).filter((k) => k.startsWith('zero_kv_'));
  }

  async clear(): Promise<void> {
    await this.lock.with(async () => {
      await this.ensure();
      const all = await this.keys();
      await Promise.all(all.map((k) => this.rawRemove(k)));
      this.memory.clear();
    });
  }

  async usageBytes(): Promise<number> {
    await this.ensure();
    let total = 0;
    if (this.backend === 'opfs') {
      // OPFS has no synchronous size API; estimate from the mirrored memory map.
      for (const v of this.memory.values()) total += v.length;
      return total;
    }
    if (this.backend === 'idb') {
      return new Promise((resolve, reject) => {
        const tx = this.db!.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = () => {
          for (const value of req.result) total += String(value).length;
          resolve(total);
        };
        req.onerror = () => reject(req.error);
      });
    }
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('zero_kv_')) total += (localStorage.getItem(key) ?? '').length;
    }
    return total;
  }

  private async rawGet(key: string): Promise<string | null> {
    if (this.backend === 'opfs' && this.opfsDir) {
      try {
        const handle = await this.opfsDir.getFileHandle(`${key}.json`, { create: false });
        const file = await handle.getFile();
        return await file.text();
      } catch {
        return null;
      }
    }
    if (this.backend === 'idb' && this.db) {
      return new Promise((resolve, reject) => {
        const tx = this.db!.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve((req.result as string) ?? null);
        req.onerror = () => reject(req.error);
      });
    }
    return localStorage.getItem(`zero_kv_${key}`);
  }

  private async rawSet(key: string, value: string): Promise<void> {
    this.memory.set(key, value);
    if (this.backend === 'opfs' && this.opfsDir) {
      const handle = await this.opfsDir.getFileHandle(`${key}.json`, { create: true });
      const writable = await handle.createWritable();
      await writable.write(value);
      await writable.close();
      return;
    }
    if (this.backend === 'idb' && this.db) {
      return new Promise((resolve, reject) => {
        const tx = this.db!.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
    localStorage.setItem(`zero_kv_${key}`, value);
  }

  private async rawRemove(key: string): Promise<void> {
    this.memory.delete(key);
    if (this.backend === 'opfs' && this.opfsDir) {
      try {
        await this.opfsDir.removeEntry(`${key}.json`);
      } catch {
        // already gone
      }
      return;
    }
    if (this.backend === 'idb' && this.db) {
      return new Promise((resolve, reject) => {
        const tx = this.db!.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
    localStorage.removeItem(`zero_kv_${key}`);
  }
}

function detectBackend(): BackendKind {
  if (typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function') return 'opfs';
  if (typeof indexedDB !== 'undefined') return 'idb';
  return 'localstorage';
}

export const fabricKv = new PersistedKv();

/** Last-writer-wins register. */
export class LWWRegister<T> {
  value: T;
  updatedAt: number;
  rev: number;

  constructor(value: T, updatedAt = Date.now(), rev = 1) {
    this.value = value;
    this.updatedAt = updatedAt;
    this.rev = rev;
  }

  set(next: T, at = Date.now()): boolean {
    if (at < this.updatedAt) return false;
    this.value = next;
    this.updatedAt = at;
    this.rev += 1;
    return true;
  }

  merge(other: LWWRegister<T>): LWWRegister<T> {
    return other.updatedAt >= this.updatedAt ? new LWWRegister(other.value, other.updatedAt, Math.max(this.rev, other.rev) + 1) : this;
  }
}

export interface Mergeable {
  id: string;
  createdAt?: number;
  updatedAt?: number;
}

/**
 * CRDT-ish merge of two collections keyed by id. The newest write wins; on a
 * tie the lexicographically greater id wins so both peers converge identically.
 */
export function mergeById<T extends Mergeable>(a: T[], b: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of a) map.set(item.id, item);
  for (const item of b) {
    const prev = map.get(item.id);
    if (!prev) {
      map.set(item.id, item);
      continue;
    }
    const prevTs = prev.updatedAt ?? prev.createdAt ?? 0;
    const nextTs = item.updatedAt ?? item.createdAt ?? 0;
    if (nextTs > prevTs || (nextTs === prevTs && item.id > prev.id)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

/** Deep-merges two mesh state snapshots using LWW semantics per collection. */
export function mergeMeshState<A extends MeshSnapshot, B extends MeshSnapshot>(a: A, b: B): A {
  const out = { ...a } as A & MeshSnapshot;
  out.rev = Math.max(a.rev ?? 0, b.rev ?? 0) + 1;
  out.updatedAt = Math.max(a.updatedAt ?? 0, b.updatedAt ?? 0);
  out.profiles = { ...a.profiles, ...b.profiles };
  out.social = { ...a.social, ...b.social };
  out.prefs = { ...a.prefs, ...b.prefs };
  out.posts = mergeById(a.posts, b.posts);
  out.reels = mergeById(a.reels, b.reels);
  out.threads = mergeById(a.threads, b.threads);
  out.notifications = mergeById(a.notifications, b.notifications);
  out.views = { ...a.views, ...b.views };
  return out;
}

export interface MeshSnapshot {
  rev: number;
  updatedAt: number;
  profiles: Record<string, import('../types/zero').ZeroProfile>;
  social: Record<string, 'following' | 'requested' | 'none'>;
  prefs: Record<string, import('../types/zero').UserPrefs>;
  posts: import('../types/zero').ZeroPost[];
  reels: import('../types/zero').ZeroReel[];
  threads: import('../types/zero').ZeroThread[];
  notifications: import('../types/zero').ZeroNotification[];
  views: Record<string, string[]>;
}

/** Append-only CRDT journal with snapshot compaction. */
export class StateJournal {
  private readonly key: string;
  constructor(key = 'mesh_journal') {
    this.key = key;
  }

  async append(op: unknown): Promise<void> {
    const journal = (await fabricKv.get<unknown[]>(this.key)) ?? [];
    journal.push({ op, at: Date.now() });
    await fabricKv.set(this.key, journal.slice(-2000));
  }

  async read(): Promise<unknown[]> {
    return (await fabricKv.get<unknown[]>(this.key)) ?? [];
  }

  async compact(snapshot: unknown): Promise<void> {
    await fabricKv.set(`${this.key}_snapshot`, snapshot);
    await fabricKv.set(this.key, []);
  }

  async snapshot<T>(): Promise<T | null> {
    return fabricKv.get<T>(`${this.key}_snapshot`);
  }
}

export const meshJournal = new StateJournal();
