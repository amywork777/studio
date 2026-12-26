import { X } from "lucide-react";
import type { measured } from "./builtPart.js";

/** What is measured on the part before SolidCraft has it, laid out as the viewer's own cards are. */
export function EarlyMeasure({
  sizes: { each, between },
  close,
}: {
  sizes: ReturnType<typeof measured>;
  close: () => void;
}) {
  return (
    <div className="display-place early-measure">
      <div className="display-card" role="dialog" aria-label="Measure">
        <header>
          <span>Measure</span>
          <button type="button" aria-label="Close" onClick={close}>
            <X aria-hidden="true" />
          </button>
        </header>
        {each.length === 0 && <p>Pick a face or an edge, then a second to measure between them</p>}
        {(each.length > 1 ? ["Pick 1", "Pick 2"] : ["Picked"].slice(0, each.length)).map(
          (name, at) => (
            <p key={name}>
              <span>{name}</span>
              <output>{each[at] || "No size of its own"}</output>
            </p>
          ),
        )}
        {between && (
          <p>
            <span>{between.name}</span>
            <output>{between.text}</output>
          </p>
        )}
        {between?.angle && (
          <p>
            <span>Angle</span>
            <output>{between.angle}</output>
          </p>
        )}
      </div>
    </div>
  );
}
