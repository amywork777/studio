import { queueNativeEdit } from "./agentContext";
import { useEffect, useState } from "react";
import { pluginEnvironment } from "~/state/plugins";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useAtomCommand } from "~/state/use-atom-command";
import { reportPluginViewCall } from "../../plugins/pluginViewCalls";
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";
import { TEXT_TO_CAD } from "../library/skillAvailability";
import {
  cadHttpArguments,
  cadRangeArguments,
  readTunnelJson,
  readTunnelRange,
} from "../partContext";
import { modelsChanged } from "../useFolderModels";
import { notePartDocument } from "../partTabs";
import { sameFile } from "../sameFile";
import { initialScriptSource, isScriptSource, scriptOwner, showsParts } from "./editorTarget";
import { takeReading } from "./useReadAhead";
import { ScriptPart, ScriptProblem, type PartPort } from "./scriptPart";

/** A service that does not answer (starting, restarting, busy) is asked again before giving up. */
const UNANSWERED_DELAYS = [500, 1000, 2000, 4000, 8000];
/** Each unanswered ask can itself take seconds, so the whole wait is bounded too. */
const UNANSWERED_FOR = 15_000;
/** A script that does not read may be one an agent is part way through writing. */
const PROBLEM_DELAYS = [1000];
/** Studio's viewer is up by then; the part goes to SolidCraft by itself once it opens. */
const RECOVERY_DELAY = 10_000;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function useScriptPart(
  target: PluginViewTarget,
  folder: string | undefined,
  enabled: boolean,
  note: ((text: string) => void) | undefined,
  connected = true,
  generation = 0,
  capability: string | null = null,
  front = true,
) {
  const getCapability = useStableCallback(() => capability);
  const isFront = useStableCallback(() => front);
  const owner = JSON.stringify([scriptOwner(target), generation]);
  const [observed, setObserved] = useState<{ owner: string; model: string | null } | null>(null);
  const [loaded, setLoaded] = useState<{
    owner: string;
    file: string;
    part: ScriptPart | null;
    problem: string | null;
  } | null>(null);
  const [retries, setRetries] = useState(0);
  const exportModel = useStableCallback(
    useAtomCommand(pluginEnvironment.exportModel, { reportFailure: false }),
  );
  const request = useStableCallback(
    useAtomCommand(pluginEnvironment.request, { reportFailure: false }),
  );
  const { environmentId, threadId, pluginId, server } = target;
  const hasNote = !!note;
  const intent = enabled && hasNote && pluginId === TEXT_TO_CAD && showsParts(target);
  const initial = initialScriptSource(target, folder);
  const shown = observed?.owner === owner ? observed.model : initial;
  // Studio's viewer names the file it was given in its own words: that is no other part.
  const model = initial !== null && shown !== null && sameFile(shown, initial) ? initial : shown;
  const file = intent && model && isScriptSource(model) ? model : null;
  const setModel = (model: string | null) => setObserved({ owner, model });
  const resolved = loaded?.owner === owner && loaded.file === file ? loaded : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds the editor to the document actually shown in this frame, including cad_show switches
  useEffect(() => {
    if (!file || !hasNote || !connected) return;

    let cancelled = false;
    const call = async (host: string, name: string, args: Record<string, unknown>) => {
      const reply = await request({
        environmentId,
        input: {
          // SolidCraft's service reads a part by its document, whichever chat it is open in. One of
          // them for the app is ready before a part is; one for each chat would start cold.
          threadId: host === "solidcraft" ? null : threadId,
          pluginId,
          server: host,
          method: "tools/call",
          params: { name, arguments: args },
        },
      });
      if (reply._tag !== "Success") throw new Error("Studio could not reach the part editor.");
      return reply.value.result;
    };
    const port: PartPort = {
      post: async (url, body) =>
        readTunnelJson(await call(server, "cad_http", cadHttpArguments(url, body))),
      read: async (url, from) =>
        readTunnelRange(await call(server, "cad_http", cadRangeArguments(url, from))),
      solid: async (name, args) => {
        const reply = (await call("solidcraft", name, args)) as {
          isError?: boolean;
          content?: { text?: string }[];
          structuredContent?: Awaited<ReturnType<PartPort["solid"]>>;
        };
        if (!reply.structuredContent || reply.isError)
          throw new Error(reply.content?.[0]?.text || "Could not load SolidCraft.");
        return reply.structuredContent;
      },
      note: (text) => {
        if (threadId !== null) queueNativeEdit(environmentId, threadId, text);
      },
      built: modelsChanged,
      exports: async (document, files) => {
        const reply = (await call("solidcraft", "part_export_targets", { document, files })) as {
          isError?: boolean;
          content?: { text?: string }[];
          structuredContent?: { cwd: string; source: string; destinations: string[] };
        };
        if (reply.isError || !reply.structuredContent)
          throw new Error(reply.content?.[0]?.text || "Could not locate generated exports.");
        if (!reply.structuredContent.destinations.length) return;
        const exported = await exportModel({ environmentId, input: reply.structuredContent });
        if (exported._tag !== "Success")
          throw new Error("Could not refresh generated STEP/STL/3MF files.");
        // Do not publish files paired with a source revision edited during the CLI export.
        const verified = (await call("solidcraft", "part_export_targets", { document, files })) as {
          isError?: boolean;
        };
        if (verified.isError) throw new Error("The source changed during export.");
      },
      sync: async (payload, capture = false) => {
        const app = getCapability();
        if (!app) throw new Error("Studio is still connecting to the CAD service.");
        const name = capture ? "cad_capture_reply" : "cad_sync";
        const result = (await call(server, name, { ...payload, app })) as {
          isError?: boolean;
          content?: { text?: string }[];
          structuredContent?: Record<string, unknown>;
        };
        // Capability stays inside the transport; observers only receive native view context.
        reportPluginViewCall({
          environmentId,
          threadId,
          pluginId,
          server,
          name,
          front: isFront(),
          arguments: payload,
          result,
        });
        if (result.isError)
          throw new Error(result.content?.[0]?.text || "CAD synchronization failed.");
        return result.structuredContent ?? {};
      },
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const asked = Date.now();
    const open = async (tries: number) => {
      try {
        const part = await ScriptPart.open(file, port, takeReading(environmentId, file));
        if (cancelled) return;
        // One part, one tab: its STEP and its document are the same part to whatever opens it next.
        if (part) {
          const step = part.script.replace(/\.py$/i, ".step");
          for (const name of new Set([step, file]))
            if (/\.(?:step|stp|xbf)$/i.test(name)) notePartDocument(name, part.document);
        }
        setLoaded({ owner, file, part, problem: null });
      } catch (error) {
        if (cancelled) return;
        const delays = error instanceof ScriptProblem ? PROBLEM_DELAYS : UNANSWERED_DELAYS;
        const delay = Date.now() - asked < UNANSWERED_FOR ? delays[tries] : undefined;
        if (delay === undefined)
          setLoaded({ owner, file, part: null, problem: errorMessage(error) });
        timer = setTimeout(() => void open(tries + 1), delay ?? RECOVERY_DELAY);
      }
    };
    void open(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    environmentId,
    threadId,
    pluginId,
    server,
    owner,
    file,
    hasNote,
    getCapability,
    isFront,
    request,
    connected,
    exportModel,
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Bumped by "Try again" to ask at once.
    retries,
  ]);
  return {
    part: resolved?.part ?? null,
    pending: file !== null && resolved === null,
    /** A part SolidCraft should show: false for a file found to have no script. */
    scripted: file !== null && (resolved === null || !!resolved.part || resolved.problem !== null),
    /** Why a part with a script did not open. Null for a file that has none: it is a viewer's. */
    problem: resolved?.problem ?? null,
    retry: () => {
      setLoaded(null);
      setRetries((count) => count + 1);
    },
    owner,
    setModel,
  };
}
