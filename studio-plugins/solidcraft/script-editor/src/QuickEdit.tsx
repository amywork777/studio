import { useImperativeHandle, useRef, useState, type Ref } from "react";
import type { ScriptSnapshot } from "../../../../apps/web/src/components/workbench/solidcraft/scriptPart";
import {
  partDimensions,
  type PartDesign,
  type PartDimension,
  type PickedItem,
} from "../../../../apps/web/src/components/workbench/solidcraft/partDimensions";
import type { Point } from "./overlay";
import type { SolidCraft } from "./runtime";

export interface QuickEditHandle {
  /** The view moved. */
  follow: () => void;
  /** What is picked, or the model, may have changed. */
  look: () => Promise<void>;
}

interface Size extends PartDimension {
  /** What sets it, where the script gives it as a formula. */
  readonly formula: string | undefined;
}

interface Shown {
  readonly key: string;
  readonly sizes: readonly Size[];
}
/** How far SolidCraft's Browser reaches over the model. */
const TREE = 250;
const nothing: Shown = { key: "", sizes: [] };

/** The sizes of what is picked, on the model. Click one and type to change it, as in SolidWorks. */
export function QuickEdit({
  app,
  native,
  change,
  beside,
  ref,
}: {
  app: SolidCraft;
  native: ScriptSnapshot["native"];
  change: (param: string, value: string) => Promise<void>;
  /** The Browser covers the left of the model. */
  beside: boolean;
  ref: Ref<QuickEditHandle>;
}) {
  const [shown, setShown] = useState(nothing);
  const [screen, setScreen] = useState<readonly (Point | null)[]>([]);
  const [open, setOpen] = useState<{
    id: string;
    text: string;
    problem?: string;
    busy?: boolean;
  }>();
  const current = useRef(nothing);
  const following = useRef<"idle" | "busy" | "again">("idle");

  const follow = async () => {
    if (following.current !== "idle") {
      following.current = "again";
      return;
    }
    following.current = "busy";
    const { sizes } = current.current;
    if (sizes.length) {
      const points = sizes.flatMap(({ anchor, lines }) => [anchor, ...lines.flat()]);
      const next = await app
        .request<(Point | null)[]>("ui.worldToScreen", { points })
        .catch(() => []);
      if (sizes === current.current.sizes) {
        setShown(current.current);
        setScreen(next);
      }
    }
    const again = (following.current as string) === "again";
    following.current = "idle";
    if (again) void follow();
  };

  const look = async () => {
    const [{ items }, document, { dialog }] = await Promise.all([
      app.request<{ items: PickedItem[] }>("engine.execute", {
        command: "selection.get",
        params: { detail: true },
      }),
      app.request<{
        revision: number;
        active_sketch?: number | null;
        params: { name: string; expression: string; value: number }[];
      }>("document.inspect", { measure: false, sketches: false }),
      app.request<{ dialog?: unknown }>("ui.selection"),
    ]);
    // One pick at a time: the sizes of several features lie over one another.
    const item = document.active_sketch == null && dialog == null ? items[0] : undefined;
    if (!item || items.length > 1) {
      if (current.current === nothing) return;
      current.current = nothing;
      setShown(nothing);
      setOpen(undefined);
      return;
    }
    const key = JSON.stringify([document.revision, item]);
    if (key === current.current.key) return;
    const { text } = await app.request<{ text: string }>("document.export");
    const params = new Map(document.params.map((param) => [param.name, param] as const));
    const values = Object.fromEntries(document.params.map(({ name, value }) => [name, value]));
    const sizes = partDimensions(JSON.parse(text) as PartDesign, values, item).map((size) => {
      const param = params.get(size.param ?? "");
      const formula =
        param && !Number.isFinite(Number(param.expression)) ? param.expression : undefined;
      // Setting a formula's result would change some other size it is worked out from.
      const settable =
        param &&
        !formula &&
        native?.parameters[param.name] &&
        Math.abs(param.value - size.value) < 1e-6;
      return { ...size, param: settable ? param.name : undefined, formula };
    });
    current.current = { key, sizes };
    setOpen((was) => (was && sizes.some(({ id }) => id === was.id) ? was : undefined));
    if (sizes.length) await follow();
    else setShown(current.current);
  };
  useImperativeHandle(ref, () => ({ follow: () => void follow(), look }));

  const submit = async (size: Size) => {
    const text = open!.text.trim();
    if (Number(text) === Number(size.value.toFixed(6)) && text) return setOpen(undefined);
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text))
      return setOpen({ ...open!, problem: "Enter a number" });
    setOpen({ id: size.id, text, busy: true });
    try {
      await change(size.param!, text);
      setOpen(undefined);
    } catch (problem) {
      setOpen({
        id: size.id,
        text,
        problem: problem instanceof Error ? problem.message.split("\n")[0]! : String(problem),
      });
    }
  };

  let next = 0;
  const labels: Point[] = [];
  const placed = shown.sizes.flatMap((size) => {
    const anchor = screen[next++];
    const lines = size.lines.map(() => [screen[next++], screen[next++]] as const);
    if (!anchor) return [];
    const at: Point = [beside ? Math.max(anchor[0], TREE + 26) : anchor[0], anchor[1]];
    while (labels.some(([x, y]) => Math.abs(x - at[0]) < 48 && Math.abs(y - at[1]) < 24))
      at[1] += 26;
    labels.push(at);
    return [{ size, at, lines }];
  });
  if (!placed.length) return null;
  return (
    <div className="quick-edit" role="group" aria-label="Sizes" data-beside={beside || undefined}>
      <svg aria-hidden="true">
        {placed.map(({ size, lines }) => (
          <path
            key={size.id}
            d={lines.map(([a, b]) => (a && b ? `M${a.join()}L${b.join()}` : "")).join("")}
          />
        ))}
      </svg>
      {placed.map(({ size, at: [left, top] }) => {
        const { id, label, param, formula } = size;
        const style = { left, top };
        if (open?.id === id)
          return (
            <form
              key={id}
              className="size"
              style={style}
              data-tip={open.problem}
              data-wrong={open.problem ? "" : undefined}
              onSubmit={(event) => {
                event.preventDefault();
                void submit(size);
              }}
            >
              <input
                autoFocus
                inputMode="decimal"
                aria-label={`Size ${label}`}
                aria-invalid={Boolean(open.problem)}
                readOnly={open.busy}
                value={open.text}
                onFocus={(event) => event.target.select()}
                onChange={(event) => setOpen({ id, text: event.target.value })}
                onBlur={() => !open.busy && setOpen(undefined)}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Escape") setOpen(undefined);
                }}
              />
            </form>
          );
        return (
          <button
            key={id}
            type="button"
            className="size"
            style={style}
            aria-disabled={!param}
            data-tip={
              param ? "Click to change" : formula ? `Set by ${formula}` : "Set in the script"
            }
            onClick={() => param && setOpen({ id, text: String(Number(size.value.toFixed(6))) })}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
