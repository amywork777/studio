// @effect-diagnostics globalTimers:off globalConsole:off - The standalone plugin runs in a browser without an Effect runtime.
import type { PartMesh } from "../../../../apps/web/src/components/workbench/solidcraft/partMesh";
import { readXbmPart } from "./partMesh.js";
import type { SolidCraft } from "./runtime";

function base64(view: Float32Array | Uint32Array) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

/** What SolidCraft draws a built part from. */
export function previewRequest({ parts, bodies }: PartMesh) {
  return {
    parts: parts.map((part) => {
      const bytes = Uint8Array.from(atob(part), (char) => char.charCodeAt(0));
      const { positions, normals, indices } = readXbmPart(bytes.buffer);
      return {
        positions: base64(positions),
        normals: base64(normals),
        indices: base64(indices),
      };
    }),
    bodies,
  };
}

/**
 * The part as it was just built, drawn by SolidCraft before SolidCraft has worked its design out.
 * An older installed SolidCraft has no such call, and opens parts as it always did.
 */
export class Preview {
  /** The built part is on screen in place of the document's own. */
  shown = false;
  private supported = true;
  private gone: (() => void)[] = [];
  constructor(private app: () => SolidCraft) {}

  /**
   * Asks until there is something newer to show, or until `needless` says whether the answer it
   * stood in for makes it so. A design still has to be worked out, so that is worth one last ask.
   */
  async wait(
    ask: () => Promise<PartMesh | { none: true }>,
    needless: Promise<boolean>,
    after = 0,
  ): Promise<PartMesh | undefined> {
    if (!this.supported) return undefined;
    let answered = false;
    let over = false;
    const settled = needless
      .catch(() => true)
      .then((none) => {
        answered = true;
        over = none;
      });
    const pause = (ms: number) =>
      Promise.race([settled, new Promise((resolve) => setTimeout(resolve, ms))]);
    if (after) await pause(after);
    while (!over) {
      const last = answered;
      const asked = ask().catch(() => ({ none: true as const }));
      const mesh = await Promise.race([asked, settled.then(() => (over ? undefined : asked))]);
      if (!mesh) return undefined;
      if (!("none" in mesh)) return mesh;
      if (last) return undefined;
      await pause(75);
    }
    return undefined;
  }

  async show(mesh: PartMesh) {
    try {
      await this.app().request("ui.studioPreview", previewRequest(mesh));
      this.shown = true;
    } catch (problem) {
      this.supported = false;
      console.warn("[SolidCraft] The built part could not be shown ahead", problem);
    }
    return this.shown;
  }

  async clear() {
    if (!this.shown) return;
    this.shown = false;
    try {
      await this.app().request("ui.studioPreview");
    } finally {
      for (const next of this.gone.splice(0)) next();
    }
  }

  /** Waits for the document's own part to be the one on screen. */
  over() {
    return this.shown ? new Promise<void>((resolve) => this.gone.push(resolve)) : Promise.resolve();
  }
}
