// @effect-diagnostics globalTimers:off - The standalone plugin runs in a browser without an Effect runtime.
import type { EvaluatedSnapshot } from "../../../../apps/web/src/components/workbench/solidcraft/nativeSnapshotCache";

export interface Evaluation {
  source_key: string;
  text: string;
  name: string;
}

/** Bound to names in the runtime's own script, which it is appended to. */
const worker = `
let started;
self.addEventListener("message", async ({ data }) => {
  if (data?.module) {
    started = __wbg_init({ module_or_path: data.module }).then(() => (self.onmessage = null));
    started.catch(() => {});
  } else if (data?.request)
    try {
      await started;
      self.postMessage({ reply: studio_evaluate(data.request) });
    } catch (error) {
      self.postMessage({ error: String(error) });
    }
});
`;

/**
 * SolidCraft computes on the thread that draws. A second copy of it in a worker works a new model
 * out while the one on screen stays in use, and is let go once it has been idle for a minute.
 */
export function evaluator(glue: string, module: WebAssembly.Module) {
  let running: Worker | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let turn: Promise<unknown> = Promise.resolve();
  const stop = () => {
    running?.terminate();
    running = undefined;
  };
  const begin = () => {
    const url = URL.createObjectURL(new Blob([glue, worker], { type: "text/javascript" }));
    const started = new Worker(url, { type: "module" });
    started.addEventListener("message", () => URL.revokeObjectURL(url), { once: true });
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has no origin
    started.postMessage({ module });
    return started;
  };
  const evaluate = (request: Evaluation) =>
    new Promise<EvaluatedSnapshot>((resolve, reject) => {
      clearTimeout(idle);
      const target = (running ??= begin());
      const done = new AbortController();
      const fail = (reason: string) => {
        done.abort();
        stop();
        reject(new Error(reason));
      };
      const limit = setTimeout(() => fail("The model took too long to work out."), 120_000);
      done.signal.addEventListener("abort", () => clearTimeout(limit));
      target.addEventListener("error", (event) => fail(event.message), { signal: done.signal });
      target.addEventListener(
        "message",
        ({ data }) => {
          if (data?.error) fail(data.error);
          else if (data?.reply) {
            done.abort();
            idle = setTimeout(stop, 60_000);
            resolve(JSON.parse(data.reply));
          }
        },
        { signal: done.signal },
      );
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has no origin
      target.postMessage({ request: JSON.stringify(request) });
    });
  return (request: Evaluation) => {
    const mine = turn.then(() => evaluate(request));
    turn = mine.catch(() => {});
    return mine;
  };
}
