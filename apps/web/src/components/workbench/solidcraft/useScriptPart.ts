import { queueNativeEdit } from "./agentContext";
import { useEffect, useState } from "react";
import { pluginEnvironment } from "~/state/plugins";
import { useAtomCommand } from "~/state/use-atom-command";
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";
import { TEXT_TO_CAD } from "../library/skillAvailability";
import { cadHttpArguments, readTunnelJson } from "../partContext";
import { modelsChanged } from "../useFolderModels";
import { useViewerEditState } from "../viewerEditState";
import { initialScriptSource, scriptOwner } from "./editorTarget";
import { ScriptPart, type PartPort } from "./scriptPart";

export function useScriptPart(
  target: PluginViewTarget,
  key: string | undefined,
  manual: boolean,
  note: ((text: string) => void) | undefined,
  connected = true,
  generation = 0,
) {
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
  const request = useAtomCommand(pluginEnvironment.request, { reportFailure: false });
  const { environmentId, threadId, pluginId, server } = target;
  const intent = manual && !!note && pluginId === TEXT_TO_CAD;
  const model = observed?.owner === owner ? observed.model : initialScriptSource(target);
  const file = intent && (initialScriptSource(target) !== null || editable === true) ? model : null;
  const setModel = (model: string | null) => setObserved({ owner, model });
  const resolved = loaded?.owner === owner && loaded.file === file ? loaded : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds the editor to the document actually shown in this frame, including cad_show switches
  useEffect(() => {
    if (!file || !note || !connected) return;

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
      note: (text) => queueNativeEdit(environmentId, threadId, text),
      built: modelsChanged,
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
  }, [environmentId, threadId, pluginId, server, owner, file, note, request, connected]);
  return {
    part: resolved?.part ?? null,
    pending: intent && (file ? resolved === null : editable === undefined),
    owner,
    setModel,
  };
}
