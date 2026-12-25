import type { PluginViewFrameProps } from "../../plugins/PluginViewFrame";

/** Names one part in one tab for SolidCraft, which keeps each one's document and view under it. */
export function nativeScope({
  contextTarget,
  target,
}: Pick<PluginViewFrameProps, "contextTarget" | "target">) {
  const { environmentId, threadId, workspace, file, arguments: args } = contextTarget ?? target;
  return JSON.stringify([environmentId, threadId, workspace, file, args]);
}
