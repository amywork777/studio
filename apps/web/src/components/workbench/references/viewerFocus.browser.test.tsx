import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../../test/render";

// The view's environment, reduced to what opening one needs: its document, and a server that answers.
const mocks = vi.hoisted(() => ({
  openView: async () => ({
    _tag: "Success" as const,
    value: { html: "<html></html>", csp: undefined, toolInput: {}, toolResult: undefined },
  }),
  solidCraft: true,
  request: async ({
    input,
  }: {
    input: { params: { name: string; arguments: { body?: string } } };
  }) => {
    const { name, arguments: args } = input.params;
    if (name === "cad_http" && args.body) {
      const { file } = JSON.parse(atob(args.body));
      const body = btoa(
        JSON.stringify({
          ok: true,
          document: file,
          files: file === "unsupported" ? undefined : { "part.py": "revision" },
          components: [],
        }),
      );
      return {
        _tag: "Success" as const,
        value: { result: { structuredContent: { status: 200, body } } },
      };
    }
    return { _tag: "Success" as const, value: { result: {} } };
  },
}));
vi.mock("../solidcraft/useSolidCraft", () => ({ useSolidCraft: () => mocks.solidCraft }));
vi.mock("~/state/plugins", () => ({
  // No plugins listed: a script the view sends back to opens as a document, as it would with them.
  pluginEnvironment: { openView: "openView", request: "request", list: () => null },
}));
vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand: (command: string) => (command === "openView" ? mocks.openView : mocks.request),
}));
vi.mock("~/hooks/useHtmlRenderTheme", () => ({
  useHtmlRenderTheme: () => ({ appearance: "light", variables: {} }),
}));
vi.mock("~/lib/observeResize", () => ({ observeResize: () => () => {} }));
// A browser's frame, as the web app runs a view outside the desktop app.
vi.mock("../../plugins/pluginViewHost", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../plugins/pluginViewHost")>()),
  readPluginViewsBridge: () => null,
  srcdocPluginViewHtml: () => "<html></html>",
}));

import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { setSimpleView } from "../simpleView";
import { PluginViewFrame } from "../../plugins/PluginViewFrame";
import { nativeHostSnapshot, reportNativeFailure } from "../solidcraft/nativeHostStore";
import { useViewerFocusStore, viewerFocusOf } from "./viewerFocus";

const thread = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("thread-1"));
const threadKey = scopedThreadKey(thread);
const target = {
  environmentId: thread.environmentId,
  threadId: thread.threadId,
  pluginId: "text-to-cad",
  server: "cad",
  tool: "cad_file",
  title: "bracket.step",
  resourceUri: "ui://cad/app.html",
  arguments: {},
  file: "parts/bracket.step",
};
const settle = () => act(async () => {});
const tabs = () => selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, thread);
const askOf = (file: string) => viewerFocusOf(useViewerFocusStore.getState(), threadKey, file);

function setup() {
  mocks.solidCraft = true;
  useViewerFocusStore.setState({ byThread: {} });
  useRightPanelStore.setState({
    byThreadKey: {},
    threadPanelVisibilityByThreadKey: {},
    userActionRevisionByThreadKey: {},
    closeRevisionByThreadKey: {},
  });
}

/** The view, mounted beside the chat for `parts/bracket.step`, its host up. */
async function bracketView() {
  await using stack = new AsyncDisposableStack();
  const screen = stack.use(
    await render(
      <PluginViewFrame target={target} focusPlace={{ threadKey, file: "parts/bracket.step" }} />,
    ),
  );
  await settle();
  await settle();
  const frame = screen.container.querySelector("iframe");
  const owned = stack.move();
  return {
    frame,
    unmount: screen.unmount,
    /** What the view posts its host, as from inside its frame. */
    says: (method: string, params: unknown) =>
      act(async () => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: { jsonrpc: "2.0", method, params },
            source: frame?.contentWindow ?? null,
          }),
        );
      }),
    [Symbol.asyncDispose]: () => owned.disposeAsync(),
  };
}

it("lets the ask a view was given go when the view's host goes, so no view opened later selects it", async () => {
  setup();
  const { focus } = useViewerFocusStore.getState();
  focus(threadKey, "parts/bracket.step", { path: "parts/bracket.py", line: 12 });
  // Another part's ask, beside the same chat, is not this view's to let go.
  focus(threadKey, "parts/clip.step", { path: "parts/clip.py", line: 4 });
  await using view = await bracketView();
  // The view is up, with its host, and the ask waits for the part to be read.
  expect(view.frame).not.toBeNull();
  expect(askOf("parts/bracket.step")).toEqual({
    path: "parts/bracket.py",
    line: 12,
    nonce: expect.any(Number),
  });
  // Closed before it read the part: its ask goes with it, the other part's stays.
  await view.unmount();
  expect(askOf("parts/bracket.step")).toBeNull();
  expect(askOf("parts/clip.step")).toEqual({
    path: "parts/clip.py",
    line: 4,
    nonce: expect.any(Number),
  });
});

