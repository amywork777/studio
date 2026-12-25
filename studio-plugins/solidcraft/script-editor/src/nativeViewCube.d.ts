import type { ReactElement, Ref } from "react";
import type { Lens } from "./quickView.js";
import type { SolidCraft } from "./runtime";

export interface MarkupHandle {
  /** What is drawn over the view, the canvas's size. */
  canvas: () => HTMLCanvasElement | null;
  /** The view moved. */
  follow: () => void;
  /** Takes every mark away and puts the drawing tool down. */
  clear: () => void;
}

/** Studio's controls over the model: the cube, the view's column and the tool strip. */
export function NativeViewCube(props: {
  app: SolidCraft;
  /** The part in front, which its clip is kept by. */
  path: string;
  /** The part is being rebuilt: the last view stays up, and nothing is asked of SolidCraft. */
  held: boolean;
  /** SolidCraft itself is still starting, so it cannot cut the part yet. */
  starting?: boolean;
  scheme: "light" | "dark";
  /** Pixels below SolidCraft's own corner, where Studio's other views have theirs. */
  drop: number;
  ribbon: boolean;
  /** The view moved. */
  onCamera?: (lens?: Lens) => void;
  markup: Ref<MarkupHandle>;
  /** Whether there is a drawing on the view shown. */
  onInked: (inked: boolean) => void;
  /** Shows or hides the Browser, where this view has one. */
  panel?: (() => void) | undefined;
  /** Shows the part alone. */
  preview: () => void;
  previewing: boolean;
}): ReactElement | null;

/** Hides SolidCraft's own cube before its part is shown, so Studio's is the only one seen. */
export function hideNativeCube(app: SolidCraft): Promise<void>;

export function setNativeViewerControls(value: unknown): void;
