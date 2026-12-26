import { expect, it } from "vite-plus/test";
import { NativeSessions, type NativeSessionSnapshot } from "./nativeSessions";

class Kernel {
  docs = new Map([["blank", { revision: 0, text: "{}", saved: 0 }]]);
  active = "blank";
  imports = 0;
  sequence = 0;
  failImport = false;
  afterImport: (() => void) | undefined;
  async request<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const doc = () => this.docs.get(this.active)!;
    let result: unknown = {};
    if (method === "engine.execute") {
      const args = params.params as Record<string, unknown>;
      if (params.command === "file.new") {
        expect(args.new_tab).toBe(true);
        this.active = `blank-${++this.sequence}`;
        this.docs.set(this.active, { revision: 0, text: "{}", saved: 0 });
      } else {
        expect(params.command).toBe("document.activate");
        if (!this.docs.has(String(args.document_id))) throw new Error("missing native document");
        this.active = String(args.document_id);
      }
    } else if (method === "document.revision")
      result = { document_id: this.active, revision: doc().revision };
    else if (method === "document.import") {
      if (this.failImport) throw new Error("bad import");
      this.imports++;
      this.docs.delete(this.active);
      this.active = `doc-${++this.sequence}`;
      this.docs.set(this.active, { revision: 1, text: String(params.text), saved: 1 });
      this.afterImport?.();
      result = { errors: 0 };
    } else if (method === "document.export")
      result = { document_id: this.active, revision: doc().revision, text: doc().text };
    else if (method === "document.saved") {
      if (params.revision !== doc().revision) throw new Error("changed before save");
      doc().saved = doc().revision;
    } else if (method === "document.close") {
      expect(params.document_id).toBe(this.active);
      if (doc().saved !== doc().revision && !params.discard) throw new Error("dirty document");
      this.docs.delete(this.active);
      this.active = String(params.then_activate ?? this.docs.keys().next().value ?? "blank");
    } else throw new Error(method);
    return result as T;
  }
}
const source = (path: string, hash = "first"): NativeSessionSnapshot => ({
  path,
  sourceFiles: { [path + ".py"]: hash },
  revision: 1,
  design: JSON.stringify({ name: path }),
  name: path,
});
function setup(limit = 3) {
  const kernel = new Kernel();
  return {
    kernel,
    cache: new NativeSessions<NativeSessionSnapshot, { drawings: number }>(kernel, limit),
  };
}
const workspace = { drawings: 0 };