it("opens the part's script at the cited line when the view finds no feature there, and nothing more when it does", async () => {
  setup();
  const { focus } = useViewerFocusStore.getState();
  focus(threadKey, "parts/bracket.step", { path: "parts/bracket.py", line: 12 });
  await using view = await bracketView();
  expect(view.frame?.contentWindow).toBeTruthy();
  // A feature holds the line: it is selected in the view, the ask goes, and nothing else opens.
  const found = askOf("parts/bracket.step");
  await view.says("studio/notifications/focus-taken", { nonce: found?.nonce, found: true });
  expect(askOf("parts/bracket.step")).toBeNull();
  expect(tabs().surfaces).toEqual([]);
  // Pressed twice before the view answers: its late answer to the first, found nowhere, opens
  // nothing, as the second ask is the view's to answer.
  focus(threadKey, "parts/bracket.step", { path: "parts/bracket.py", line: 5 });
  await settle();
  const first = askOf("parts/bracket.step");
  focus(threadKey, "parts/bracket.step", { path: "parts/bracket.py", line: 3 });
  await settle();
  const second = askOf("parts/bracket.step");
  await view.says("studio/notifications/focus-taken", { nonce: first?.nonce, found: false });
  expect(tabs().surfaces).toEqual([]);
  expect(askOf("parts/bracket.step")).toEqual(second);
  // No feature holds the second's line: the script opens there, in front, as Simple view opens
  // it, and the ask goes.
  await view.says("studio/notifications/focus-taken", { nonce: second?.nonce, found: false });
  expect(askOf("parts/bracket.step")).toBeNull();
  expect(tabs().activeSurfaceId).toBe("file:parts/bracket.py");
  expect(tabs().surfaces).toEqual([
    expect.objectContaining({ relativePath: "parts/bracket.py", revealLine: 3 }),
  ]);
});

it.for([
  ["the agent", { ...target, tool: "cad_open", arguments: { source: "part" } }],
  ["its file, written in the project's folder", target],
])(
  "makes SolidCraft the only viewer of a part opened by %s, and Studio's viewer the way back, with the reason, when it cannot",
  async ([, direct]) => {
    setup();
    setSimpleView(false);
    let shownViewer = false;
    await using screen = await render(
      <PluginViewFrame
        target={direct as typeof target}
        editStateKey="early-part"
        projectFolder="/demo"
        onAddContext={() => {}}
      />,
    );
    const editor = () => screen.container.querySelector("[data-native-runtime-slot]");
    const viewer = () => screen.container.querySelector('iframe[aria-label="bracket.step"]');
    using watch = new DisposableStack();
    const observer = new MutationObserver(() => {
      shownViewer ||= viewer() !== null;
    });
    observer.observe(screen.container, { childList: true, subtree: true });
    watch.defer(() => observer.disconnect());
    expect(viewer()).toBeNull();
    await vi.waitFor(() => expect(editor()).not.toBeNull());
    await settle();
    expect(shownViewer).toBe(false);
    await act(async () =>
      reportNativeFailure("document", "The body is open.", nativeHostSnapshot().epoch),
    );
    await vi.waitFor(() => expect(viewer()).not.toBeNull());
    expect(editor()).toBeNull();
    expect(screen.container.textContent).toContain("The body is open.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(editor()).not.toBeNull());
    expect(viewer()).toBeNull();
  },
);

it("leaves a part SolidCraft has no script for in Studio's viewer", async () => {
  setup();
  setSimpleView(false);
  const direct = { ...target, tool: "cad_open", arguments: { source: "unsupported" } };
  await using screen = await render(
    <PluginViewFrame target={direct} editStateKey="unsupported" onAddContext={() => {}} />,
  );
  await vi.waitFor(() =>
    expect(
      screen.container.querySelector<HTMLIFrameElement>('iframe[aria-label="bracket.step"]')?.inert,
    ).toBe(false),
  );
  expect(screen.container.querySelector("[data-native-runtime-slot]")).toBeNull();
});

it("shows a part in Studio's viewer alone, and says nothing of SolidCraft, where it is not installed", async () => {
  setup();
  mocks.solidCraft = false;
  const native = nativeHostSnapshot();
  const direct = { ...target, tool: "cad_open", arguments: { source: "part" } };
  await using screen = await render(
    <PluginViewFrame target={direct} editStateKey="alone" onAddContext={() => {}} />,
  );
  await vi.waitFor(() =>
    expect(screen.container.querySelector('iframe[aria-label="bracket.step"]')).not.toBeNull(),
  );
  await settle();
  expect(screen.container.querySelector("[data-native-runtime-slot]")).toBeNull();
  expect(screen.container.textContent).not.toContain("SolidCraft");
  expect(nativeHostSnapshot()).toBe(native);
});

it("keeps a read-only mesh view visible when it does not report an edit state", async () => {
  setup();
  setSimpleView(false);
  const mesh = { ...target, title: "bracket.stl", file: "parts/bracket.stl" };
  await using screen = await render(
    <PluginViewFrame target={mesh} editStateKey="mesh" onAddContext={() => {}} />,
  );
  const frame = () =>
    screen.container.querySelector<HTMLIFrameElement>('iframe[aria-label="bracket.stl"]');
  await vi.waitFor(() => expect(frame()).not.toBeNull());
  expect(frame()?.inert).toBe(false);
  expect(screen.container.querySelector('[aria-label="Opening SolidCraft"]')).toBeNull();
});

it("retains the native slot when its tab moves behind another tab", async () => {
  setup();
  setSimpleView(false);
  const direct = { ...target, tool: "cad_open", arguments: { source: "part" } };
  const add = () => {};
  await using screen = await render(
    <PluginViewFrame target={direct} editStateKey="retained" onAddContext={add} front />,
  );
  const editor = () => screen.container.querySelector("[data-native-runtime-slot]");
  await vi.waitFor(() => expect(editor()).not.toBeNull());
  const original = editor();
  await screen.rerender(
    <PluginViewFrame target={direct} editStateKey="retained" onAddContext={add} front={false} />,
  );
  expect(editor()).toBe(original);
  await screen.rerender(
    <PluginViewFrame target={direct} editStateKey="retained" onAddContext={add} front />,
  );
  expect(editor()).toBe(original);
});
