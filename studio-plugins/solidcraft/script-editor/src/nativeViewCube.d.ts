import type { ReactElement } from "react";
import type { SolidCraft } from "./runtime";

export function NativeViewCube(props: {
  app: SolidCraft;
  /** The part in front, which its clip is kept by. */
  path: string;
  scheme: "light" | "dark";
  /** Pixels below SolidCraft's own corner, clear of its floating command search. */
  drop: number;
  /** The view moved. */
  onCamera?: () => void;
}): ReactElement | null;

export function setNativeViewerControls(value: unknown): void;
