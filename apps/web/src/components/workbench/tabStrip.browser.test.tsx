import "~/index.css";

import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { createRef } from "react";

import { TabOverflowMenu } from "./TabStripExtras";
import { setStudioInterface } from "./studioInterface";
import { useTabLayout } from "./tabLayout";
import themeCss from "../../../../../brand/theme.css?raw";
import type { RightPanelSurface } from "~/rightPanelStore";
import { render } from "../../../test/render";

// Studio's strip: the workbench layout and its theme (`brand/theme.css`), as the app is built.
vi.hoisted(() => {
  vi.stubEnv("VITE_APP_LAYOUT", "workbench");
  vi.stubEnv("VITE_APP_FOCUS", "hardware");
});

// Adding a file connects to the server; these tests exercise the open tabs only.
vi.mock("./NewTabButton", () => ({ NewTabButton: () => null }));

const { RightPanelTabs } = await import("../RightPanelTabs");
type Props = Parameters<typeof RightPanelTabs>[0];

const file = (name: string): RightPanelSurface => ({
  id: `file:parts/${name}`,
  kind: "file",
  relativePath: `parts/${name}`,
  revealLine: null,
  revealRequestId: 0,
});
const TABS = [file("base.py"), file("arm.py"), file("head.py"), file("led_module.py")];

function props(onActivate: Props["onActivate"]): Props {
  const noop = () => {};
  return {
    mode: "inline",
    keybindings: [],
    getShortcutContext: () => ({
      terminalFocus: false,
      terminalOpen: false,
      previewFocus: false,
      previewOpen: false,
      isWeb: true,
      isDesktop: false,
    }),
    surfaces: TABS,
    environmentId: EnvironmentId.make("environment-local"),
    activeSurfaceId: TABS[0]!.id,
    pendingSurfaceIds: new Set(),
    previewSessions: {},
    desktopByTabId: {},
    terminalLabelsById: new Map(),
    onActivate,
    onCloseSurface: noop,
    onCloseOtherSurfaces: noop,
    onCloseSurfacesToRight: noop,
    onCloseAllSurfaces: noop,
    onCopyFilePath: noop,
    onAddBrowser: noop,
    onAddBrowserInProfile: noop,
    onAddTerminal: noop,
    onAddDiff: noop,
    onAddFiles: noop,
    onAddPullRequest: noop,
    onAddPullRequests: noop,
    onAddDevice: noop,
    browserAvailable: true,
    terminalAvailable: true,
    diffAvailable: true,
    filesAvailable: true,
    pullRequestAvailable: true,
    pullRequestsAvailable: true,
    deviceAvailable: true,
    children: null,
  } as Props;
}

function setup(width: number) {
  setStudioInterface("code");
  useTabLayout.setState({ vertical: false });
  const style = document.createElement("style");
  style.textContent = themeCss;
  document.head.append(style);
  document.documentElement.dataset.studioFocus = "hardware";
  return {
    style,
    host: (children: React.ReactNode) => (
      <div style={{ width, height: 500, display: "flex" }}>{children}</div>
    ),
  };
}