it("activates evaluated A/B/A sessions without reimport and retains baseline/workspace", async () => {
  const { kernel, cache } = setup();
  const a = await cache.load("thread-a", source("a"), workspace, "w1", () => true);
  await cache.load("thread-b", source("b"), { drawings: 2 }, "w2", () => true);
  const again = await cache.load("thread-a", source("a"), workspace, "w1", () => true);
  expect(again).toEqual({ ...a, hit: true });
  expect(kernel.active).toBe(a.baseline.document_id);
  expect(kernel.imports).toBe(2);
});
it("invalidates background edits even when a replacement ScriptPart reuses revision one", async () => {
  const { kernel, cache } = setup();
  await cache.load("thread", source("a"), workspace, "w", () => true);
  const next = await cache.load("thread", source("a", "agent-edit"), workspace, "w", () => true);
  expect(next.hit).toBe(false);
  expect(kernel.docs.size).toBe(1);
  expect(kernel.imports).toBe(2);
});
it("replaces an edit the script never got only when the person reloads", async () => {
  const { kernel, cache } = setup();
  await cache.load("thread", source("a"), workspace, "w", () => true);
  kernel.docs.get(kernel.active)!.revision++;
  await expect(
    cache.load("thread", source("a", "agent-edit"), workspace, "w", () => true),
  ).rejects.toThrow("dirty");
  await cache.load("thread", source("a", "agent-edit"), workspace, "w", () => true, true);
  expect(kernel.docs.size).toBe(1);
});
it("lets a model go once the script has its edits, and never shows it for the files it came from", async () => {
  const { kernel, cache } = setup();
  const first = await cache.load("thread", source("a"), workspace, "w", () => true);
  const revision = ++kernel.docs.get(kernel.active)!.revision;
  await cache.supersede({ ...first.baseline, revision });
  const next = await cache.load("thread", source("a"), workspace, "w", () => true);
  expect(next.hit).toBe(false);
  expect(kernel.docs.size).toBe(1);
});
it("does not reuse sessions across scope or changed workspace CAS token", async () => {
  const { kernel, cache } = setup();
  await cache.load("env-a", source("a"), workspace, "one", () => true);
  await cache.load("env-b", source("a"), workspace, "one", () => true);
  await cache.load("env-b", source("a"), workspace, "two", () => true);
  expect(kernel.imports).toBe(3);
  expect(kernel.docs.size).toBe(2);
});
it("evicts least recently activated background documents, preserving the shown document", async () => {
  const { kernel, cache } = setup(2);
  await cache.load("a", source("a"), workspace, "", () => true);
  await cache.load("b", source("b"), workspace, "", () => true);
  await cache.load("a", source("a"), workspace, "", () => true);
  await cache.load("c", source("c"), workspace, "", () => true);
  expect(cache.candidate("b")).toBeUndefined();
  expect(cache.candidate("a")).toBeDefined();
  expect(kernel.docs.size).toBe(2);
});
it("cleans failed imports and restores the prior native document", async () => {
  const { kernel, cache } = setup();
  const a = await cache.load("a", source("a"), workspace, "", () => true);
  kernel.failImport = true;
  await expect(cache.load("b", source("b"), workspace, "", () => true)).rejects.toThrow(
    "bad import",
  );
  expect(kernel.active).toBe(a.baseline.document_id);
  expect(kernel.docs.size).toBe(1);
  expect(cache.candidate("b")).toBeUndefined();
});
it("a lease changed during import cannot install its source or leak a temporary native tab", async () => {
  const { kernel, cache } = setup();
  const a = await cache.load("a", source("a"), workspace, "", () => true);
  let current = true;
  kernel.afterImport = () => {
    current = false;
  };
  await expect(cache.load("b", source("b"), workspace, "", () => current)).rejects.toThrow(
    "lease changed",
  );
  expect(kernel.active).toBe(a.baseline.document_id);
  expect(kernel.docs.size).toBe(1);
  expect(cache.candidate("b")).toBeUndefined();
});
it("acknowledged native edits update source hashes without losing the evaluated session", async () => {
  const { kernel, cache } = setup();
  const a = await cache.load("a", source("a"), workspace, "", () => true);
  const doc = kernel.docs.get(kernel.active)!;
  doc.revision++;
  doc.text = '{"humanEdit":true}';
  const baseline = { ...a.baseline, revision: doc.revision, text: doc.text };
  await cache.acknowledge(source("a", "native-edit"), baseline, workspace, "");
  expect(cache.candidate("a")?.design).toBe(doc.text);
  await cache.load("b", source("b"), workspace, "", () => true);
  expect((await cache.load("a", source("a", "native-edit"), workspace, "", () => true)).hit).toBe(
    true,
  );
  expect(kernel.imports).toBe(2);
});

