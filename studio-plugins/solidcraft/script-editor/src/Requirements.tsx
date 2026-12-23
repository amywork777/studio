import { useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import type { Requirement } from "../../../../apps/web/src/components/workbench/solidcraft/projection";
import { placeCallouts, type Chip, type Placed, type Point } from "./overlay";
import { pmiCallout, PmiGlyph, readXbfPmi, type PmiCallout } from "./pmi";
import type { SolidCraft } from "./runtime";

export interface RequirementsHandle {
  /** The view moved. */
  follow: () => void;
}

function Callout({ callout }: { callout: PmiCallout }) {
  if (callout.kind === "frame")
    return (
      <>
        <span>
          <PmiGlyph name={callout.characteristic} aria-hidden="true" />
        </span>
        <span>
          {callout.diameter && <PmiGlyph name="diameter" aria-hidden="true" />}
          {callout.value}
        </span>
        {callout.datums?.map((datum) => (
          <span key={datum}>{datum}</span>
        ))}
      </>
    );
  return (
    <span data-basic={callout.basic || undefined}>
      {callout.kind === "datum"
        ? callout.letter
        : callout.kind === "note"
          ? `Note ${callout.number}`
          : callout.text}
    </span>
  );
}

/** The script's tolerances, datums and notes over the model. */
export function Requirements({
  app,
  path,
  requirements,
  pick,
  ref,
}: {
  app: SolidCraft;
  path: string;
  requirements: readonly Requirement[];
  pick: (chip: Chip) => void;
  ref: Ref<RequirementsHandle>;
}) {
  const [placed, setPlaced] = useState<Placed[]>([]);
  const asking = useRef<"idle" | "busy" | "again">("idle");
  const callouts = useMemo(() => {
    const { entries } = readXbfPmi({ pmi: requirements });
    return new Map(entries.map((entry) => [entry.id, pmiCallout(entry)] as const));
  }, [requirements]);
  const follow = async () => {
    if (asking.current !== "idle") {
      asking.current = "again";
      return;
    }
    asking.current = "busy";
    try {
      const points = requirements.flatMap(({ at }) =>
        at.flatMap(({ point, normal }) => [
          point,
          point.map((value, axis) => value + 10 * normal[axis]!) as typeof point,
        ]),
      );
      const screen = await app.request<(Point | null)[]>("ui.worldToScreen", { points });
      setPlaced(placeCallouts(requirements, screen));
    } catch {
      setPlaced([]);
    }
    const again = (asking.current as string) === "again";
    asking.current = "idle";
    if (again) void follow();
  };
  useImperativeHandle(ref, () => ({ follow: () => void follow() }));
  return (
    <div className="requirements" aria-label="Tolerances">
      <svg aria-hidden="true">
        {placed.flatMap(({ id, label, ends }) =>
          ends.map((end) => (
            <g key={`${id}:${end.join()}`}>
              <line x1={label[0]} y1={label[1]} x2={end[0]} y2={end[1]} />
              <circle cx={end[0]} cy={end[1]} r={2} />
            </g>
          )),
        )}
      </svg>
      {placed.map(({ id, label }) => {
        const callout = callouts.get(id);
        if (!callout || callout.kind === "general_profile") return null;
        return (
          <button
            type="button"
            key={id}
            className="requirement"
            style={{ left: label[0], top: label[1] }}
            data-tip={callout.title}
            aria-label={`${callout.title}: ${callout.text}`}
            onClick={() =>
              pick({
                reference: `${path} requirement "${id}"`,
                label: callout.kind === "datum" ? callout.text : `${callout.title} ${callout.text}`,
              })
            }
          >
            <Callout callout={callout} />
          </button>
        );
      })}
    </div>
  );
}
