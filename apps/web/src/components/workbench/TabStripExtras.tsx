import type { EnvironmentId } from "@t3tools/contracts";
import { ChevronDown, X, PanelLeft } from "lucide-react";
import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useState,
} from "react";

import { useTabLayout } from "./tabLayout";
import { useGT } from "gt-react";
import { cn } from "~/lib/utils";
import { observeResize } from "~/lib/observeResize";
import type { RightPanelSurface } from "~/rightPanelStore";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { useOpenWorkspaceStore } from "./openWorkspace";
import { surfaceFile } from "./sameFile";
import { isEngineeringInterface } from "./studioInterface";
import { hiddenTabs, PREVIEWABLE } from "./tabOverflow";
import { usePictures } from "./usePictures";

/** A tab's file as a picture, inside its hover card: drawn only while the card is open. */
function TabPicture(props: { readonly environmentId: EnvironmentId; readonly file: string }) {
  const folder = useOpenWorkspaceStore((state) => state.workspace?.folder ?? "");
  const pictures = usePictures({
    environmentId: props.environmentId,
    cwd: folder,
    paths: folder === "" ? [] : [props.file],
  });
  const url = pictures.get(props.file);
  return url === undefined ? null : (
    <img
      src={url}
      alt=""
      className="mb-1.5 aspect-[4/3] w-40 rounded-sm bg-background object-contain"
    />
  );
}

/**
 * Studio: a tab's hover card, its whole name and, for a model, a picture of it, where T3's tab
 * shows its title alone.
 */
export function TabHoverCard(props: {
  readonly surface: RightPanelSurface;
  readonly environmentId: EnvironmentId | null;
  readonly children: ReactNode;
}) {
  const file = isEngineeringInterface() ? surfaceFile(props.surface) : null;
  return (
    <span className="flex flex-col">
      {file !== null && props.environmentId !== null && PREVIEWABLE.test(file) ? (
        <TabPicture environmentId={props.environmentId} file={file} />
      ) : null}
      <span>{props.children}</span>
    </span>
  );
}

/**
 * Studio's all-tabs menu counts tabs out of sight, including those cut by an edge.
 */
export function TabOverflowMenu(props: {
  readonly list: RefObject<HTMLElement | null>;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly titleOf: (surface: RightPanelSurface) => string;
  readonly onActivate: (surface: RightPanelSurface) => void;
  readonly onClose: (surface: RightPanelSurface) => void;
  readonly onContextMenu: (event: ReactMouseEvent, surface: RightPanelSurface) => void;
}) {
  const gt = useGT();
  const { list, surfaces } = props;
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState<ReadonlyArray<string>>([]);
  const ids = surfaces.map((surface) => surface.id).join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures which tabs the scrolled strip hides, on scroll and resize
  useEffect(() => {
    const root = list.current;
    const viewport = root?.querySelector<HTMLElement>("[data-slot='scroll-area-viewport']") ?? root;
    // Measured again whenever the tabs change.
    if (!root || !viewport || ids === "") return;
    const measure = () => {
      const view = viewport.getBoundingClientRect();
      const tabs = [...root.querySelectorAll<HTMLElement>("[data-tab-surface]")].map((tab) => {
        const box = tab.getBoundingClientRect();
        return { id: tab.dataset.tabSurface ?? "", left: box.left, right: box.right };
      });
      const next = hiddenTabs(tabs, view);
      setHidden((current) => (current.join("\n") === next.join("\n") ? current : next));
    };
    measure();
    viewport.addEventListener("scroll", measure, { passive: true });
    // A button that joins the toolbar narrows the strip, over the close of the tab in front.
    const stopResize = observeResize(viewport, () => {
      viewport
        .querySelector("[data-active-tab='true']")
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
      measure();
    });
    return () => {
      viewport.removeEventListener("scroll", measure);
      stopResize();
    };
  }, [list, ids]);
  const out = surfaces.filter((surface) => hidden.includes(surface.id));

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={
          <Button
            size="xs"
            variant="ghost-muted"
            className="shrink-0"
            aria-label={
              out.length ? gt("{count} more tabs", { count: out.length }) : gt("All tabs")
            }
            data-tab-overflow=""
          />
        }
      >
        {/* Reserve both labels so the hidden count cannot resize the strip it measures. */}
        <span className="grid tabular-nums">
          <span className="invisible col-start-1 row-start-1" aria-hidden="true">
            {gt("All tabs")}
          </span>
          <span className="invisible col-start-1 row-start-1" aria-hidden="true">
            {gt("{count} more", { count: surfaces.length })}
          </span>
          <span className="col-start-1 row-start-1">
            {out.length ? gt("{count} more", { count: out.length }) : gt("All tabs")}
          </span>
        </span>
        <ChevronDown className="size-3" aria-hidden="true" />
      </MenuTrigger>
      <MenuPopup align="end" side="bottom" sideOffset={6}>
        {surfaces.map((surface) => (
          <div
            key={surface.id}
            className="flex items-center"
            onContextMenu={(event) => {
              setOpen(false);
              props.onContextMenu(event, surface);
            }}
          >
            <MenuItem className="flex-1" onClick={() => props.onActivate(surface)}>
              {props.titleOf(surface)}
            </MenuItem>
            <MenuItem
              aria-label={gt("Close {title}", { title: props.titleOf(surface) })}
              closeOnClick={false}
              onClick={() => props.onClose(surface)}
            >
              <X aria-hidden="true" />
            </MenuItem>
          </div>
        ))}
      </MenuPopup>
    </Menu>
  );
}

