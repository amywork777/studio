import { renderToString } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  environment: "local" as string | null,
  engineering: true,
  prewarm: vi.fn(),
}));
vi.mock("~/state/environments", () => ({ usePrimaryEnvironmentId: () => state.environment }));
vi.mock("../studioInterface", () => ({ useEngineeringSurfaces: () => state.engineering }));
vi.mock("./useNativeRuntimePrewarm", () => ({ useNativeRuntimePrewarm: state.prewarm }));
import { NativeRuntimeStartup } from "./NativeRuntimeStartup";

beforeEach(() => {
  state.environment = "local";
  state.engineering = true;
  state.prewarm.mockClear();
});
it("prepares environment-wide assets without waiting for a project or thread", () => {
  expect(renderToString(<NativeRuntimeStartup authenticated />)).toBe("");
  expect(state.prewarm).toHaveBeenCalledWith("local", null, true);
});
it("does not initialize before authentication, without an environment, or outside engineering", () => {
  renderToString(<NativeRuntimeStartup authenticated={false} />);
  state.environment = null;
  renderToString(<NativeRuntimeStartup authenticated />);
  state.environment = "local";
  state.engineering = false;
  renderToString(<NativeRuntimeStartup authenticated />);
  expect(state.prewarm).not.toHaveBeenCalled();
});
