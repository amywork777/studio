import { useMemo } from "react";
import {
  Box,
  ChevronDown,
  Circle,
  Clock,
  Grid2X2,
  Pencil,
  Search,
  Square,
  Triangle,
  type LucideIcon,
} from "lucide-react";
import type { CompactWorkspace } from "./compactWorkspaces";
import { compactToolbar, hasVisibleIcon } from "./compactToolSets";
import type { SolidCraft } from "./runtime";

const fallbackIcons: Record<string, LucideIcon> = {
  sketch: Pencil,
  hole: Circle,
  fillet: Square,
  chamfer: Triangle,
  pattern_rect: Grid2X2,
};

/** SolidCraft's drawings of its tools: from the last time it ran, and then its own. */
export const toolIcons: Record<"light" | "dark", Record<string, string>> = { light: {}, dark: {} };

const keepIcon = (theme: "light" | "dark", name: string, src: string) =>
  (toolIcons[theme][name] = src);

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
    return keepIcon(dark ? "dark" : "light", name, canvas.toDataURL());
  }, [app, name, dark, size]);
  const drawn = app.starting ? toolIcons[dark ? "dark" : "light"][name] : src;
  if (app.starting && !drawn) return <span className="compact-icon" />;
  return drawn ? (
    <img src={drawn} alt="" className="compact-icon" data-native-icon={name} />
  ) : (
    <Fallback className="compact-icon" aria-hidden="true" />
  );
}

export function CompactTools({
  app,
  held,
  dark,
  workspace,
  paletteVersion,
  start,
  showHistory,
  onError,
}: {
  app: SolidCraft;
  /** The part is being rebuilt: the tools keep their place and wait. */
  held: boolean;
  dark: boolean;
  workspace: CompactWorkspace;
  paletteVersion: string;
  start: (command: string) => Promise<unknown>;
  showHistory: () => Promise<unknown>;
  onError: (error: unknown) => void;
}) {
  const icon = (name: string, fallback: LucideIcon = Box) => (
    <ToolIcon key={paletteVersion} name={name} fallback={fallback} app={app} dark={dark} />
  );
  const { primary, overflow } = compactToolbar(workspace);
  return (
    <div
      className="compact-tools"
      inert={held}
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
      <details>
        <summary className="compact-tool" aria-label="More tools">
          {icon("list", ChevronDown)}
          <span>More</span>
        </summary>
        <div className="compact-tool-menu">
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
          {workspace !== "rendering" && (
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.closest("details")!.open = false;
                void showHistory().catch(onError);
              }}
            >
              {icon("timeline_1d", Clock)} History
            </button>
          )}
        </div>
      </details>
      <button
        type="button"
        className="compact-search"
        aria-label="Search commands"
        onClick={() => void start("ui.palette").catch(onError)}
      >
        {icon("zoom", Search)}
        <span>Search commands</span>
        <kbd>S</kbd>
      </button>
    </div>
  );
}

export async function panelVisibility(app: SolidCraft) {
  const { ui } = await app.request<{ ui: { showBrowser: boolean; showTimeline: boolean } }>(
    "ui.inspect",
  );
  return { showBrowser: ui.showBrowser, showTimeline: ui.showTimeline };
}
