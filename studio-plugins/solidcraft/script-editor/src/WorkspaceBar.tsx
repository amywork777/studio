import { ChevronDown } from "lucide-react";
import { compactWorkspaces, mainWorkspaces, type CompactWorkspace } from "./compactWorkspaces";

const more = (Object.keys(compactWorkspaces) as CompactWorkspace[]).filter(
  (name) => !mainWorkspaces.includes(name),
);

export function WorkspaceBar({
  current,
  because,
  aside,
  tolerances,
  disabled,
  choose,
}: {
  current: CompactWorkspace;
  because: string | undefined;
  /** What this canvas can't show of the script. */
  aside: string | undefined;
  /** Whether the script's tolerances are over the model; absent when it has none. */
  tolerances: { shown: boolean; toggle: () => void } | undefined;
  disabled: boolean;
  choose: (workspace: CompactWorkspace) => void;
}) {
  const special = !mainWorkspaces.includes(current);
  return (
    <nav className="workspace-bar" aria-label="Workspace">
      {mainWorkspaces.map((name) => (
        <button
          type="button"
          key={name}
          className="workspace-pill"
          aria-pressed={name === current}
          disabled={disabled}
          onClick={() => choose(name)}
        >
          {compactWorkspaces[name].label}
        </button>
      ))}
      <details
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }}
      >
        <summary
          className="workspace-pill"
          aria-label="More workspaces"
          data-active={special || undefined}
        >
          {special ? compactWorkspaces[current].label : "More"} <ChevronDown />
        </summary>
        <div className="workspace-menu">
          {more.map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={name === current}
              disabled={disabled}
              onClick={(event) => {
                event.currentTarget.closest("details")!.open = false;
                choose(name);
              }}
            >
              {compactWorkspaces[name].label}
            </button>
          ))}
        </div>
      </details>
      <span className="workspace-end">
        {tolerances && (
          <button
            type="button"
            className="workspace-pill"
            aria-pressed={tolerances.shown}
            onClick={tolerances.toggle}
          >
            Tolerances
          </button>
        )}
        {aside && (
          <span className="workspace-because">
            <span>{aside}</span>
          </span>
        )}
        {!aside && because && (
          <span className="workspace-because">
            <span>{because}</span>
            <button type="button" disabled={disabled} onClick={() => choose("part")}>
              Back to {compactWorkspaces.part.label}
            </button>
          </span>
        )}
      </span>
    </nav>
  );
}
