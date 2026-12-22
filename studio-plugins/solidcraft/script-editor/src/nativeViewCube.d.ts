import type { ReactElement } from "react";
import type { SolidCraft } from "./runtime";

export function NativeViewCube(props: {
  app: SolidCraft;
  scheme: "light" | "dark";
}): ReactElement | null;

export function setNativeViewerControls(value: unknown): void;
