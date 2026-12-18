import { queueNativeEdit } from "./agentContext";
import { useEffect, useState } from "react";
import { pluginEnvironment } from "~/state/plugins";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useAtomCommand } from "~/state/use-atom-command";
import { reportPluginViewCall } from "../../plugins/pluginViewCalls";
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";
import { TEXT_TO_CAD } from "../library/skillAvailability";
import { cadHttpArguments, readTunnelJson } from "../partContext";
import { modelsChanged } from "../useFolderModels";
import { useViewerEditState } from "../viewerEditState";
import { initialScriptSource, isScriptSource, scriptOwner } from "./editorTarget";
import { ScriptPart, type PartPort } from "./scriptPart";

export function useScriptPart(
  target: PluginViewTarget,
  key: string | undefined,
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
  } | null>(null);
  const editable = useViewerEditState((s) =>
    key !== undefined ? s.byView[key]?.editable : undefined,
  );
  const exportModel = useStableCallback(
    useAtomCommand(pluginEnvironment.exportModel, { reportFailure: false }),
  );
  const request = useStableCallback(
    useAtomCommand(pluginEnvironment.request, { reportFailure: false }),
  );
  const { environmentId, threadId, pluginId, server } = target;
  const hasNote = !!note;
  const intent =
    enabled &&
    hasNote &&
    pluginId === TEXT_TO_CAD &&
    (target.tool === "cad_open" || target.tool === "cad_show");
  const model = observed?.owner === owner ? observed.model : initialScriptSource(target);
  const file =
    intent &&
    model &&
    isScriptSource(model) &&
    (initialScriptSource(target) !== null || editable === true)
      ? model
      : null;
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
          threadId,
          pluginId,
          server: host,
          method: "tools/call",
          params: { name, arguments: args },
        },
      });
      if (reply._tag !== "Success") throw new Error("Studio could not reach the part editor.");
      return reply.value.result;
    };
    void ScriptPart.open(file, {
      post: async (url, body) =>
        readTunnelJson(await call(server, "cad_http", cadHttpArguments(url, body))),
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
    })
      .then((part) => {
        if (!cancelled) setLoaded({ owner, file, part });
      })
      .catch(() => {
        /* The original viewer remains the fallback for documents with no readable script. */
        if (!cancelled) setLoaded({ owner, file, part: null });
      });
    return () => {
      cancelled = true;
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
  ]);
  return {
    part: resolved?.part ?? null,
    // Mesh, drawing and other read-only views may never report an edit state.
    pending: file !== null && resolved === null,
    owner,
    setModel,
  };
}
