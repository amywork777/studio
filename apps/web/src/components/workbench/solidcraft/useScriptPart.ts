import { queueNativeEdit } from "./agentContext";
import { useEffect, useState } from "react";
import { pluginEnvironment } from "~/state/plugins";
import { useAtomCommand } from "~/state/use-atom-command";
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";
import { TEXT_TO_CAD } from "../library/skillAvailability";
import { cadHttpArguments, readTunnelJson } from "../partContext";
import { modelsChanged } from "../useFolderModels";
import { useViewerEditState } from "../viewerEditState";
import { ScriptPart, type PartPort } from "./scriptPart";

export function useScriptPart(
  target: PluginViewTarget,
  key: string | undefined,
  manual: boolean,
  note: ((text: string) => void) | undefined,
) {
  const [model, setModel] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<{ file: string; part: ScriptPart } | null>(null);
  const editable = useViewerEditState((s) => key !== undefined && s.byView[key]?.editable);
  const request = useAtomCommand(pluginEnvironment.request, { reportFailure: false });
  const { environmentId, threadId, pluginId, server } = target;
  const file = manual && editable && note && pluginId === TEXT_TO_CAD ? model : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds the editor to the document actually shown in this frame, including cad_show switches
  useEffect(() => {
    if (!file || !note) return;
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
        if (!cancelled && part) setLoaded({ file, part });
      })
      .catch(() => {
        /* A non-script document stays in its original viewer. */
      });
    return () => {
      cancelled = true;
    };
  }, [environmentId, threadId, pluginId, server, file, note, request]);
  return { part: loaded?.file === file ? loaded.part : null, setModel };
}
