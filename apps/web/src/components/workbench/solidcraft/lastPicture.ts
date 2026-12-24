// @effect-diagnostics globalDate:off - Cache eviction uses browser wall time outside an Effect runtime.
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";

/** SolidCraft's view of a part as the person last left it, kept on this machine to show while it opens. */
export interface LastPicture {
  readonly image: Blob;
  readonly theme: "light" | "dark";
  /** The page the picture is of, and the canvas's place on it, in CSS pixels. */
  readonly page: { readonly width: number; readonly height: number };
  readonly at: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  /** The room SolidCraft's own panels take of the picture: its tree, and the ribbon and History. */
  readonly panels?: { readonly tree: readonly [number, number] | null; readonly full: boolean };
  /** Where the model was looked at from, and the script it was built from then. */
  readonly view?: {
    readonly camera: Record<string, unknown>;
    readonly files: Record<string, string>;
  };
}

const KEPT = 40;
const MAX_BYTES = 4 * 1024 * 1024;
const recent = new Map<string, LastPicture>();

/** A file is named within its project, so another project's part of the same name is another part. */
export function pictureKey(
  target: Pick<PluginViewTarget, "environmentId" | "threadId" | "file" | "arguments"> | undefined,
  projectFolder: string | null | undefined,
) {
  const project = projectFolder || target?.threadId;
  // A tab the CAD tools opened names its part among their arguments.
  const part = target?.file || target?.arguments?.source;
  return target && typeof part === "string" && part && project
    ? [target.environmentId, project, part].join("\n")
    : null;
}

const size = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

export function validPicture(value: unknown): value is LastPicture {
  if (!value || typeof value !== "object") return false;
  const { image, theme, page, at } = value as Partial<LastPicture>;
  return (
    image instanceof Blob &&
    /^image\/(webp|png)$/.test(image.type) &&
    image.size > 0 &&
    image.size <= MAX_BYTES &&
    (theme === "light" || theme === "dark") &&
    !!page &&
    !!at &&
    [page.width, page.height, at.left, at.top, at.width, at.height].every(size) &&
    at.width > 0 &&
    at.height > 0
  );
}

/** Where the picture goes in a panel of this size: its own place, or filling the panel when that has changed. */
export function picturePlace(
  { page, at }: Pick<LastPicture, "page" | "at">,
  panel: { width: number; height: number },
) {
  const same = Math.abs(page.width - panel.width) <= 2 && Math.abs(page.height - panel.height) <= 2;
  return same
    ? at
    : { left: 0, top: at.top, width: panel.width, height: Math.max(0, panel.height - at.top) };
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("studio-solidcraft-pictures-v1", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("pictures", { keyPath: "key" }).createIndex("used", "used");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

export async function keepPicture(key: string, picture: LastPicture) {
  recent.delete(key);
  recent.set(key, picture);
  for (const old of recent.keys()) {
    if (recent.size <= KEPT) break;
    recent.delete(old);
  }
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("pictures", "readwrite");
      const store = tx.objectStore("pictures");
      store.put({ key, used: Date.now(), picture });
      let count = 0;
      const cursor = store.index("used").openKeyCursor(null, "prev");
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        if (++count > KEPT) store.delete(row.primaryKey);
        row.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const recentPicture = (key: string | null) => (key ? recent.get(key) : undefined);

export async function readPicture(key: string): Promise<LastPicture | null> {
  const known = recent.get(key);
  if (known) return known;
  const db = await database();
  try {
    const row = await new Promise<{ picture?: unknown } | undefined>((resolve, reject) => {
      const read = db.transaction("pictures").objectStore("pictures").get(key);
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    if (!validPicture(row?.picture)) return null;
    if (!recent.has(key)) recent.set(key, row.picture);
    return recent.get(key)!;
  } finally {
    db.close();
  }
}
