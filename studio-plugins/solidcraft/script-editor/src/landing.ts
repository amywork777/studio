import type { NativeBindings } from "../../../../apps/web/src/components/workbench/solidcraft/projection";
import { compactWorkspaces, type CompactWorkspace } from "./compactWorkspaces";

/** The workspace a document is for, before anyone picks one. */
export function contextWorkspace(native: NativeBindings | undefined): CompactWorkspace {
  return native?.workspace ?? (native?.assembly ? "assembly" : "part");
}

/** Why Studio opened a workspace nobody picked. Design is where every part opens, so it needs none. */
export function openedBecause(workspace: CompactWorkspace): string | undefined {
  if (workspace === "part") return;
  const { label } = compactWorkspaces[workspace];
  return workspace === "assembly"
    ? `Opened in ${label} because this is an assembly`
    : `Opened in ${label} because the part was made there`;
}

/** What an agent's turn left to show, in the document on screen. */
export interface Landing {
  readonly workspace: CompactWorkspace;
  readonly drawing?: string;
}

/**
 * Whether to go there or only say it is ready: a command or sketch under way, or a workspace the
 * person picked during the turn, is never taken from them.
 */
export function landingMove(state: {
  editing: boolean;
  chose: boolean;
  current: CompactWorkspace;
  landing: Landing;
}): "go" | "offer" | "stay" {
  if (state.landing.workspace === state.current && !state.landing.drawing) return "stay";
  return state.editing || state.chose ? "offer" : "go";
}
