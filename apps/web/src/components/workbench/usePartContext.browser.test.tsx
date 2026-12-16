import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { usePartContext } from "./usePartContext";

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand:
    () =>
    (...args: unknown[]) =>
      mocks.request(...args),
}));
vi.mock("./shownModels", () => ({
  useShownView: () => ({
    pluginId: "text-to-cad",
    server: "cad",
    path: "/work/plate.step",
    revision: "1",
  }),
}));
const threadRef = { environmentId: EnvironmentId.make("test"), threadId: ThreadId.make("test") };
function Subject() {
  const shown = usePartContext(threadRef);
  return <div>{shown?.part.name}</div>;
}

it("does not reload document facts when the command function changes on render", async () => {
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
