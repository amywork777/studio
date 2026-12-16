// @effect-diagnostics cryptoRandomUUID:off - Browser-owned edit context uses UUIDs for locally queued message identities.
import { ComposerContextId, type OrchestrationMessageContext } from "@t3tools/contracts";

type Entry = { id: string; text: string };
const pending = new Map<string, Entry[]>();
const key = (environment: string, thread: string) => JSON.stringify([environment, thread]);
const storageKey = (scope: string) => `studio-native-edits:${scope}`;
function readPending(scope: string): Entry[] {
  if (pending.has(scope)) return pending.get(scope)!;
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(storageKey(scope)) ?? "[]");
    if (Array.isArray(value)) {
      const entries = value.filter(
        (entry): entry is Entry =>
          !!entry && typeof entry.id === "string" && typeof entry.text === "string",
      );
      pending.set(scope, entries);
      return entries;
    }
  } catch {
    /* Storage may be unavailable in a private browser or test host. */
  }
  return [];
}
function savePending(scope: string, entries: Entry[]) {
  pending.set(scope, entries);
  try {
    if (entries.length)
      globalThis.localStorage?.setItem(storageKey(scope), JSON.stringify(entries));
    else globalThis.localStorage?.removeItem(storageKey(scope));
  } catch {
    /* Keep the live queue if the browser cannot persist it. */
  }
}

export function queueNativeEdit(environment: string, thread: string, text: string) {
  const scope = key(environment, thread);
  savePending(scope, [...readPending(scope), { id: crypto.randomUUID(), text }]);
}

// Capture exactly the notes attached to this send. Later edits survive its acknowledgement.
export function captureNativeEdits(environment: string, thread: string) {
  const scope = key(environment, thread);
  const entries = [...readPending(scope)];
  const ids = new Set(entries.map((entry) => entry.id));
  return {
    attach(
      context: OrchestrationMessageContext | undefined,
    ): OrchestrationMessageContext | undefined {
      if (!entries.length) return context;
      return {
        ...context,
        version: 1,
        records: [
          ...(context?.records ?? []),
          {
            version: 1,
            kind: "studio-hand-edit",
            contextId: ComposerContextId.make(`studio_${entries[0]!.id}`),
            label: "SolidCraft edits",
            payload: { text: entries.map((entry) => entry.text).join("\n") },
          },
        ],
      };
    },
    sent() {
      const remaining = readPending(scope).filter((entry) => !ids.has(entry.id));
      savePending(scope, remaining);
    },
  };
}

type FlushOptions = { exports?: boolean };
type Flush = (options?: FlushOptions) => Promise<void>;
const flushers = new Map<string, Set<Flush>>();
const projects = new Map<Flush, string | undefined>();
export function registerNativeEditFlush(
  environment: string,
  thread: string,
  flush: Flush,
  project?: string,
) {
  const scope = key(environment, thread);
  const entries = flushers.get(scope) ?? new Set();
  entries.add(flush);
  projects.set(flush, project);
  flushers.set(scope, entries);
  return () => {
    entries.delete(flush);
    projects.delete(flush);
    if (!entries.size) flushers.delete(scope);
  };
}
export async function flushNativeEdits(environment: string, thread: string) {
  await Promise.all([...(flushers.get(key(environment, thread)) ?? [])].map((flush) => flush()));
}

/** Save native revisions and wait for their generated files before packaging/exporting. */
export async function flushNativeExports(environment: string, project: string) {
  const normalize = (path: string) => path.replace(/\\/g, "/").replace(/\/$/, "");
  const matching: Flush[] = [];
  for (const [scope, entries] of flushers) {
    if (JSON.parse(scope)[0] !== environment) continue;
    for (const flush of entries) {
      const folder = projects.get(flush);
      if (folder === undefined || normalize(folder) === normalize(project)) matching.push(flush);
    }
  }
  await Promise.all(matching.map((flush) => flush({ exports: true })));
}
