import { useEffect, useRef, type RefObject } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { pluginEnvironment } from "~/state/plugins";
import { useAtomCommand } from "~/state/use-atom-command";
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";
import { modelsChanged } from "../useFolderModels";
import { checksChanged } from "../useProjectChecks";

const kinds = { study: "Solving", job: "Recalculating" };

interface CheckReply {
  readonly run?: string;
  readonly missing?: boolean;
  readonly running?: boolean;
  readonly seconds?: number;
  readonly error?: string;
}

/** What a run says in the viewer: its busy line, and its words with Stop or Close. */
interface Said {
  readonly running: boolean;
  readonly text?: string;
  readonly failed?: boolean;
  readonly ask?: string;
}

/** The project folder and the full paths a check runs on, or null when the view isn't of a file in it. */
function checkPlace(project: string | undefined, file: string | undefined, part: string | null) {
  if (part === null || !project || !file || !/\.glb$/i.test(file)) return null;
  const full = (path: string) => (/^([\\/]|[A-Za-z]:)/.test(path) ? path : `${project}/${path}`);
  return { project, result: full(file), part: full(part) };
}

/** Runs the viewer's Solve and Recalculate on this computer. Answers whether this view's can run. */
export function useCheckRun(
  frame: RefObject<HTMLIFrameElement | null>,
  target: PluginViewTarget,
  folder: string | undefined,
  part: string | null,
  /** Opens the view again on what the run wrote: updated in place, a result loses colours. */
  reopen: () => void,
): boolean {
  const request = useStableCallback(
    useAtomCommand(pluginEnvironment.request, { reportFailure: false }),
  );
  const run = useRef<string | null>(null);
  const place = checkPlace(folder, target.file, part);

  const call = useStableCallback(
    async (name: string, args: Record<string, unknown>): Promise<CheckReply> => {
      const reply = await request({
        environmentId: target.environmentId,
        input: {
          threadId: null,
          pluginId: target.pluginId,
          server: "solidcraft",
          method: "tools/call",
          params: { name, arguments: args },
        },
      });
      if (reply._tag !== "Success") throw new Error("Studio could not reach the check.");
      const result = reply.value.result as {
        isError?: boolean;
        content?: { text?: string }[];
        structuredContent?: CheckReply;
      };
      if (result.isError || !result.structuredContent)
        throw new Error(result.content?.[0]?.text ?? "The check could not start.");
      return result.structuredContent;
    },
  );
  const say = useStableCallback((studioViewerRunning: Said) =>
    frame.current?.contentWindow?.postMessage({ studioViewerRunning }, "*"),
  );
  const stop = useStableCallback(() => {
    const held = run.current;
    run.current = null;
    if (held) void call("check_stop", { run: held }).catch(() => undefined);
  });
  const start = useStableCallback(async (kind: keyof typeof kinds) => {
    if (place === null || run.current !== null) return;
    run.current = "";
    say({ running: true, text: `${kinds[kind]}…` });
    try {
      const begun = await call("check_start", { kind, ...place });
      if (begun.missing || !begun.run) {
        run.current = null;
        return say({ running: false, ask: kind });
      }
      // Stopped before the start was answered.
      if (run.current === null) return void (await call("check_stop", { run: begun.run }));
      const mine = (run.current = begun.run);
      while (run.current === mine) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        if (run.current !== mine) return;
        const now = await call("check_state", { run: mine });
        if (run.current !== mine) return;
        if (now.running) {
          say({ running: true, text: `${kinds[kind]}… ${now.seconds} s` });
          continue;
        }
        run.current = null;
        if (now.error) return say({ running: false, text: now.error, failed: true });
        modelsChanged();
        checksChanged(target.environmentId);
        reopen();
      }
    } catch (error) {
      run.current = null;
      say({
        running: false,
        text: error instanceof Error ? error.message : "The check could not run.",
        failed: true,
      });
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hears the viewer page's Solve, Recalculate and Stop, and stops a run whose view closes
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const wanted: unknown = event.data?.studioViewerRun;
      if (wanted === "study" || wanted === "job") void start(wanted);
      if (wanted !== "stop") return;
      stop();
      say({ running: false });
    };
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      stop();
    };
  }, [frame, start, stop, say]);

  return place !== null;
}
