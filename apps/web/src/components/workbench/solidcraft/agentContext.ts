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

const flushers = new Map<string, Set<() => Promise<void>>>();
export function registerNativeEditFlush(
  environment: string,
  thread: string,
  flush: () => Promise<void>,
) {
  const scope = key(environment, thread);
  const entries = flushers.get(scope) ?? new Set();
  entries.add(flush);
  flushers.set(scope, entries);
  return () => {
    entries.delete(flush);
    if (!entries.size) flushers.delete(scope);
  };
}
export async function flushNativeEdits(environment: string, thread: string) {
  await Promise.all([...(flushers.get(key(environment, thread)) ?? [])].map((flush) => flush()));
}
