import { isAbsolutePath } from "@t3tools/shared/path";
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";
import { normalPath } from "../sameFile";

export function isScriptSource(source: string): boolean {
  const path = source.split("#", 1)[0]?.trim() ?? "";
  const filename = path.split(/[\\/]/).at(-1);
  return !!filename && (!filename.includes(".") || /\.(py|step|stp|xbf)$/i.test(filename));
}

const VIEW_TOOLS = new Set(["cad_open", "cad_show", "cad_file"]);
export const showsParts = (target: PluginViewTarget) => VIEW_TOOLS.has(target.tool);

/**
 * The part a tab opens, known before any viewer is up: `cad_open` and `cad_show` name it in
 * `source`, a file's own tab (`cad_file`) in `file`. The edit service takes whole paths only, so
 * one written in the project's folder is given in full.
 */
export function initialScriptSource(target: PluginViewTarget, folder?: string): string | null {
  if (!showsParts(target)) return null;
  const source = target.tool === "cad_file" ? target.file : target.arguments.source;
  if (typeof source !== "string" || !isScriptSource(source)) return null;
  const root = target.workspace ?? folder;
  const named = /[\\/.]/.test(source);
  if (!named || isAbsolutePath(source) || root === undefined) return source;
  return `${root.replace(/[\\/]+$/, "")}/${normalPath(source)}`;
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
