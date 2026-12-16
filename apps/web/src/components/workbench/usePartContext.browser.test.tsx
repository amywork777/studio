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
function Subject() {
  const shown = usePartContext(threadRef);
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
