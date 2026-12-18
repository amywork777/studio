import type { PluginViewTarget } from "../../plugins/PluginViewFrame";

export function isScriptSource(source: string): boolean {
  const path = source.split("#", 1)[0]?.trim() ?? "";
  const filename = path.split(/[\\/]/).at(-1);
  return !!filename && (!filename.includes(".") || /\.(py|step|stp|xbf)$/i.test(filename));
}

/** Source is a path or model id in cad_open/cad_show's declared input schema. */
export function initialScriptSource(target: PluginViewTarget): string | null {
  if (target.tool !== "cad_open" && target.tool !== "cad_show") return null;
  const source = target.arguments.source;
  return typeof source === "string" && isScriptSource(source) ? source : null;
}

export function scriptOwner(target: PluginViewTarget): string {
  return JSON.stringify([
    target.environmentId,
    target.threadId,
    target.pluginId,
    target.server,
    target.tool,
    target.file,
    target.workspace,
    target.arguments,
  ]);
}