it("falls back from an incompatible persistent cache to the authoritative design", async () => {
  const kernel = new Kernel();
  let attempted = 0;
  const port = {
    request: async <T>(method: string, params?: Record<string, unknown>): Promise<T> => {
      if (method === "document.snapshot.import") {
        attempted++;
        throw new Error("wrong kernel");
      }
      return kernel.request<T>(method, params);
    },
  };
  const cache = new NativeSessions(port, 3, {
    key: async () => "a".repeat(64),
    get: async (key) => ({
      format: "solidcraft-evaluated/1",
      source_key: key,
      bytes: 3,
      data: "YWJj",
    }),
    put: async () => {},
  });
  await cache.load("scope", source("a"), workspace, "cas", () => true);
  expect(attempted).toBe(1);
  expect(kernel.imports).toBe(1);
});
it("drops persistent replies when authority changes during cache lookup", async () => {
  const kernel = new Kernel();
  let current = true;
  const cache = new NativeSessions(kernel, 3, {
    key: async () => "a".repeat(64),
    get: async () => {
      current = false;
      return null;
    },
    put: async () => {},
  });
  await expect(cache.load("scope", source("a"), workspace, "cas", () => current)).rejects.toThrow(
    "lease changed",
  );
  expect(kernel.imports).toBe(0);
});

it("exports optional geometry only after the caller declares viewport readiness", async () => {
  const kernel = new Kernel();
  let calls = 0;
  let finish!: () => void;
  const exported = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const port = {
    request: async <T>(method: string, params?: Record<string, unknown>): Promise<T> => {
      if (method === "document.snapshot.export") {
        calls++;
        finish();
        return {
          format: "solidcraft-evaluated/1",
          source_key: "a".repeat(64),
          bytes: 3,
          data: "YWJj",
        } as T;
      }
      return kernel.request<T>(method, params);
    },
  };
  const cache = new NativeSessions(port, 3, {
    key: async () => "a".repeat(64),
    get: async () => null,
    put: async () => {},
  });
  await cache.load("scope", source("a"), workspace, "cas", () => true);
  expect(calls).toBe(0);
  cache.flushSnapshot(() => true);
  await exported;
  expect(calls).toBe(1);
});

it("replaces a deserialized snapshot with evaluation errors using the source design", async () => {
  const kernel = new Kernel();
  const port = {
    request: async <T>(method: string, params?: Record<string, unknown>): Promise<T> => {
      if (method === "document.snapshot.import") {
        await kernel.request("document.import", { text: "invalid cached design" });
        return { errors: 1 } as T;
      }
      return kernel.request<T>(method, params);
    },
  };
  const cache = new NativeSessions(port, 3, {
    key: async () => "a".repeat(64),
    get: async (key) => ({
      format: "solidcraft-evaluated/1",
      source_key: key,
      bytes: 3,
      data: "YWJj",
    }),
    put: async () => {},
  });
  const result = await cache.load("scope", source("a"), workspace, "cas", () => true);
  expect(result.baseline.text).toBe(source("a").design);
  expect(kernel.docs.size).toBe(1);
  expect(kernel.imports).toBe(2);
  expect(cache.persistentHits).toBe(0);
});
it("shows a held part again as it was left, giving up the room made for another", async () => {
  const { kernel, cache } = setup();
  const a = await cache.load("a", source("a"), workspace, "w", () => true);
  await cache.load("b", source("b"), workspace, "w", () => true);
  await cache.makeRoom();
  expect(kernel.docs.size).toBe(3);
  expect((await cache.resume("a"))?.baseline).toBe(a.baseline);
  expect(kernel.active).toBe(a.baseline.document_id);
  expect(kernel.docs.size).toBe(2);
  expect(await cache.resume("c")).toBeUndefined();
});
it("never resumes a document that changed after it was last read", async () => {
  const { kernel, cache } = setup();
  await cache.load("a", source("a"), workspace, "w", () => true);
  kernel.docs.get(kernel.active)!.revision++;
  expect(await cache.resume("a")).toBeUndefined();
});
it("fills the room made ahead and leaves the last part held", async () => {
  const { kernel, cache } = setup(2);
  const a = await cache.load("a", source("a"), workspace, "w", () => true);
  await cache.makeRoom();
  await cache.load("b", source("b"), workspace, "w", () => true);
  expect([...kernel.docs.keys()]).toContain(a.baseline.document_id);
  expect(kernel.docs.size).toBe(2);
});
