import { useMemo } from "react";
import {
  Box,
  ChevronDown,
  Circle,
  Clock,
  Folder,
  Grid2X2,
  Pencil,
  Ruler,
  Search,
  Square,
  Triangle,
  type LucideIcon,
} from "lucide-react";
import { compactWorkspaces, type CompactWorkspace } from "./compactWorkspaces";
import { compactToolbar, hasVisibleIcon } from "./compactToolSets";
import type { SolidCraft } from "./runtime";

const fallbackIcons: Record<string, LucideIcon> = {
  sketch: Pencil,
  hole: Circle,
  fillet: Square,
  chamfer: Triangle,
  pattern_rect: Grid2X2,
  measure: Ruler,
};

function ToolIcon({
  name,
  fallback: Fallback,
  app,
  dark,
}: {
  name: string;
  fallback: LucideIcon;
  app: SolidCraft;
  dark: boolean;
}) {
  const size = Math.min(96, Math.max(24, Math.round(24 * window.devicePixelRatio)));
  const src = useMemo(() => {
    const rgba = app.toolbarIcon?.(name, dark, size);
    if (!hasVisibleIcon(rgba, size)) return;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.putImageData(new ImageData(new Uint8ClampedArray(rgba), size, size), 0, 0);
    return canvas.toDataURL();
  }, [app, name, dark, size]);
  return src ? (
    <img src={src} alt="" className="compact-icon" data-native-icon={name} />
  ) : (
    <Fallback className="compact-icon" aria-hidden="true" />
  );
}

export function CompactTools({
  app,
  dark,
  workspace,
  switchWorkspace,
  paletteVersion,
  start,
  showPreview,
  showPanel,
  onError,
}: {
  app: SolidCraft;
  dark: boolean;
  workspace: CompactWorkspace;
  switchWorkspace: (workspace: CompactWorkspace) => Promise<unknown>;
  paletteVersion: string;
  start: (command: string) => Promise<unknown>;
  showPreview: () => Promise<unknown>;
  showPanel: (panel: "showBrowser" | "showTimeline") => Promise<unknown>;
  onError: (error: unknown) => void;
}) {
  const icon = (name: string, fallback: LucideIcon = Box) => (
    <ToolIcon key={paletteVersion} name={name} fallback={fallback} app={app} dark={dark} />
  );
  const { primary, overflow } = compactToolbar(workspace);
  const rendering = workspace === "rendering";
  return (
    <div
      className="compact-tools"
      data-workspace={workspace}
      role="group"
      aria-label="Common SolidCraft tools"
    >
      {primary.map(([label, command, artwork]) => (
        <button
          type="button"
          className="compact-tool"
          aria-label={label}
          key={command}
          onClick={() => void start(command).catch(onError)}
        >
          {icon(artwork, fallbackIcons[artwork])}
          <span>{label}</span>
        </button>
      ))}
      {rendering ? (
        <button
          type="button"
          className="compact-tool"
          onClick={() => void showPreview().catch(onError)}
        >
          {icon("render_scene", Box)}
          <span>Preview</span>
        </button>
      ) : (
        <button
          type="button"
          className="compact-tool"
          aria-label="Feature tree"
          onClick={() => void showPanel("showBrowser").catch(onError)}
        >
          {icon("folder", Folder)}
          <span>Tree</span>
        </button>
      )}
      <details>
        <summary className="compact-tool" aria-label="More tools">
          {icon("list", ChevronDown)}
          <span>More</span>
        </summary>
        <div className="compact-tool-menu">
          <label>
            Workspace
            <select
              aria-label="Workspace"
              value={workspace}
              onChange={(event) => {
                const value = event.currentTarget.value as CompactWorkspace;
                event.currentTarget.closest("details")!.open = false;
                void switchWorkspace(value).catch(onError);
              }}
            >
              {Object.entries(compactWorkspaces).map(([value, { label }]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {overflow.map(([label, command, artwork]) => (
            <button
              key={command}
              type="button"
              onClick={(event) => {
                event.currentTarget.closest("details")!.open = false;
                void start(command).catch(onError);
              }}
            >
              {icon(artwork, fallbackIcons[artwork])} {label}
            </button>
          ))}
          <button
            type="button"
            onClick={(event) => {
              event.currentTarget.closest("details")!.open = false;
              void start("ui.palette").catch(onError);
            }}
          >
            {icon("zoom", Search)} Search all tools
          </button>
          {!rendering && (
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.closest("details")!.open = false;
                void showPanel("showTimeline").catch(onError);
              }}
            >
              {icon("timeline_1d", Clock)} History
            </button>
          )}
        </div>
      </details>
    </div>
  );
}

export async function panelVisibility(app: SolidCraft) {
  const { ui } = await app.request<{ ui: { showBrowser: boolean; showTimeline: boolean } }>(
    "ui.inspect",
  );
  return { showBrowser: ui.showBrowser, showTimeline: ui.showTimeline };
}
