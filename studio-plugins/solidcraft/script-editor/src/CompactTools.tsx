import type { SolidCraft } from "./runtime";

const commonTools = [
  ["Sketch", "sketch.create"],
  ["Extrude / Cut", "solid.extrude"],
  ["Hole", "solid.hole"],
  ["Fillet", "solid.fillet"],
] as const;

const moreTools = [
  ["Chamfer", "solid.chamfer"],
  ["Pattern", "solid.pattern.rectangular"],
  ["Measure", "inspect.measure"],
  ["Search all tools", "ui.palette"],
] as const;

export function CompactTools({
  start,
  showPanel,
  onError,
}: {
  start: (command: string) => Promise<unknown>;
  showPanel: (panel: "showBrowser" | "showTimeline") => Promise<unknown>;
  onError: (error: unknown) => void;
}) {
  return (
    <div className="compact-tools" role="group" aria-label="Common SolidCraft tools">
      {commonTools.map(([label, command]) => (
        <button type="button" key={command} onClick={() => void start(command).catch(onError)}>
          {label}
        </button>
      ))}
      <button type="button" onClick={() => void showPanel("showBrowser").catch(onError)}>
        Tree
      </button>
      <details>
        <summary>More</summary>
        <div className="compact-tool-menu">
          {moreTools.map(([label, command]) => (
            <button
              type="button"
              key={command}
              onClick={(event) => {
                event.currentTarget.closest("details")!.open = false;
                void start(command).catch(onError);
              }}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={(event) => {
              event.currentTarget.closest("details")!.open = false;
              void showPanel("showTimeline").catch(onError);
            }}
          >
            History
          </button>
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
