// @effect-diagnostics globalConsole:off - Native mapping failures are quiet diagnostics in the standalone plugin.
import type { Bridge, HostContext } from "../../editor/src/bridge";
import type { ScriptSnapshot } from "../../../../apps/web/src/components/workbench/solidcraft/scriptPart";
import type { SolidCraft } from "./runtime";
import { captureCanvas } from "./capture";

export type NativeFaceContext = {
  key: string;
  path: string;
  references: string[];
  anchor: [number, number];
};

/** Native topology names remain native: never reinterpret their indices as OCCT faces. */
export class StudioContext {
  private host: HostContext = {};
  private focusNonce = -1;
  private selectNonce = -1;
  private touched = false;
  private mappedKey = "";
  private mappedSelection: string[] = [];
  private view = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join(
    "-",
  );
  constructor(private bridge: Bridge) {
    window.addEventListener("pointerdown", () => {
      this.touched = true;
    });
    window.addEventListener("keydown", () => {
      this.touched = true;
    });
  }

  context(context: HostContext) {
    this.host = context;
  }

  async sync(
    app: SolidCraft,
    part: ScriptSnapshot,
    busy: boolean,
    onFaces?: (faces: NativeFaceContext | undefined) => void,
  ) {
    const epoch = this.host["studio/nativeLease"];
    const scope = this.host["studio/nativeScope"];
    const owns = () =>
      epoch === this.host["studio/nativeLease"] && scope === this.host["studio/nativeScope"];
    const execute = <T>(command: string, params: Record<string, unknown> = {}) =>
      app.request<T>("engine.execute", { command, params });
    const focus = this.host["studio/focus"];
    if (focus && focus.nonce !== this.focusNonce) {
      this.focusNonce = focus.nonce;
      const match = Object.entries(part.native?.features ?? {}).find(
        ([, f]) =>
          f.line === focus.line && (f.file === focus.path || focus.path.endsWith("/" + f.file)),
      );
      if (match)
        await execute("select.set", { items: [{ type: "feature", id: Number(match[0]) }] });
      if (!owns()) return;
      this.bridge.notify("studio/notifications/focus-taken", {
        nonce: focus.nonce,
        found: !!match,
      });
    }
    const select = this.host["studio/select"];
    if (select && select.nonce !== this.selectNonce) {
      this.selectNonce = select.nonce;
      // Source feature keys are stable across the two kernels. Face indices are not.
      const matches = select.references.flatMap((reference) =>
        Object.entries(part.native?.features ?? {})
          .filter(([, f]) => f.key === reference)
          .map(([id]) => ({ type: "feature", id: Number(id) })),
      );
      const faces = select.references.filter((reference) => /^f[1-9]\d*$/.test(reference));
      if (faces.length) {
        try {
          const mapped = await this.bridge.call<{ picks: { point: number[] }[] }>(
            "editor_source_selection",
            { selectors: faces },
          );
          if (!owns()) return;
          await execute("select.set", {
            items: mapped.picks.map((pick) => ({ type: "face", body: "Part", point: pick.point })),
          });
          matches.push(...mapped.picks.map(() => ({ type: "face", id: 0 })));
        } catch (e) {
          console.warn("[SolidCraft] Source selection cannot be mapped", e);
        }
      } else if (matches.length) await execute("select.set", { items: matches });
      if (!owns()) return;
      this.bridge.notify("studio/notifications/select-taken", {
        nonce: select.nonce,
        found: matches.length,
        missing: select.references.length - matches.length,
      });
    }
    const [selection, camera, inspect, interaction] = await Promise.all([
      execute<{
        items: {
          type?: string;
          kind?: string;
          point?: number[];
          surface?: { normal?: number[] };
          face?: { surface?: { normal?: number[] } };
        }[];
      }>("selection.get", { detail: true }),
      app.request("ui.camera"),
      app.request<{ active_sketch?: number | null }>("document.inspect", {
        measure: false,
        sketches: false,
      }),
      onFaces && this.host["studio/canAddContext"]
        ? app.request<{ dialog?: unknown }>("ui.selection")
        : undefined,
    ]);
    if (!owns()) return;
    this.bridge.notify("studio/notifications/edit-state", {
      editable: true,
      busy: busy || inspect.active_sketch != null,
    });
    const mappedKey = JSON.stringify([part.path, part.revision, selection]);
    if (mappedKey !== this.mappedKey) {
      this.mappedKey = mappedKey;
      this.mappedSelection = [];
      const picks = selection.items
        .filter((item) => (item.kind === "face" || item.type === "face") && item.point)
        .map((item) => ({
          point: item.point,
          normal: item.surface?.normal ?? item.face?.surface?.normal,
        }));
      if (picks.length) {
        try {
          const mapped = await this.bridge.call<{ selection: { selector: string }[] }>(
            "editor_selection",
            { picks },
          );
          if (!owns()) return;
          this.mappedSelection = mapped.selection.map((item) => `${part.path}#${item.selector}`);
        } catch (e) {
          console.warn("[SolidCraft] Native selection cannot be mapped", e);
        }
      }
    }
    if (!owns()) return;
    if (onFaces) {
      const point = selection.items.find(
        (item) => (item.kind === "face" || item.type === "face") && item.point,
      )?.point;
      const [anchor] =
        point &&
        this.mappedSelection.length &&
        !busy &&
        inspect.active_sketch == null &&
        interaction?.dialog == null &&
        this.host["studio/canAddContext"]
          ? await app.request<([number, number] | null)[]>("ui.worldToScreen", { points: [point] })
          : [];
      if (!owns()) return;
      onFaces(
        anchor
          ? {
              key: mappedKey,
              path: part.path,
              references: this.mappedSelection,
              anchor,
            }
          : undefined,
      );
    }
    const focused = this.touched;
    this.touched = false;
    const reply = await this.bridge.call<{
      events?: { type: string; requestId?: string; launch?: { model?: string } }[];
    }>("editor_sync", {
      view: this.view,
      surface: "sidebar",
      model: part.path,
      focused,
      state: {
        model: part.path,
        loading: busy,
        editor: "solidcraft",
        revision: part.revision,
        selection: this.mappedSelection,
        nativeSelection: selection,
        camera,
        topology: "native-solidcraft",
      },
      watch: { file: part.path },
    });
    if (!owns()) return;
    for (const event of reply?.events ?? []) {
      if (!owns()) return;
      if (event.type === "capture" && event.requestId) {
        try {
          const png = await captureCanvas();
          if (!owns()) return;
          await this.bridge.call("editor_capture_reply", {
            requestId: event.requestId,
            png,
          });
        } catch (e) {
          if (!owns()) return;
          await this.bridge.call("editor_capture_reply", {
            requestId: event.requestId,
            error: String(e),
          });
        }
      }
      if (event.type === "show" && event.launch?.model && event.launch.model !== part.path)
        await this.bridge.openFile(event.launch.model);
    }
  }
}