describe("Studio's tab strip", () => {
  it("keeps the all-tabs button one width as the hidden count changes", async () => {
    const list = createRef<HTMLDivElement>();
    const view = (width: number) => (
      <div>
        <div ref={list} style={{ width, display: "flex", overflow: "hidden" }}>
          {TABS.map((tab) => (
            <div key={tab.id} data-tab-surface={tab.id} style={{ width: 80, flexShrink: 0 }}>
              {tab.id}
            </div>
          ))}
        </div>
        <TabOverflowMenu
          list={list}
          surfaces={TABS}
          titleOf={(tab) => tab.id}
          onActivate={vi.fn()}
          onClose={vi.fn()}
          onContextMenu={vi.fn()}
        />
      </div>
    );
    await using screen = await render(view(500));
    await expect
      .element(screen.getByRole("button", { name: "All tabs", exact: true }))
      .toBeVisible();
    const button = screen.container.querySelector<HTMLElement>("[data-tab-overflow]")!;
    const width = button.getBoundingClientRect().width;
    await screen.rerender(view(100));
    await expect.element(screen.getByRole("button", { name: "3 more tabs" })).toBeVisible();
    expect(button.getBoundingClientRect().width).toBe(width);
    await screen.rerender(view(500));
    await expect
      .element(screen.getByRole("button", { name: "All tabs", exact: true }))
      .toBeVisible();
    expect(button.getBoundingClientRect().width).toBe(width);
  });

  it("draws every file tab one width, the tab in front too, so a press never moves a tab", async () => {
    const { style, host } = setup(900);
    await using screen = await render(host(<RightPanelTabs {...props(vi.fn())} />));
    const widths = TABS.map(
      (tab) =>
        screen.container.querySelector<HTMLElement>(`[data-tab-surface="${tab.id}"]`)!.offsetWidth,
    );
    expect(new Set(widths).size).toBe(1);
    style.remove();
  });

  it("brings a quiet tab forward from a press on its name, and gives it no ⋯ to open a menu", async () => {
    const onActivate = vi.fn();
    const { style, host } = setup(700);
    await using screen = await render(host(<RightPanelTabs {...props(onActivate)} />));
    const quiet = screen.container.querySelector<HTMLElement>(
      `[data-tab-surface="${TABS[2]!.id}"]`,
    )!;
    expect(quiet.querySelector("[data-tab-more]")).toBeNull();
    const name = quiet.querySelector<HTMLElement>("[data-tab-title]")!;
    const box = name.getBoundingClientRect();
    const tab = quiet.getBoundingClientRect();
    // Its name's start, middle and end, the pointer resting on the tab (its close shown).
    for (const x of [2, box.width / 2, box.width - 2]) {
      onActivate.mockClear();
      await userEvent.click(quiet, { position: { x: box.left - tab.left + x, y: tab.height / 2 } });
      expect(onActivate).toHaveBeenCalledWith(TABS[2]);
    }
    style.remove();
  });

  // 0.1.18's final check: a press near a quiet tab's end, where its close stands on hover, closed it
  // ("the tab vanished"); the close shows only once the pointer has rested there.
  it("brings a quiet tab forward from a quick press at its very end, never closing it", async () => {
    const onActivate = vi.fn();
    const onClose = vi.fn();
    const { style, host } = setup(1100);
    await using screen = await render(
      host(<RightPanelTabs {...props(onActivate)} maximized onCloseSurface={onClose} />),
    );
    const quiet = screen.container.querySelector<HTMLElement>(
      `[data-tab-surface="${TABS[1]!.id}"]`,
    )!;
    const tab = quiet.getBoundingClientRect();
    await userEvent.click(quiet, { position: { x: tab.width - 10, y: tab.height / 2 } });
    expect(onActivate).toHaveBeenCalledWith(TABS[1]);
    expect(onClose).not.toHaveBeenCalled();
    style.remove();
  });

  it("keeps a narrow tab in front readable: no ⋯, and its name more than a letter", async () => {
    const { style, host } = setup(470);
    await using screen = await render(host(<RightPanelTabs {...props(vi.fn())} />));
    const front = screen.container.querySelector<HTMLElement>(
      `[data-tab-surface="${TABS[0]!.id}"]`,
    )!;
    const more = front.querySelector<HTMLElement>("[data-tab-more]");
    expect(more === null || more.offsetWidth === 0).toBe(true);
    const name = front.querySelector<HTMLElement>("[data-tab-title]")!;
    expect(name.getBoundingClientRect().width).toBeGreaterThan(40);
    // Its close shows with the pointer elsewhere, inside the tab.
    const close = front.querySelector<HTMLElement>("[data-tab-close]")!;
    await userEvent.hover(screen.container.querySelector("[data-right-panel-body]")!);
    expect(getComputedStyle(close).visibility).toBe("visible");
    expect(getComputedStyle(close).opacity).toBe("1");
    expect(close.getBoundingClientRect().right).toBeLessThanOrEqual(
      front.getBoundingClientRect().right,
    );
    style.remove();
  });

  it("keeps the close of the tab in front in sight as the strip overflows and narrows", async () => {
    const { style } = setup(1100);
    await page.viewport(1200, 700);
    const surfaces = [...TABS, ...["foot.py", "hinge.py", "knob.py", "shade.py"].map(file)];
    const view = (width: number) => (
      <div style={{ width, height: 500, display: "flex" }}>
        <RightPanelTabs
          {...props(vi.fn())}
          maximized
          surfaces={surfaces}
          activeSurfaceId={surfaces.at(-1)!.id}
        />
      </div>
    );
    setStudioInterface("engineering");
    await using screen = await render(view(1100));
    const viewport = screen.container.querySelector<HTMLElement>(
      "[data-right-panel-tab-list] [data-slot='scroll-area-viewport']",
    )!;
    // The strip hears of its overflow by its content's size.
    expect((viewport.firstElementChild as HTMLElement).offsetWidth).toBeGreaterThan(
      viewport.clientWidth,
    );
    const inSight = () =>
      vi.waitFor(() => {
        const close = viewport.querySelector('[data-active-tab="true"] [data-tab-close]')!;
        expect(close.getBoundingClientRect().right).toBeLessThanOrEqual(
          viewport.getBoundingClientRect().right,
        );
      });
    await inSight();
    await screen.rerender(view(1040));
    await inSight();
    style.remove();
  });

  it("closes a narrow quiet tab and an overflow entry without activating either, and lists every tab", async () => {
    const onActivate = vi.fn();
    const onClose = vi.fn();
    const others = vi.fn();
    const { style, host } = setup(1100);
    await page.viewport(1200, 700);
    setStudioInterface("engineering");
    await using screen = await render(
      host(
        <RightPanelTabs
          {...props(onActivate)}
          maximized
          onCloseSurface={onClose}
          onCloseOtherSurfaces={others}
        />,
      ),
    );
    const quiet = screen.container.querySelector<HTMLElement>(
      `[data-tab-surface="${TABS[1]!.id}"]`,
    )!;
    await userEvent.hover(quiet);
    const close = quiet.querySelector<HTMLButtonElement>("[data-tab-close]")!;
    await expect.element(close).toBeVisible();
    await userEvent.hover(quiet);
    await userEvent.click(close);
    expect(onClose).toHaveBeenCalledWith(TABS[1]);
    expect(onActivate).not.toHaveBeenCalled();
    await userEvent.click(
      screen.container.querySelector<HTMLButtonElement>("[data-tab-overflow]")!,
    );
    await userEvent.click(page.getByRole("menuitem", { name: /Close head/i }));
    expect(onClose).toHaveBeenCalledWith(TABS[2]);
    expect(onActivate).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("menuitem", { name: "Head source", exact: true }), {
      button: "right",
    });
    await userEvent.click(page.getByRole("menuitem", { name: "Close others", exact: true }));
    expect(others).toHaveBeenCalledWith(TABS[2]);
    expect(onActivate).not.toHaveBeenCalled();
    style.remove();
  });

  it("persists vertical tabs, navigates with arrows, and offers bulk actions without selecting a tab", async () => {
    const onActivate = vi.fn();
    const onClose = vi.fn();
    const others = vi.fn();
    const { style, host } = setup(900);
    await page.viewport(1200, 700);
    setStudioInterface("engineering");
    await using screen = await render(
      host(
        <RightPanelTabs
          {...props(onActivate)}
          maximized
          surfaces={[...TABS, ...Array.from({ length: 30 }, (_, i) => file(`part_${i}.py`))]}
          onCloseSurface={onClose}
          onCloseOtherSurfaces={others}
        />,
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: /Turn (on|off) vertical tabs/ }));
    expect(JSON.parse(localStorage.getItem("studio-tab-layout")!).state.vertical).toBe(true);
    const tabs = screen.container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const list = screen.container.querySelector<HTMLElement>("[data-vertical-tabs]")!;
    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
    tabs[0]!.focus();
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(tabs[tabs.length - 1]);
    expect(list.scrollTop).toBeGreaterThan(0);
    await userEvent.keyboard("{Home}");
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(tabs[1]);
    await userEvent.keyboard("{Enter}");
    expect(onActivate).toHaveBeenCalledWith(TABS[1]);
    onActivate.mockClear();
    await userEvent.click(tabs[2]!, { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: "Close others", exact: true }));
    expect(others).toHaveBeenCalledWith(TABS[2]);
    expect(onActivate).not.toHaveBeenCalled();
    style.remove();
    useTabLayout.setState({ vertical: false });
  });
});
