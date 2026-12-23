import type { EvaluatedSnapshot } from "./nativeSnapshotCache";
/** Evaluated documents live in SolidCraft, not in serialized Studio preview state. */
export interface NativeSessionSnapshot {
  path: string;
  revision: number;
  sourceFiles: Record<string, string>;
  design: string | null;
  name: string;
}
export interface NativeBaseline {
  document_id: string;
  revision: number;
  text: string;
}
export interface NativeSessionPort {
  request<T>(method: string, params?: Record<string, unknown>): Promise<T>;
}
interface PersistentSnapshots {
  key(scope: string, snapshot: NativeSessionSnapshot, workspace: string): Promise<string | null>;
  get(key: string): Promise<EvaluatedSnapshot | null>;
  put(key: string, snapshot: EvaluatedSnapshot): Promise<void>;
}
interface Entry<S, W> {
  scope: string;
  snapshot: S;
  baseline: NativeBaseline;
  workspace: W;
  workspaceKey: string;
  /** Opened from its evaluated copy, so that copy is already kept. */
  kept?: boolean;
}
export function sameSourceFiles(left: Record<string, string>, right: Record<string, string>) {
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => left[key] === right[key]);
}

/** One iframe/runtime version owns at most three hydrated sessions. No pointers survive reload. */
export class NativeSessions<S extends NativeSessionSnapshot, W> {
  private entries = new Map<string, Entry<S, W>>();
  private active: string | undefined;
  private prepared: { key: string; snapshot: EvaluatedSnapshot } | undefined;
  persistentHits = 0;
  constructor(
    private port: NativeSessionPort,
    private limit = 3,
    private persistent?: PersistentSnapshots,
    /** Works a design out without holding the window up. */
    private evaluate?: (design: {
      source_key: string;
      text: string;
      name: string;
    }) => Promise<EvaluatedSnapshot>,
  ) {}
  /** Works a part out ahead of `load`, while the one on screen stays in use. */
  async prepare(scope: string, snapshot: S, workspaceKey: string) {
    if (!this.evaluate || !snapshot.design) return;
    const key = await this.persistent?.key(scope, snapshot, workspaceKey);
    if (!key || this.prepared?.key === key) return;
    const kept = await this.persistent?.get(key).catch(() => null);
    const made =
      kept ??
      (await this.evaluate({ source_key: key, text: snapshot.design, name: snapshot.name }));
    this.prepared = { key, snapshot: made };
    if (!kept) void this.persistent?.put(key, made).catch(() => {});
  }
  private key(scope: string, snapshot: S) {
    return JSON.stringify([scope, snapshot.path]);
  }
  candidate(scope: string): S | undefined {
    return [...this.entries.values()].reverse().find((entry) => entry.scope === scope)?.snapshot;
  }
  private async activate(id: string) {
    await this.port.request("engine.execute", {
      command: "document.activate",
      params: { document_id: id },
    });
  }
  private async close(id: string, returnTo?: string, discard = false) {
    await this.activate(id);
    await this.port.request("document.close", {
      document_id: id,
      ...(returnTo ? { then_activate: returnTo } : {}),
      ...(discard ? { discard } : {}),
    });
  }
  private persist(entry: Entry<S, W>, current: () => boolean) {
    // Optional cache work is deliberately off the opening/edit acknowledgement critical path.
    const { scope, snapshot, workspaceKey, baseline } = entry;
    const ownsRevision = () =>
      current() && entry.baseline === baseline && entry.snapshot === snapshot;
    void (async () => {
      const key = await this.persistent?.key(scope, snapshot, workspaceKey);
      if (!key || !ownsRevision()) return;
      const saved = await this.port.request<EvaluatedSnapshot>("document.snapshot.export", {
        source_key: key,
        revision: baseline.revision,
        document_id: baseline.document_id,
      });
      if (ownsRevision()) await this.persistent?.put(key, saved);
    })().catch(() => {
      /* Unsupported/unfinished native caches are normal misses. */
    });
  }
  /** Called after the viewport camera and visible-ready handshake finish. */
  flushSnapshot(current: () => boolean) {
    const entry = this.active ? this.entries.get(this.active) : undefined;
    if (entry && !entry.kept)
      this.persist(entry, () => current() && this.entries.get(this.active ?? "") === entry);
  }
  /** Called only after the source/workspace write barrier acknowledges this exact native revision. */
  async acknowledge(snapshot: S, baseline: NativeBaseline, workspace: W, workspaceKey: string) {
    const entry = this.active ? this.entries.get(this.active) : undefined;
    if (!entry || entry.baseline.document_id !== baseline.document_id) return;
    await this.port.request("document.saved", { revision: baseline.revision });
    Object.assign(entry, {
      snapshot: { ...snapshot, design: baseline.text },
      baseline,
      workspace,
      workspaceKey,
      kept: false,
    });
    this.persist(
      entry,
      () => this.entries.get(this.active ?? "") === entry && entry.baseline === baseline,
    );
  }
  /** The script holds the open model at this revision and has moved past it. */
  async supersede(baseline: NativeBaseline) {
    const entry = this.active ? this.entries.get(this.active) : undefined;
    if (!entry || entry.baseline.document_id !== baseline.document_id) return;
    await this.port.request("document.saved", { revision: baseline.revision });
    // Edits made since it was opened are in it, so it no longer stands for the files it came from.
    Object.assign(entry, { snapshot: { ...entry.snapshot, sourceFiles: {} }, baseline });
  }
  async load(
    scope: string,
    snapshot: S,
    workspace: W,
    workspaceKey: string,
    current: () => boolean,
    force = false,
  ): Promise<{ baseline: NativeBaseline; workspace: W; hit: boolean }> {
    const assertCurrent = () => {
      if (!current()) throw new Error("The native document lease changed.");
    };
    assertCurrent();
    const key = this.key(scope, snapshot);
    const cached = this.entries.get(key);
    const previous = await this.port.request<{ document_id: string }>("document.revision");
    assertCurrent();
    if (
      !force &&
      cached &&
      sameSourceFiles(snapshot.sourceFiles, cached.snapshot.sourceFiles) &&
      cached.workspaceKey === workspaceKey
    ) {
      await this.activate(cached.baseline.document_id);
      assertCurrent();
      const revision = await this.port.request<{ document_id: string; revision: number }>(
        "document.revision",
      );
      assertCurrent();
      if (
        revision.document_id !== cached.baseline.document_id ||
        revision.revision !== cached.baseline.revision
      )
        throw new Error("The cached native document has unacknowledged changes.");
      cached.snapshot = snapshot;
      this.entries.delete(key);
      this.entries.set(key, cached);
      this.active = key;
      return { baseline: cached.baseline, workspace: cached.workspace, hit: true };
    }
    if (!snapshot.design) throw new Error("No SolidCraft design was returned.");
    if (!cached && this.entries.size >= this.limit) {
      const victim = [...this.entries.entries()].find(([entryKey]) => entryKey !== this.active);
      if (!victim) throw new Error("No acknowledged background document can be evicted.");
      await this.close(victim[1].baseline.document_id, previous.document_id);
      this.entries.delete(victim[0]);
      assertCurrent();
    }
    let opened: string | undefined;
    try {
      // Import replaces its current tab. Give it a blank tab so the previous evaluated session survives.
      if (this.entries.size) {
        await this.port.request("engine.execute", {
          command: "file.new",
          params: { new_tab: true },
        });
        opened = (await this.port.request<{ document_id: string }>("document.revision"))
          .document_id;
      }
      assertCurrent();
      let imported: { errors: number } | undefined;
      let kept = false;
      const persistentKey =
        !force || this.prepared
          ? await this.persistent?.key(scope, snapshot, workspaceKey).catch(() => null)
          : null;
      assertCurrent();
      if (persistentKey) {
        const prepared = this.prepared?.key === persistentKey ? this.prepared.snapshot : undefined;
        this.prepared = undefined;
        const saved =
          prepared ?? (force ? null : await this.persistent?.get(persistentKey).catch(() => null));
        assertCurrent();
        if (saved) {
          try {
            imported = await this.port.request<{ errors: number }>("document.snapshot.import", {
              source_key: persistentKey,
              snapshot: saved,
            });
            // A cache may deserialize successfully yet fail native evaluation. Its replacement
            // tab must be tracked for cleanup, and the authoritative source still gets a turn.
            opened = (await this.port.request<{ document_id: string }>("document.revision"))
              .document_id;
            if (imported.errors) imported = undefined;
            else {
              kept = true;
              if (!prepared) this.persistentHits++;
            }
          } catch {
            imported = undefined;
            /* Incompatible or damaged geometry always falls back to the authoritative design. */
          }
          assertCurrent();
        }
      }
      imported ??= await this.port.request<{ errors: number }>("document.import", {
        text: snapshot.design,
        name: snapshot.name,
      });
      opened = (await this.port.request<{ document_id: string }>("document.revision")).document_id;
      if (imported.errors) throw new Error("SolidCraft could not rebuild the native features.");
      assertCurrent();
      const baseline = await this.port.request<NativeBaseline>("document.export");
      await this.port.request("document.saved", { revision: baseline.revision });
      assertCurrent();
      const entry = { scope, snapshot, baseline, workspace, workspaceKey, kept };
      if (cached) {
        // Asked for by the person, who gives up an edit the script never got.
        await this.close(cached.baseline.document_id, baseline.document_id, force);
        this.entries.delete(key);
      }
      assertCurrent();
      this.entries.delete(key);
      this.entries.set(key, entry);
      this.active = key;
      return { baseline, workspace, hit: false };
    } catch (error) {
      // Failed/stale imports never acquire source authority or replace a cached source session.
      if (opened) {
        try {
          await this.close(opened, this.entries.size ? previous.document_id : undefined);
        } catch {
          /* A failed native operation can already have closed its temporary tab. */
        }
      }
      if (this.entries.size) {
        try {
          await this.activate(previous.document_id);
        } catch {
          /* Keep original failure. */
        }
      }
      throw error;
    }
  }
}
