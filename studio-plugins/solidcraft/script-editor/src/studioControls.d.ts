import type { ReactElement } from "react";
import type { SolidCraft } from "./runtime";
export function StudioControls(props: {
  app: SolidCraft;
  ready: boolean;
  scheme: "light" | "dark";
  canvas: () => HTMLElement | null;
}): ReactElement;
