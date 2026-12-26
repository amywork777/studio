import type { BuiltPart, Element } from "./builtPart.js";

export interface Lens {
  rect: number[];
  camera: unknown;
}
export class QuickView {
  constructor(place: HTMLElement, colours: Record<string, string>, onLost: () => void);
  readonly canvas: HTMLCanvasElement;
  colours: Record<string, string>;
  show(built: BuiltPart, whole: boolean): void;
  mark(picks: readonly Element[], over: Element | null): void;
  draw(lens: Lens | undefined): void;
  at(x: number, y: number, off?: readonly string[]): Element | null;
  dispose(): void;
}
