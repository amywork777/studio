import type { Bridge } from "../../editor/src/bridge";
import type { CompactWorkspace } from "./compactWorkspaces";
import type { Landing } from "./landing";

interface Drawing {
  name: string;
}

interface WorkspaceState {
  /** The workspace an agent last asked to show. */
  show?: { id: number; workspace: CompactWorkspace; drawing?: string } | null;
  revision: string | null;
  sourceMatches: boolean;
  workspace: { drawings?: Drawing[]; assembly?: Record<string, unknown> } | null;
}

const sheets = (drawings: Drawing[]) =>
  new Map(drawings.map((drawing) => [drawing.name, JSON.stringify(drawing)]));

/** Project metadata has a CAS token separate from the source's geometry revision. */
export class Workspace {
  private state: WorkspaceState | undefined;
  private saved = "[]";
  private shown = new Set<number>();
  /** The sheets the person has seen or made. An agent's stay out until they are shown. */
  private known: Map<string, string> | undefined;
  constructor(private bridge: Bridge) {}

  checkpoint() {
    return { state: this.state, saved: this.saved };
  }
  resume(value: ReturnType<Workspace["checkpoint"]>) {
    this.state = value.state;
    this.saved = value.saved;
  }
  identity() {
    return this.state?.revision ?? "";
  }

  reset() {
    this.state = undefined;
    this.saved = "[]";
    this.known = undefined;
  }

  /** What an agent left to show in this document: a sheet it made or changed, else what it asked for. */
  async agentWork(): Promise<Landing | undefined> {
    const latest = await this.bridge.call<WorkspaceState>("editor_workspace_state");
    const drawings = latest.workspace?.drawings ?? [];
    const known = this.known ?? new Map<string, string>();
    const drawing =
      drawings.findLast(({ name }) => !known.has(name)) ??
      drawings.findLast((sheet) => known.get(sheet.name) !== JSON.stringify(sheet));
    this.known = sheets(drawings);
    const asked = this.asked(latest);
    return drawing ? { workspace: "drawing", drawing: drawing.name } : asked;
  }

  /** The agent's ask to show a workspace, once. */
  asked(state = this.state): Landing | undefined {
    const show = state?.show;
    if (!show || this.shown.has(show.id)) return;
    this.shown.add(show.id);
    return { workspace: show.workspace, ...(show.drawing ? { drawing: show.drawing } : {}) };
  }

  drawings() {
    return this.state?.workspace?.drawings?.map((drawing) => drawing.name) ?? [];
  }

  async restore(text: string): Promise<string> {
    this.state = await this.bridge.call<WorkspaceState>("editor_workspace_state");
    const design = JSON.parse(text);
    // Drawing definitions refer to the regenerated source model, not cached solid geometry.
    const drawings = this.state.workspace?.drawings ?? [];
    this.saved = JSON.stringify(drawings);
    this.known ??= sheets(drawings);
    if (drawings.length) design.drawings = drawings;
    return JSON.stringify(design);
  }

  async save(text: string, sourceChanged = false): Promise<void> {
    if (!this.state) return;
    const drawings = JSON.parse(text).drawings ?? [];
    if (!drawings.length && !this.state.workspace) return;
    const serialized = JSON.stringify(drawings);
    if (serialized === this.saved && !sourceChanged) return;
    if (sourceChanged && this.state.workspace?.assembly) return;
    this.state = await this.bridge.call<WorkspaceState>("editor_workspace_save", {
      revision: this.state.revision,
      workspace: { ...this.state.workspace, drawings },
    });
    this.saved = serialized;
    this.known = sheets(drawings);
  }
}
