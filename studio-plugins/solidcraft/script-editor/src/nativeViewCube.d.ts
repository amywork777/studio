import type { ReactElement } from "react";
import type { SolidCraft } from "./runtime";

export function NativeViewCube(props: {
  app: SolidCraft;
  /** The part in front, which its clip is kept by. */
  path: string;
  /** The part is being rebuilt: the last view stays up, and nothing is asked of SolidCraft. */
  held: boolean;
  scheme: "light" | "dark";
  /** Pixels below SolidCraft's own corner, clear of its floating command search. */
  drop: number;
  /** The view moved. */
  onCamera?: () => void;
}): ReactElement | null;

/** Hides SolidCraft's own cube before its part is shown, so Studio's is the only one seen. */
export function hideNativeCube(app: SolidCraft): Promise<void>;

export function setNativeViewerControls(value: unknown): void;
