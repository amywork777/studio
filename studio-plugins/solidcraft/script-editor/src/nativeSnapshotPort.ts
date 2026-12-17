// @effect-diagnostics globalTimers:off - The standalone iframe bounds optional cache replies without an Effect runtime.
import {
  type EvaluatedSnapshot,
  nativeSnapshotKey,
  validSnapshot,
} from "../../../../apps/web/src/components/workbench/solidcraft/nativeSnapshotCache";
import type { NativeSessionSnapshot } from "../../../../apps/web/src/components/workbench/solidcraft/nativeSessions";

let sequence = 0;
export function persistentSnapshots(getLease: () => number | undefined) {
  function request(key: string, snapshot?: EvaluatedSnapshot): Promise<EvaluatedSnapshot | null> {
    const lease = getLease();
    if (lease === undefined) return Promise.resolve(null);
    const id = `${lease}:${++sequence}`;
    return new Promise((resolve) => {
      const finish = (value: EvaluatedSnapshot | null) => {
        clearTimeout(timer);
        window.removeEventListener("message", receive);
        resolve(getLease() === lease ? value : null);
      };
      const receive = (event: MessageEvent) => {
        if (
          event.source !== window.parent ||
          event.data?.studioNativeSnapshotReply !== id ||
          event.data.lease !== lease
        )
          return;
        finish(validSnapshot(key, event.data.value) ? event.data.value : null);
      };
      const timer = setTimeout(() => finish(null), 1500);
      window.addEventListener("message", receive);
      window.parent.postMessage(
        { studioNativeSnapshot: true, id, lease, key, ...(snapshot ? { snapshot } : {}) },
        "*",
      );
    });
  }
  return {
    async key(scope: string, snapshot: NativeSessionSnapshot, workspace: string) {
      const runtime = window.__solidcraftRuntimeIdentity;
      return runtime && snapshot.design
        ? nativeSnapshotKey(scope, snapshot.sourceFiles, snapshot.design, runtime, workspace)
        : null;
    },
    get: (key: string) => request(key),
    put: async (key: string, value: EvaluatedSnapshot) => {
      await request(key, value);
    },
  };
}
