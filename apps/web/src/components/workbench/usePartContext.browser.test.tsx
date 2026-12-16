import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { usePartContext } from "./usePartContext";

const mocks = vi.hoisted(() => ({ request: vi.fn(), shown: vi.fn() }));
vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand:
    () =>
    (...args: unknown[]) =>
      mocks.request(...args),
}));
vi.mock("./shownModels", () => ({
  useShownView: () => mocks.shown(),
}));
const threadRef = { environmentId: EnvironmentId.make("test"), threadId: ThreadId.make("test") };
function Subject(props: { environmentId?: string } = {}) {
  const shown = usePartContext({
    ...threadRef,
    environmentId: EnvironmentId.make(props.environmentId ?? "test"),
  });
  return <div>{shown?.part.name}</div>;
}

it("does not reload document facts when the command function changes on render", async () => {
  mocks.shown.mockReturnValue({
    pluginId: "text-to-cad",
    server: "cad",
    path: "/work/plate.step",
    revision: "1",
  });
  mocks.request.mockReset();
  mocks.request.mockImplementation(() => new Promise(() => {}));
  mocks.request.mockResolvedValueOnce({ _tag: "Success", value: { result: null } });
  mocks.request.mockResolvedValueOnce({ _tag: "Success", value: { result: null } });
  await using screen = await render(<Subject />);
  await expect.element(screen.getByText("Plate", { exact: true })).toBeVisible();
  await vi.waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(2));
  await screen.rerender(<Subject />);
  expect(mocks.request).toHaveBeenCalledTimes(2);
});

const model = "0b9c3c1e-5d0a-5f8e-9a43-2f1d6c7b8a90";
const otherModel = "0b9c3c1e-5d0a-5f8e-9a43-2f1d6c7b8a91";
const reply = (body: unknown) => ({
  _tag: "Success",
  value: { result: { structuredContent: { status: 200, body: btoa(JSON.stringify(body)) } } },
});

it("keeps a model name across renders and refreshes it on revision and part changes", async () => {
  let name = "pixel_display";
  const view = (path: string, revision: string) => ({
    pluginId: "text-to-cad",
    server: "cad",
    path,
    revision,
  });
  mocks.shown.mockReturnValue(view(model, "1"));
  mocks.request.mockReset();
  mocks.request.mockImplementation(({ input }) => {
    const url = input.params.arguments.url as string;
    if (url.includes("wait=")) return new Promise(() => {});
    if (url.endsWith("/structure"))
      return Promise.resolve(reply({ name, tree: {}, instances: [] }));
    return Promise.resolve(reply({}));
  });
  await using screen = await render(<Subject />);
  await expect.element(screen.getByText("Pixel display", { exact: true })).toBeVisible();
  const count = mocks.request.mock.calls.length;
  await screen.rerender(<Subject />);
  await expect.element(screen.getByText("Pixel display", { exact: true })).toBeVisible();
  expect(mocks.request).toHaveBeenCalledTimes(count);

  name = "renamed_display";
  mocks.shown.mockReturnValue(view(model, "2"));
  await screen.rerender(<Subject />);
  await expect.element(screen.getByText("Renamed display", { exact: true })).toBeVisible();

  name = "motor_mount";
  mocks.shown.mockReturnValue(view(otherModel, "1"));
  await screen.rerender(<Subject />);
  await expect.element(screen.getByText("Motor mount", { exact: true })).toBeVisible();
  expect(screen.getByText("Renamed display", { exact: true }).query()).toBeNull();
});

const view = (revision: string) => ({
  pluginId: "text-to-cad",
  server: "cad",
  path: model,
  revision,
});

it.each([202, 503, "rejected request"])(
  "keeps the last name after HTTP %s and retries without a revision change",
  async (status) => {
    mocks.shown.mockReturnValue(view("retry-1"));
    mocks.request.mockReset();
    let available = true;
    let name = "pixel_display";
    mocks.request.mockImplementation(({ input }) => {
      const url = input.params.arguments.url as string;
      if (url.includes("wait=")) return new Promise(() => {});
      if (url.endsWith("/structure") && !available && status === "rejected request")
        return Promise.reject(new Error("offline"));
      if (url.endsWith("/structure"))
        return Promise.resolve(
          available
            ? reply({ name, tree: {}, instances: [] })
            : { _tag: "Success", value: { result: { structuredContent: { status } } } },
        );
      return Promise.resolve(reply({}));
    });
    await using screen = await render(<Subject />);
    await expect.element(screen.getByText("Pixel display", { exact: true })).toBeVisible();
    let retry: (() => void) | undefined;
    const original = window.setTimeout.bind(window);
    using _timer = vi.spyOn(window, "setTimeout").mockImplementation((handler, delay, ...args) => {
      if (delay === 5000 && typeof handler === "function") {
        retry = () => handler(...args);
        return original(() => {}, 0) as unknown as ReturnType<typeof window.setTimeout>;
      }
      return original(handler, delay, ...args) as unknown as ReturnType<typeof window.setTimeout>;
    });
    available = false;
    mocks.shown.mockReturnValue(view("retry-2"));
    await screen.rerender(<Subject />);
    await vi.waitFor(() => expect(retry).toBeDefined());
    await expect.element(screen.getByText("Pixel display", { exact: true })).toBeVisible();
    available = true;
    name = "renamed_display";
    retry!();
    await expect.element(screen.getByText("Renamed display", { exact: true })).toBeVisible();
  },
);

it("does not reuse a name for the same document id in another environment", async () => {
  mocks.shown.mockReturnValue(view("environment-1"));
  mocks.request.mockReset();
  let finish: ((value: ReturnType<typeof reply>) => void) | undefined;
  mocks.request.mockImplementation(({ environmentId, input }) => {
    const url = input.params.arguments.url as string;
    if (url.includes("wait=")) return new Promise(() => {});
    if (url.endsWith("/structure")) {
      if (environmentId === "other")
        return new Promise((resolve) => {
          finish = resolve;
        });
      return Promise.resolve(reply({ name: "pixel_display", tree: {}, instances: [] }));
    }
    return Promise.resolve(reply({}));
  });
  await using screen = await render(<Subject />);
  await expect.element(screen.getByText("Pixel display", { exact: true })).toBeVisible();
  await screen.rerender(<Subject environmentId="other" />);
  await expect.element(screen.getByText("Part", { exact: true })).toBeVisible();
  await vi.waitFor(() => expect(finish).toBeDefined());
  finish!(reply({ name: "motor_mount", tree: {}, instances: [] }));
  await expect.element(screen.getByText("Motor mount", { exact: true })).toBeVisible();
});
