import type { ReactElement, SVGProps } from "react";

export interface PmiCallout {
  kind: string;
  title: string;
  text: string;
  basic?: boolean;
  letter?: string;
  number?: number;
  characteristic?: string;
  diameter?: boolean;
  value?: string;
  datums?: string[];
}

export function readXbfPmi(structure: { pmi: readonly object[] }): {
  entries: { id: string }[];
};
export function pmiCallout(entry: { id: string }): PmiCallout;
export function PmiGlyph(
  props: SVGProps<SVGSVGElement> & { name: string | undefined },
): ReactElement | null;
