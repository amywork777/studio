import { afterEach, expect, it, vi } from "vite-plus/test";

import {
  editorMode,
  fillsWindow,
  readEditorMode,
  setEditorMode,
  showChatBesideEditor,
} from "./editorMode";

const KEY = "studio:editor-mode";

function storage(kept: string | null) {
  const values = new Map(kept === null ? [] : [[KEY, kept]]);
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

afterEach(() => {
  setEditorMode("auto");
  vi.unstubAllGlobals();
});

it("starts on Auto, and remembers the mode picked on this device", () => {
  for (const kept of [null, "wide"]) {
    vi.stubGlobal("localStorage", storage(kept));
    expect(readEditorMode()).toBe("auto");
  }
  const stored = storage(null);
  vi.stubGlobal("localStorage", stored);
  setEditorMode("full");
  expect([editorMode(), stored.values.get(KEY), readEditorMode()]).toEqual([
    "full",
    "full",
    "full",
  ]);
});

it("fills the window only in Full, over a view with its CAD tools up, and never over a waiting question", () => {
  const full = { mode: "full", viewInFront: true, toolsShown: true, chatAsks: false } as const;
  expect(fillsWindow(full)).toBe(true);
  for (const patch of [
    { mode: "auto" },
    { mode: "narrow" },
    { viewInFront: false },
    { toolsShown: false },
    { chatAsks: true },
  ] as const) {
    expect([patch, fillsWindow({ ...full, ...patch })]).toEqual([patch, false]);
  }
});

it("brings the chat back for a job written into it, and leaves Narrow as it is", () => {
  setEditorMode("full");
  showChatBesideEditor();
  expect(editorMode()).toBe("auto");
  setEditorMode("narrow");
  showChatBesideEditor();
  expect(editorMode()).toBe("narrow");
});
