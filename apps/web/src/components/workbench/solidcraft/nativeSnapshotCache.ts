// @effect-diagnostics globalDate:off - Cache eviction uses browser wall time outside an Effect runtime.
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";
/** Disposable same-runtime geometry, kept in Studio's stable origin, never in the opaque app frame. */
const SNAPSHOT_MAX_CHARS = Math.ceil((64 * 1024 * 1024) / 3) * 4;
export interface EvaluatedSnapshot {
  format: "solidcraft-evaluated/1";
  source_key: string;
  bytes: number;
  data: string;
}
export function validSnapshot(key: string, value: unknown): value is EvaluatedSnapshot {
  if (!/^[a-f0-9]{64}$/.test(key) || !value || typeof value !== "object") return false;
  const v = value as Partial<EvaluatedSnapshot>;
  return (
    v.format === "solidcraft-evaluated/1" &&
    v.source_key === key &&
    typeof v.bytes === "number" &&
    Number.isInteger(v.bytes) &&
    v.bytes > 0 &&
    v.bytes <= 64 * 1024 * 1024 &&
    typeof v.data === "string" &&
    v.data.length <= SNAPSHOT_MAX_CHARS
  );
}
export async function nativeSnapshotKey(
  scope: string,
  files: Record<string, string>,
  design: string,
  runtime: string,
  workspace: string,
) {
  const text = JSON.stringify([
    "solidcraft-evaluated/1",
    scope,
    Object.entries(files).sort(([a], [b]) => a.localeCompare(b)),
    design,
    runtime,
    workspace,
  ]);
  return bytesToHex(sha256(new TextEncoder().encode(text)));
}
interface CacheRow {
  key: string;
  used: number;
  snapshot: EvaluatedSnapshot;
}
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("studio-solidcraft-evaluated-v1", 2);
    request.onupgradeneeded = () => {
      const store = request.result.objectStoreNames.contains("snapshots")
        ? request.transaction!.objectStore("snapshots")
        : request.result.createObjectStore("snapshots", { keyPath: "key" });
      if (!store.indexNames.contains("used")) store.createIndex("used", "used");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}
/** A lease check is repeated inside the transaction: an old frame may not write after reassignment. */
export async function snapshotCache(
  key: string,
  snapshot: unknown,
  current: () => boolean,
): Promise<EvaluatedSnapshot | null> {
  if (!/^[a-f0-9]{64}$/.test(key) || !current()) return null;
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("snapshots", "readwrite");
      const store = tx.objectStore("snapshots");
      let result: EvaluatedSnapshot | null = null;
      const read = store.get(key);
      read.onsuccess = () => {
        if (!current()) {
          tx.abort();
          return;
        }
        if (snapshot !== undefined) {
          if (!validSnapshot(key, snapshot)) {
            tx.abort();
            return;
          }
          store.put({ key, used: Date.now(), snapshot });
        } else {
          const row = read.result as CacheRow | undefined;
          if (row && validSnapshot(key, row.snapshot)) {
            result = row.snapshot;
            store.put({ ...row, used: Date.now() });
          }
        }
        // A key-only cursor evicts without copying every potentially large geometry payload.
        let count = 0;
        const cursor = store.index("used").openKeyCursor(null, "prev");
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return;
          if (++count > 3) store.delete(row.primaryKey);
          row.continue();
        };
      };
      tx.oncomplete = () => resolve(current() ? result : null);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => resolve(null);
    });
  } finally {
    db.close();
  }
}
