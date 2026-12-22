import type { ReactElement } from "react";
import type { SolidCraft } from "./runtime";

export function NativeViewCube(props: {
  app: SolidCraft;
  scheme: "light" | "dark";
  /** Pixels below SolidCraft's own corner, clear of its floating command search. */
  drop: number;
}): ReactElement | null;

export function setNativeViewerControls(value: unknown): void;