export function TabLayoutToggle() {
  const { vertical, toggle } = useTabLayout();
  const gt = useGT();
  const label = vertical ? gt("Turn off vertical tabs") : gt("Turn on vertical tabs");
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant={vertical ? "default" : "ghost-muted"}
            aria-label={label}
            aria-pressed={vertical}
            onClick={toggle}
          />
        }
      >
        <PanelLeft />
      </TooltipTrigger>
      <TooltipPopup side="bottom">{label}</TooltipPopup>
    </Tooltip>
  );
}

export function VerticalTabs(props: {
  readonly surfaces: readonly RightPanelSurface[];
  readonly activeId: string | null;
  readonly titleOf: (surface: RightPanelSurface) => string;
  readonly onActivate: (surface: RightPanelSurface) => void;
  readonly onClose: (surface: RightPanelSurface) => void;
  readonly onContextMenu: (event: ReactMouseEvent, surface: RightPanelSurface) => void;
}) {
  const gt = useGT();
  return (
    <nav
      aria-label={gt("Open tabs")}
      className="w-52 max-w-1/3 shrink-0 overflow-y-auto border-r border-border p-1"
      data-vertical-tabs=""
    >
      <div
        role="tablist"
        aria-label={gt("Open tabs")}
        aria-orientation="vertical"
        onKeyDown={(event) => {
          const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
          const index = tabs.indexOf(document.activeElement as HTMLButtonElement);
          if (index < 0) return;
          const next =
            event.key === "ArrowDown"
              ? (index + 1) % tabs.length
              : event.key === "ArrowUp"
                ? (index + tabs.length - 1) % tabs.length
                : event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? tabs.length - 1
                    : null;
          if (next !== null) {
            event.preventDefault();
            tabs[next]?.focus();
          }
        }}
      >
        {props.surfaces.map((surface) => (
          <div
            key={surface.id}
            className="group/tab flex items-center gap-1 rounded-md hover:bg-accent"
            onContextMenu={(event) => props.onContextMenu(event, surface)}
          >
            <button
              type="button"
              role="tab"
              aria-selected={surface.id === props.activeId}
              tabIndex={
                surface.id === props.activeId ||
                (surface === props.surfaces[0] &&
                  !props.surfaces.some((item) => item.id === props.activeId))
                  ? 0
                  : -1
              }
              className="min-w-0 flex-1 truncate rounded-md px-2 py-2 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-selected:bg-accent"
              onClick={() => props.onActivate(surface)}
              onKeyDown={(event) => {
                if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                  event.preventDefault();
                  const box = event.currentTarget.getBoundingClientRect();
                  event.currentTarget.dispatchEvent(
                    new MouseEvent("contextmenu", {
                      bubbles: true,
                      clientX: box.left,
                      clientY: box.bottom,
                    }),
                  );
                }
              }}
            >
              {props.titleOf(surface)}
            </button>
            <button
              type="button"
              aria-label={gt("Close {title}", { title: props.titleOf(surface) })}
              className={cn(
                "shrink-0 rounded p-1 group-hover/tab:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                surface.id === props.activeId ? "opacity-100" : "opacity-0",
              )}
              onClick={() => props.onClose(surface)}
            >
              <X className="size-3" />
            </button>
          </div>
        ))}
      </div>
    </nav>
  );
}
