// @effect-diagnostics nodeBuiltinImport:off - a build script over files, as the shell script it serves.
/**
 * Studio's icons for SolidCraft's part editor, in place of its brand-licensed artwork: lucide's shapes
 * (Studio's lucide-react) where lucide has the thing, the CAD ones drawn here in lucide's manner, all
 * written in SolidCraft's SVG subset (its `icon-svg` crate). `run` covers every master or stops.
 */
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

type Attrs = Readonly<Record<string, string | number>>;
/** An SVG element in the 24 grid, as lucide-react keeps its icons. */
export type IconNode = readonly [tag: string, attrs: Attrs];
type Placed = {
  readonly nodes: ReadonlyArray<IconNode>;
  readonly x: number;
  readonly y: number;
  readonly s: number;
};
type Icon = ReadonlyArray<Placed>;

const ROOT = NodePath.join(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");
// The lucide-react the web app uses, whatever pnpm calls its folder.
const LUCIDE = NodePath.join(
  NodePath.dirname(
    NodeModule.createRequire(NodePath.join(ROOT, "apps/web/package.json")).resolve("lucide-react"),
  ),
  "../esm/icons",
);

const lucideNodes = new Map<string, ReadonlyArray<IconNode>>();
/** A lucide icon's elements, read from lucide-react's own module (its `__iconNode`). */
export function lucide(name: string): ReadonlyArray<IconNode> {
  const known = lucideNodes.get(name);
  if (known !== undefined) return known;
  let source: string;
  try {
    source = NodeFS.readFileSync(NodePath.join(LUCIDE, `${name}.js`), "utf8");
  } catch {
    throw new Error(`lucide has no icon ${name}`);
  }
  // An old name is a module that re-exports the icon under its new one.
  const renamed = /export \{ default \} from '\.\/([\w-]+)\.js';/.exec(source)?.[1];
  if (renamed !== undefined) return lucide(renamed);
  const found = /const __iconNode = (\[[\s\S]*?\]);\nconst /.exec(source);
  if (found?.[1] === undefined) throw new Error(`lucide's ${name} is not in the expected form`);
  const nodes = (new Function(`return ${found[1]};`) as () => IconNode[])().map(
    ([tag, { key: _key, ...attrs }]) => [tag, attrs] as IconNode,
  );
  lucideNodes.set(name, nodes);
  return nodes;
}

const GRID = 64 / 24;
const STROKE = 2;
const KNOCKOUT = "#ffffff";

const num = (value: number) => {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};

/** A path's `d` as absolute `M L C Q A Z`, each point mapped by `at` and each radius scaled by `s`. */
export function absolutePath(
  d: string,
  at: (x: number, y: number) => [number, number],
  s: number,
): string {
  let i = 0;
  const skip = () => {
    while (i < d.length && /[\s,]/.test(d[i] ?? "")) i += 1;
  };
  const atNumber = () => {
    skip();
    return i < d.length && /[-+.\d]/.test(d[i] ?? "");
  };
  const read = () => {
    skip();
    const found = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(d.slice(i));
    if (found === null) throw new Error(`path: a number expected at ${i} in ${d}`);
    i += found[0].length;
    return Number(found[0]);
  };
  const flag = () => {
    skip();
    const c = d[i];
    if (c !== "0" && c !== "1") throw new Error(`path: an arc flag expected at ${i} in ${d}`);
    i += 1;
    return c;
  };
  const out: string[] = [];
  const point = (x: number, y: number) => at(x, y).map(num).join(" ");
  let [x, y, startX, startY] = [0, 0, 0, 0];
  let last: { kind: "C" | "Q"; x: number; y: number } | null = null;
  let cmd = "";
  while (true) {
    skip();
    if (i >= d.length) break;
    const c = d[i] ?? "";
    if (/[a-zA-Z]/.test(c)) {
      cmd = c;
      i += 1;
    } else if (cmd === "") throw new Error(`path: no command at ${i} in ${d}`);
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case "M": {
        x = ox + read();
        y = oy + read();
        [startX, startY] = [x, y];
        out.push(`M${point(x, y)}`);
        last = null;
        cmd = rel ? "l" : "L";
        break;
      }
      case "L":
      case "H":
      case "V": {
        const upper = cmd.toUpperCase();
        if (upper !== "V") x = ox + read();
        if (upper !== "H") y = oy + read();
        out.push(`L${point(x, y)}`);
        last = null;
        break;
      }
      case "C":
      case "S": {
        let c1x: number;
        let c1y: number;
        if (cmd.toUpperCase() === "C") {
          c1x = ox + read();
          c1y = oy + read();
        } else {
          c1x = last?.kind === "C" ? 2 * x - last.x : x;
          c1y = last?.kind === "C" ? 2 * y - last.y : y;
        }
        const c2x = ox + read();
        const c2y = oy + read();
        x = ox + read();
        y = oy + read();
        out.push(`C${point(c1x, c1y)} ${point(c2x, c2y)} ${point(x, y)}`);
        last = { kind: "C", x: c2x, y: c2y };
        break;
      }
      case "Q":
      case "T": {
        let cx: number;
        let cy: number;
        if (cmd.toUpperCase() === "Q") {
          cx = ox + read();
          cy = oy + read();
        } else {
          cx = last?.kind === "Q" ? 2 * x - last.x : x;
          cy = last?.kind === "Q" ? 2 * y - last.y : y;
        }
        x = ox + read();
        y = oy + read();
        out.push(`Q${point(cx, cy)} ${point(x, y)}`);
        last = { kind: "Q", x: cx, y: cy };
        break;
      }
      case "A": {
        const rx = read();
        const ry = read();
        const rotation = read();
        const large = flag();
        const sweep = flag();
        x = ox + read();
        y = oy + read();
        out.push(
          `A${num(rx * s)} ${num(ry * s)} ${num(rotation)} ${large} ${sweep} ${point(x, y)}`,
        );
        last = null;
        break;
      }
      case "Z": {
        out.push("Z");
        [x, y] = [startX, startY];
        last = null;
        cmd = "";
        break;
      }
      default:
        throw new Error(`path: command ${cmd} is not supported`);
    }
    if (cmd !== "" && !atNumber() && i < d.length && !/[a-zA-Z]/.test(d[i] ?? "")) break;
  }
  return out.join("");
}

const value = (attrs: Attrs, name: string, fallback = 0) => Number(attrs[name] ?? fallback);

/** One element as a path `d` (or a circle), in the 24 grid. */
function shapeOf(tag: string, a: Attrs): { d: string } | { cx: number; cy: number; r: number } {
  const points = () =>
    String(a.points ?? "")
      .trim()
      .split(/[\s,]+/)
      .map(Number);
  switch (tag) {
    case "path":
      return { d: String(a.d) };
    case "circle":
      return { cx: value(a, "cx"), cy: value(a, "cy"), r: value(a, "r") };
    case "line":
      return { d: `M${a.x1} ${a.y1}L${a.x2} ${a.y2}` };
    case "ellipse": {
      const [cx, cy, rx, ry] = [value(a, "cx"), value(a, "cy"), value(a, "rx"), value(a, "ry")];
      return {
        d: `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`,
      };
    }
    case "polyline":
    case "polygon": {
      const p = points();
      let d = "";
      for (let k = 0; k + 1 < p.length; k += 2) d += `${k === 0 ? "M" : "L"}${p[k]} ${p[k + 1]}`;
      return { d: tag === "polygon" ? `${d}Z` : d };
    }
    case "rect": {
      const [x, y, w, h] = [value(a, "x"), value(a, "y"), value(a, "width"), value(a, "height")];
      const r = Math.min(value(a, "rx", value(a, "ry")), w / 2, h / 2);
      if (r <= 0) return { d: `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z` };
      return {
        d:
          `M${x + r} ${y}L${x + w - r} ${y}A${r} ${r} 0 0 1 ${x + w} ${y + r}L${x + w} ${y + h - r}` +
          `A${r} ${r} 0 0 1 ${x + w - r} ${y + h}L${x + r} ${y + h}A${r} ${r} 0 0 1 ${x} ${y + h - r}` +
          `L${x} ${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`,
      };
    }
    default:
      throw new Error(`element <${tag}> is not drawn`);
  }
}

const PAINTS = new Set(["none", "currentColor", KNOCKOUT]);

/** An icon as one SolidCraft master: the 64 grid, its subset, one colour. */
export function iconSvg(icon: Icon): string {
  const out: string[] = [];
  for (const placed of icon) {
    const s = placed.s * GRID;
    const at = (x: number, y: number): [number, number] => [
      (placed.x + x * placed.s) * GRID,
      (placed.y + y * placed.s) * GRID,
    ];
    for (const [tag, a] of placed.nodes) {
      const fill = String(a.fill ?? "none");
      const stroke = String(a.stroke ?? "currentColor");
      if (!PAINTS.has(fill) || !PAINTS.has(stroke))
        throw new Error(`a colour of its own: ${fill} ${stroke}`);
      const extra: string[] = [`fill="${fill}"`, `stroke="${stroke}"`];
      if (stroke !== "none")
        extra.push(`stroke-width="${num(value(a, "stroke-width", STROKE) * GRID)}"`);
      if (a["stroke-dasharray"] !== undefined)
        extra.push(
          `stroke-dasharray="${String(a["stroke-dasharray"])
            .split(/[\s,]+/)
            .map((part) => num(Number(part) * GRID))
            .join(" ")}"`,
        );
      if (a.opacity !== undefined) extra.push(`opacity="${num(Number(a.opacity))}"`);
      if (a["fill-rule"] === "evenodd") extra.push(`fill-rule="evenodd"`);
      const shape = shapeOf(tag, a);
      if ("d" in shape) {
        out.push(`<path d="${absolutePath(shape.d, at, s)}" ${extra.join(" ")}/>`);
      } else {
        const [cx, cy] = at(shape.cx, shape.cy);
        out.push(
          `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(shape.r * s)}" ${extra.join(" ")}/>`,
        );
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${out.join("")}</svg>\n`;
}

const P = (d: string, a: Attrs = {}): IconNode => ["path", { d, ...a }];
const O = (cx: number, cy: number, r: number, a: Attrs = {}): IconNode => [
  "circle",
  { cx, cy, r, ...a },
];
const E = (cx: number, cy: number, rx: number, ry: number, a: Attrs = {}): IconNode => [
  "ellipse",
  { cx, cy, rx, ry, ...a },
];
const R = (x: number, y: number, w: number, h: number, rx = 0, a: Attrs = {}): IconNode => [
  "rect",
  { x, y, width: w, height: h, rx, ...a },
];
const DASH: Attrs = { "stroke-dasharray": "2.5 3" };
const DASHDOT: Attrs = { "stroke-dasharray": "5 2.5 0.5 2.5" };
const SOLID: Attrs = { fill: "currentColor" };
const SHADE: Attrs = { fill: "currentColor", stroke: "none", opacity: 0.22 };
const THIN: Attrs = { "stroke-width": 1.5 };
/** A point as sketches mark one. */
const dot = (x: number, y: number) => O(x, y, 1.6, { fill: "currentColor", stroke: "none" });
const line = (...xy: number[]) => {
  let d = "";
  for (let k = 0; k + 1 < xy.length; k += 2) d += `${k === 0 ? "M" : "L"}${xy[k]} ${xy[k + 1]}`;
  return d;
};
/** A polyline through the points, with the drawing's attributes last where it has any. */
const L = (...args: ReadonlyArray<number | Attrs>) => {
  const last = args.at(-1);
  const attrs = typeof last === "object" ? last : {};
  return P(line(...args.filter((arg): arg is number => typeof arg === "number")), attrs);
};
const Z = (a: Attrs, ...xy: number[]) => P(`${line(...xy)}Z`, a);

/** An isometric projection: x and y run down-right and down-left, z up. */
const iso =
  (cx: number, cy: number, k: number) =>
  (x: number, y: number, z: number): [number, number] => [
    cx + (x - y) * 0.866 * k,
    cy + (x + y) * 0.5 * k - z * k,
  ];
type Iso = ReturnType<typeof iso>;
type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];
const poly = (p: Iso, pts: ReadonlyArray<readonly [number, number, number]>, close = false) =>
  `${pts.map(([x, y, z], k) => `${k === 0 ? "M" : "L"}${p(x, y, z).map(num).join(" ")}`).join("")}${close ? "Z" : ""}`;

/** A box's visible edges: its silhouette and the three edges meeting at its nearest top corner. */
function box(p: Iso, [x0, y0, z0]: Vec3, [x1, y1, z1]: Vec3, a: Attrs = {}) {
  const v = (x = 0, y = 0, z = 0) => [x, y, z] as const;
  return [
    P(
      poly(
        p,
        [
          v(x0, y0, z1),
          v(x1, y0, z1),
          v(x1, y0, z0),
          v(x1, y1, z0),
          v(x0, y1, z0),
          v(x0, y1, z1),
        ].map(([x, y, z]) => [x, y, z] as const),
        true,
      ),
      a,
    ),
    P(
      poly(p, [
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y0, z1],
      ]),
      a,
    ),
    P(
      poly(p, [
        [x1, y1, z1],
        [x1, y1, z0],
      ]),
      a,
    ),
  ];
}
/** A box's top face, shaded: the face an operation adds or changes. */
const topFace = (p: Iso, [x0, y0]: Vec2, [x1, y1]: Vec2, z: number) =>
  P(
    poly(
      p,
      [
        [x0, y0, z],
        [x1, y0, z],
        [x1, y1, z],
        [x0, y1, z],
      ],
      true,
    ),
    SHADE,
  );
/** A flat rectangle on the ground (z = 0): a plane or a sheet. */
const flat = (p: Iso, [x0, y0]: Vec2, [x1, y1]: Vec2, z = 0, a: Attrs = {}) =>
  P(
    poly(
      p,
      [
        [x0, y0, z],
        [x1, y0, z],
        [x1, y1, z],
        [x0, y1, z],
      ],
      true,
    ),
    a,
  );
/** A horizontal circle seen isometrically: an ellipse. */
const isoCircle = (
  p: Iso,
  x: number,
  y: number,
  z: number,
  r: number,
  k: number,
  a: Attrs = {},
) => {
  const [cx, cy] = p(x, y, z);
  return E(cx, cy, r * k * Math.sqrt(1.5), r * k * Math.SQRT1_2, a);
};
/** The front half of a horizontal isometric circle, left to right. */
const isoHalf = (p: Iso, x: number, y: number, z: number, r: number, k: number, a: Attrs = {}) => {
  const [cx, cy] = p(x, y, z);
  const rx = r * k * Math.sqrt(1.5);
  const ry = r * k * Math.SQRT1_2;
  return P(`M${num(cx - rx)} ${num(cy)}A${num(rx)} ${num(ry)} 0 0 0 ${num(cx + rx)} ${num(cy)}`, a);
};
/** An upright cylinder. */
function cylinder(
  p: Iso,
  x: number,
  y: number,
  z0: number,
  z1: number,
  r: number,
  k: number,
  a: Attrs = {},
) {
  const [bx, by] = p(x, y, z0);
  const [tx, ty] = p(x, y, z1);
  const rx = r * k * Math.sqrt(1.5);
  return [
    isoCircle(p, x, y, z1, r, k, a),
    isoHalf(p, x, y, z0, r, k, a),
    L(bx - rx, by, tx - rx, ty),
    L(bx + rx, by, tx + rx, ty),
  ];
}

const arrowHead = (x: number, y: number, angle: number, size = 3): IconNode => {
  const a1 = angle + Math.PI * 0.8;
  const a2 = angle - Math.PI * 0.8;
  return P(
    `M${num(x + size * Math.cos(a1))} ${num(y + size * Math.sin(a1))}L${num(x)} ${num(y)}L${num(x + size * Math.cos(a2))} ${num(y + size * Math.sin(a2))}`,
  );
};
/** A straight arrow from one point to another. */
const arrow = (x1: number, y1: number, x2: number, y2: number, size = 3) => [
  L(x1, y1, x2, y2),
  arrowHead(x2, y2, Math.atan2(y2 - y1, x2 - x1), size),
];
/** An arrow on a circular arc around (cx, cy), from angle a0 to a1 (degrees, clockwise on screen). */
function turn(cx: number, cy: number, r: number, a0: number, a1: number, ry = r) {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const pt = (deg: number): [number, number] => [
    cx + r * Math.cos(rad(deg)),
    cy + ry * Math.sin(rad(deg)),
  ];
  const [sx, sy] = pt(a0);
  const [ex, ey] = pt(a1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  const sweep = a1 > a0 ? 1 : 0;
  const [px, py] = pt(a1 - (a1 > a0 ? 8 : -8));
  return [
    P(`M${num(sx)} ${num(sy)}A${num(r)} ${num(ry)} 0 ${large} ${sweep} ${num(ex)} ${num(ey)}`),
    arrowHead(ex, ey, Math.atan2(ey - py, ex - px), 2.8),
  ];
}

const place = (nodes: ReadonlyArray<IconNode>, x = 0, y = 0, s = 1): Placed => ({ nodes, x, y, s });
/** An icon: lucide's names and drawn elements, full size. */
const icon = (...parts: ReadonlyArray<string | IconNode | ReadonlyArray<IconNode>>): Icon => {
  const drawn: IconNode[] = [];
  const out: Placed[] = [];
  for (const part of parts) {
    if (typeof part === "string") out.push(place(lucide(part)));
    else if (typeof part[0] === "string") drawn.push(part as IconNode);
    else drawn.push(...(part as ReadonlyArray<IconNode>));
  }
  return drawn.length === 0 ? out : [...out, place(drawn)];
};
/** A small lucide icon (or drawn elements) in the bottom-right corner, cut clear of what is under it. */
const badge = (base: Icon, mark: string | ReadonlyArray<IconNode>): Icon => [
  ...base,
  place([O(18, 18, 7.4, { fill: KNOCKOUT, stroke: KNOCKOUT })]),
  place(typeof mark === "string" ? lucide(mark) : mark, 12.4, 12.4, 0.48),
];
const with_ = (name: string, mark: string | ReadonlyArray<IconNode>) => badge(icon(name), mark);

const K = 9.5;
const p0 = iso(12, 13.5, K);
const block = (h = 0.75, a: Attrs = {}) => box(p0, [0, 0, 0], [1, 1, h], a);
const slab = (h = 0.3) => box(p0, [0, 0, 0], [1, 1, h]);
const upArrow = (x: number, y0: number, y1: number) => arrow(x, y0, x, y1, 2.6);

const solids = {
  body: icon(block(), topFace(p0, [0, 0], [1, 1], 0.75)),
  box: icon("box"),
  cylinder: icon(cylinder(iso(12, 15, 9), 0, 0, -0.45, 0.6, 0.62, 9)),
  sphere: icon(O(12, 12, 9), E(12, 12, 9, 3.2, DASH)),
  cone: icon(E(12, 18, 8, 3), P("M4 18L12 3L20 18")),
  torus: icon(E(12, 13, 10, 6), E(12, 12.2, 4.4, 2.1)),
  wedge: icon(
    P(
      poly(
        p0,
        [
          [0, 0, 0.8],
          [1, 0, 0],
          [1, 1, 0],
          [0, 1, 0],
          [0, 1, 0.8],
        ],
        true,
      ),
    ),
    P(
      poly(p0, [
        [0, 1, 0.8],
        [1, 1, 0],
      ]),
    ),
    P(
      poly(p0, [
        [0, 0, 0.8],
        [0, 1, 0.8],
      ]),
    ),
  ),
  boss: icon(slab(0.28), cylinder(iso(12, 13.5, K), 0.5, 0.5, 0.28, 1.05, 0.26, K)),
  extrude: icon(
    flat(p0, [0, 0], [1, 1], 0, DASH),
    box(p0, [0.15, 0.15, 0], [0.85, 0.85, 0.55]),
    upArrow(12, 7, 1.8),
  ),
  extrude_cut: icon(
    block(0.6),
    P(
      poly(
        p0,
        [
          [0.3, 0.3, 0.6],
          [0.7, 0.3, 0.6],
          [0.7, 0.7, 0.6],
          [0.3, 0.7, 0.6],
        ],
        true,
      ),
      SHADE,
    ),
    P(
      poly(
        p0,
        [
          [0.3, 0.3, 0.6],
          [0.7, 0.3, 0.6],
          [0.7, 0.7, 0.6],
          [0.3, 0.7, 0.6],
        ],
        true,
      ),
    ),
    arrow(12, 1.5, 12, 7.2, 2.6),
  ),
  revolve: icon(L(12, 2, 12, 22, DASHDOT), R(14, 4, 6, 9, 1), turn(12, 18, 8.5, 15, 165, 3)),
  sweep: icon(
    P("M4 19c4 0 5-12 10-12s5 4 6 4", DASH),
    E(6, 17.5, 2.2, 3.4),
    arrowHead(20, 11, -0.1, 2.6),
  ),
  loft: icon(E(12, 19, 8, 2.6), R(8.5, 3.5, 7, 4, 1), L(4, 19, 8.5, 5.5), L(20, 19, 15.5, 5.5)),
  chamfer: icon(
    P(
      poly(
        p0,
        [
          [0, 0, 0.75],
          [0.7, 0, 0.75],
          [1, 0, 0.45],
          [1, 0, 0],
          [1, 1, 0],
          [0, 1, 0],
          [0, 1, 0.75],
        ],
        true,
      ),
    ),
    P(
      poly(p0, [
        [0, 1, 0.75],
        [0.7, 1, 0.75],
        [1, 1, 0.45],
        [1, 0, 0.45],
      ]),
    ),
    P(
      poly(p0, [
        [0.7, 1, 0.75],
        [0.7, 0, 0.75],
      ]),
    ),
    P(
      poly(p0, [
        [1, 1, 0.45],
        [1, 1, 0],
      ]),
    ),
    P(
      poly(
        p0,
        [
          [0.7, 0, 0.75],
          [1, 0, 0.45],
          [1, 1, 0.45],
          [0.7, 1, 0.75],
        ],
        true,
      ),
      SHADE,
    ),
  ),
  fillet: icon(
    P(
      `${poly(p0, [
        [0, 1, 0.75],
        [0, 0, 0.75],
        [0.6, 0, 0.75],
      ])}Q${p0(1, 0, 0.75).map(num).join(" ")} ${p0(1, 0, 0.35).map(num).join(" ")}${poly(p0, [
        [1, 0, 0],
        [1, 1, 0],
        [0, 1, 0],
      ]).replace("M", "L")}Z`,
    ),
    P(
      `${poly(p0, [
        [0, 1, 0.75],
        [0.6, 1, 0.75],
      ])}Q${p0(1, 1, 0.75).map(num).join(" ")} ${p0(1, 1, 0.35).map(num).join(" ")}L${p0(1, 1, 0).map(num).join(" ")}`,
    ),
    P(`M${p0(0.6, 1, 0.75).map(num).join(" ")}L${p0(0.6, 0, 0.75).map(num).join(" ")}`, THIN),
    P(`M${p0(1, 1, 0.35).map(num).join(" ")}L${p0(1, 0, 0.35).map(num).join(" ")}`, THIN),
  ),
  shell: icon(
    block(0.75),
    P(
      poly(
        p0,
        [
          [0.18, 0.18, 0.75],
          [0.82, 0.18, 0.75],
          [0.82, 0.82, 0.75],
          [0.18, 0.82, 0.75],
        ],
        true,
      ),
    ),
    P(
      poly(p0, [
        [0.18, 0.18, 0.75],
        [0.18, 0.18, 0.2],
        [0.82, 0.18, 0.2],
      ]),
      THIN,
    ),
    P(
      poly(p0, [
        [0.18, 0.18, 0.2],
        [0.18, 0.82, 0.2],
      ]),
      THIN,
    ),
  ),
  hole: icon(
    slab(0.4),
    isoCircle(p0, 0.5, 0.5, 0.4, 0.24, K),
    P(
      poly(p0, [
        [0.5, 0.5, 0.4],
        [0.5, 0.5, -0.3],
      ]),
      DASHDOT,
    ),
  ),
  draft: icon(
    P(
      poly(
        p0,
        [
          [0.15, 0.15, 0.75],
          [0.85, 0.15, 0.75],
          [1, 0, 0],
          [1, 1, 0],
          [0, 1, 0],
          [0.15, 0.85, 0.75],
        ],
        true,
      ),
    ),
    P(
      poly(p0, [
        [0.15, 0.85, 0.75],
        [0.85, 0.85, 0.75],
        [0.85, 0.15, 0.75],
      ]),
    ),
    P(
      poly(p0, [
        [0.85, 0.85, 0.75],
        [1, 1, 0],
      ]),
    ),
  ),
  dome: icon(
    slab(0.35),
    P(`M${p0(0, 1, 0.35).map(num).join(" ")}`.replace(/.*/, () => "M5.4 13.6C6 6 18 6 18.6 13.6")),
  ),
  rib: icon(
    P(
      poly(
        p0,
        [
          [0, 0, 0.9],
          [0.2, 0, 0.9],
          [0.2, 0, 0.2],
          [1, 0, 0.2],
          [1, 0, 0],
          [1, 1, 0],
          [0, 1, 0],
          [0, 1, 0.9],
        ],
        true,
      ),
    ),
    P(
      poly(p0, [
        [0, 1, 0.9],
        [0.2, 1, 0.9],
        [0.2, 0, 0.9],
      ]),
    ),
    P(
      poly(p0, [
        [0.2, 1, 0.9],
        [0.2, 1, 0.2],
        [1, 1, 0.2],
        [1, 0, 0.2],
      ]),
    ),
    P(
      poly(
        p0,
        [
          [0.2, 0.42, 0.75],
          [0.75, 0.42, 0.2],
          [0.75, 0.58, 0.2],
          [0.2, 0.58, 0.75],
        ],
        true,
      ),
      SHADE,
    ),
  ),
  web: icon(
    P(
      poly(
        p0,
        [
          [0, 0, 0.9],
          [0.15, 0, 0.9],
          [0.15, 1, 0.9],
          [0, 1, 0.9],
        ],
        true,
      ),
    ),
    P(
      poly(
        p0,
        [
          [0.85, 0, 0.9],
          [1, 0, 0.9],
          [1, 1, 0.9],
          [0.85, 1, 0.9],
        ],
        true,
      ),
    ),
    P(
      poly(
        p0,
        [
          [0.15, 0.45, 0.6],
          [0.85, 0.45, 0.6],
          [0.85, 0.55, 0.6],
          [0.15, 0.55, 0.6],
        ],
        true,
      ),
      SHADE,
    ),
    flat(p0, [0, 0], [1, 1]),
  ),
  emboss: icon(slab(0.3), box(p0, [0.3, 0.3, 0.3], [0.7, 0.7, 0.55])),
  thicken: icon(
    P("M3 15c4-5 14-5 18 0"),
    P("M3 19c4-5 14-5 18 0", DASH),
    L(3, 15, 3, 19),
    L(21, 15, 21, 19),
    arrow(12, 11, 12, 6, 2.4),
  ),
  presspull: icon(
    block(0.5),
    topFace(p0, [0, 0], [1, 1], 0.5),
    arrow(12, 7, 12, 1.6, 2.4),
    arrow(12, 7, 12, 11, 0),
  ),
  combine: icon(
    box(iso(10, 13, 7), [0, 0, 0], [1, 1, 0.8]),
    box(iso(14.5, 12, 7), [0, 0, 0], [1, 1, 0.8]),
  ),
  intersect: icon(
    O(9, 12, 6.5, DASH),
    O(15, 12, 6.5, DASH),
    P("M12 6.4a6.5 6.5 0 0 1 0 11.2a6.5 6.5 0 0 1 0-11.2Z", SOLID),
  ),
  split_body: icon(
    block(0.75),
    P(
      poly(
        p0,
        [
          [0.5, -0.25, 1.05],
          [0.5, 1.25, 1.05],
          [0.5, 1.25, -0.3],
          [0.5, -0.25, -0.3],
        ],
        true,
      ),
      DASH,
    ),
  ),
  split_face: icon(
    block(0.75),
    P(
      poly(p0, [
        [0, 0.5, 0.75],
        [1, 0.5, 0.75],
        [1, 0.5, 0],
      ]),
      DASH,
    ),
  ),
  delete_face: badge(icon(block(0.75), topFace(p0, [0, 0], [1, 1], 0.75)), "x"),
  replace_face: badge(icon(block(0.75), topFace(p0, [0, 0], [1, 1], 0.75)), "arrow-left-right"),
  offset_face: icon(block(0.55), flat(p0, [0, 0], [1, 1], 0.95, DASH), arrow(12, 8, 12, 4, 2.2)),
  move: icon("move"),
  scale: icon("scaling"),
  mirror: icon("flip-horizontal-2"),
  thread: icon(
    L(9, 3, 9, 21),
    L(15, 3, 15, 21),
    ...[5, 9, 13, 17].map((y) => L(9, y + 2, 15, y)),
    L(9, 3, 15, 3),
    L(9, 21, 15, 21),
  ),
  screw: icon(
    P("M7 4h10v4H7z"),
    L(10, 8, 10, 21),
    L(14, 8, 14, 21),
    ...[10, 13.5, 17].map((y) => L(10, y + 2, 14, y)),
    P("M10 21l2 1.5 2-1.5"),
  ),
  fastener: icon("bolt"),
  gear: icon("cog"),
  bounding_solid: icon(block(0.9, DASH), O(12, 12.5, 4.5)),
  explode: icon(
    box(iso(8, 15, 5.5), [0, 0, 0], [1, 1, 0.8]),
    box(iso(16, 8, 5.5), [0, 0, 0], [1, 1, 0.8]),
    arrow(9.5, 9.5, 5, 5, 2.2),
    arrow(14.5, 14.5, 19, 19, 2.2),
  ),
  morph: icon("spline"),
  spun: icon("disc-3"),
  coil: icon(
    ...[0, 1, 2, 3].map((k) =>
      P(
        `M5 ${6 + k * 4}C5 ${4 + k * 4} 19 ${5 + k * 4} 19 ${7 + k * 4}C19 ${9 + k * 4} 5 ${8 + k * 4} 5 ${10 + k * 4}`,
      ),
    ),
  ),
  pipe: icon(
    P("M4 20V11a5 5 0 0 1 5-5h11"),
    E(6, 20, 2, 0.9),
    E(20, 8, 0.9, 2),
    P("M8 20v-9a1 1 0 0 1 1-1h11"),
  ),
  shaft_spline: icon(
    O(12, 12, 9),
    ...[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
      const r = (deg * Math.PI) / 180;
      return L(
        12 + 5.5 * Math.cos(r),
        12 + 5.5 * Math.sin(r),
        12 + 8 * Math.cos(r),
        12 + 8 * Math.sin(r),
      );
    }),
    O(12, 12, 5.5),
  ),
  rack_pinion: icon(
    O(12, 8.5, 5.5),
    ...[0, 60, 120, 180, 240, 300].map((deg) => {
      const r = (deg * Math.PI) / 180;
      return L(
        12 + 5.5 * Math.cos(r),
        8.5 + 5.5 * Math.sin(r),
        12 + 7.5 * Math.cos(r),
        8.5 + 7.5 * Math.sin(r),
      );
    }),
    P("M2 19h3l1-2h2l1 2h2l1-2h2l1 2h2l1-2h2l1 2h1"),
    L(2, 22, 22, 22),
  ),
  snap_fit: icon(L(4, 21, 4, 4), P("M4 4h6v10l3 3h-3v4"), L(4, 21, 10, 21)),
  tab_slot: icon(R(3, 13, 18, 6), P("M8 13V7h8v6"), P("M8 13h8", DASH)),
  finger_joint: icon(P("M3 5h4v4h4V5h4v4h4V5h2"), P("M3 5v14h18V9", {})),
  dogbone: icon(
    P("M4 20V9.5a2.5 2.5 0 1 0 5.5-5.5H20"),
    L(4, 4, 20, 4),
    L(4, 4, 4, 20),
    O(6.8, 6.8, 2.9, DASH),
  ),
  perforate: icon(
    R(3, 4, 18, 16, 1.5),
    ...[8, 12, 16].flatMap((x) => [9, 15].map((y) => O(x, y, 1.4))),
  ),
  press_in_hardware: icon(
    R(3, 14, 18, 6),
    cylinder(iso(12, 14, 7), 0, 0, 0, 1.2, 0.45, 7),
    L(12, 14, 12, 3),
  ),
  center_of_mass: icon(
    O(12, 12, 8),
    P("M12 4a8 8 0 0 1 8 8h-8Z", SOLID),
    P("M12 20a8 8 0 0 1-8-8h8Z", SOLID),
  ),
  airfoil: icon(P("M2 12c3-5 13-5 20 0c-7 2.5-17 3-20 0Z"), L(2, 12, 22, 12)),
  overhang_analysis: icon(P("M4 20h16"), P("M7 20V10h12v4H11v6"), P("M12 17l7-3", DASH)),
  print_face: icon(
    block(0.6),
    flat(p0, [-0.15, -0.15], [1.15, 1.15], -0.25, DASH),
    arrow(20.5, 5, 20.5, 12, 2.2),
  ),
  material: icon("gem"),
};

const sketch = {
  sketch: badge(icon(R(3, 3, 18, 18, 2, DASH), P("M6 17l4-8 4 5 4-7")), "pencil"),
  sketch3d: icon(
    L(4, 20, 4, 8),
    L(4, 20, 16, 20),
    L(4, 20, 12, 14),
    P("M7 8c6 0 3 9 13 6", { ...SOLID, fill: "none" }),
    dot(7, 8),
    dot(20, 14),
  ),
  line: icon(L(5, 19, 19, 5), dot(5, 19), dot(19, 5)),
  line_mid: icon(L(4, 20, 20, 4), dot(12, 12), dot(4, 20), dot(20, 4)),
  centerline: icon(L(3, 21, 21, 3)),
  construction: icon(P("M3 21L21 3", DASH), dot(3, 21), dot(21, 3)),
  circle: icon(O(12, 12, 8.5), dot(12, 12), L(12, 12, 18, 6)),
  circle2: icon(O(12, 12, 8.5), L(3.5, 12, 20.5, 12), dot(3.5, 12), dot(20.5, 12)),
  circle3: icon(O(12, 12, 8.5), dot(3.5, 12), dot(17.5, 5.5), dot(15, 20)),
  circle_tt: icon(O(12, 13, 6), L(2, 7, 22, 7), L(5.07, 2, 6, 21)),
  circle_ttt: icon(O(12, 14, 4.6), P("M12 3.4L22.2 20.6H1.8Z")),
  ellipse: icon(E(12, 12, 9.5, 5.5), dot(12, 12)),
  arc3: icon(P("M4 17A9 9 0 0 1 20 17"), dot(4, 17), dot(12, 7.6), dot(20, 17)),
  arc_center: icon(
    P("M5 18A8 8 0 0 1 19 10"),
    dot(12, 18),
    L(12, 18, 5, 18),
    L(12, 18, 19, 10),
    dot(5, 18),
    dot(19, 10),
  ),
  arc_tangent: icon(L(3, 18, 12, 18), P("M12 18a6 6 0 0 0 6-6V5"), dot(12, 18), dot(18, 5)),
  arc_slot: icon(
    P("M5 17A9 9 0 0 1 19 17"),
    P(
      "M2.4 17a11.6 11.6 0 0 1 19.2 0a2.6 2.6 0 0 1-4.3 0a6.6 6.6 0 0 0-10.6 0a2.6 2.6 0 0 1-4.3 0Z",
    ),
  ),
  arc_slot_center: icon(
    P(
      "M2.4 17a11.6 11.6 0 0 1 19.2 0a2.6 2.6 0 0 1-4.3 0a6.6 6.6 0 0 0-10.6 0a2.6 2.6 0 0 1-4.3 0Z",
    ),
    dot(12, 22),
  ),
  slot: icon(R(2.5, 8, 19, 8, 4), dot(6.5, 12), dot(17.5, 12)),
  slot_center: icon(R(2.5, 8, 19, 8, 4), dot(12, 12), P("M6.5 12h11", DASH)),
  slot_overall: icon(
    R(2.5, 8, 19, 8, 4),
    P("M2.5 19h19", THIN),
    P("M2.5 17.5v3M21.5 17.5v3", THIN),
  ),
  rect: icon(R(4, 6, 16, 12), dot(4, 18), dot(20, 6)),
  rect3: icon(P("M4 15L10 4L20 9.5L14 20.5Z"), dot(4, 15), dot(10, 4), dot(20, 9.5)),
  rect_center: icon(R(4, 6, 16, 12), dot(12, 12), dot(20, 6)),
  rect_edge_center: icon(R(4, 6, 16, 12), dot(12, 18), dot(20, 6)),
  rect_rounded: icon(R(3.5, 5.5, 17, 13, 4)),
  polygon: icon(P("M12 3l8 4.5v9L12 21l-8-4.5v-9Z"), dot(12, 12)),
  polygon_circumscribed: icon(P("M12 3l8 4.5v9L12 21l-8-4.5v-9Z"), O(12, 12, 7, DASH)),
  polygon_edge: icon(P("M12 3l8 4.5v9L12 21l-8-4.5v-9Z"), dot(20, 7.5), dot(20, 16.5)),
  spline: icon(P("M3 18C7 2 13 22 21 6"), dot(3, 18), dot(12, 12), dot(21, 6)),
  spline_cv: icon(
    P("M4 19C6 6 14 6 20 18"),
    P("M4 19L7 5L17 6L20 18", DASH),
    dot(4, 19),
    dot(7, 5),
    dot(17, 6),
    dot(20, 18),
  ),
  conic: icon(P("M4 19Q12 -3 20 19"), P("M4 19L12 5L20 19", DASH), dot(12, 5)),
  equation_curve: icon("square-function"),
  point: icon(O(12, 12, 3), L(12, 4, 12, 8), L(12, 16, 12, 20), L(4, 12, 8, 12), L(16, 12, 20, 12)),
  text: icon("type"),
  star: icon("star"),
  trim: icon(L(3, 18, 12, 6), P("M12 6l4.5-6", DASH), L(12, 6, 21, 18), L(3, 6, 21, 6)),
  untrim: icon(L(3, 18, 21, 18), P("M8 18L14 4", DASH), arrow(16, 10, 20, 7, 2.2)),
  extend: icon(L(3, 14, 11, 14), P("M11 14h7", DASH), L(19, 4, 19, 20), arrowHead(18, 14, 0, 2.6)),
  break: icon(L(3, 12, 10, 12), L(14, 12, 21, 12), dot(10, 12), dot(14, 12), L(12, 7, 12, 17)),
  merge_lines: icon(
    L(3, 9, 10, 9),
    L(14, 9, 21, 9),
    L(3, 16, 21, 16),
    arrow(12, 10.5, 12, 14, 2.2),
  ),
  offset: icon(P("M4 20V12a8 8 0 0 1 8-8h8"), P("M8 20v-8a4 4 0 0 1 4-4h8", DASH)),
  offset_symmetric: icon(
    P("M4 16C8 6 16 6 20 16"),
    P("M4 21C8 11 16 11 20 21", DASH),
    P("M4 11C8 1 16 1 20 11", DASH),
  ),
  offset_two_sides: icon(P("M3 12h18"), P("M3 7h18", DASH), P("M3 17h18", DASH)),
  sketch_fillet: icon(P("M4 4v10a6 6 0 0 0 6 6h10"), P("M4 14v6h6", DASH)),
  sketch_chamfer: icon(P("M4 4v10l6 6h10"), P("M4 14v6h6", DASH)),
  sketch_chamfer_angle: icon(
    P("M4 4v10l6 6h10"),
    P("M4 14v6h6", DASH),
    P("M7.5 20a3.5 3.5 0 0 0-1.03-2.47", THIN),
  ),
  sketch_chamfer_two_distances: icon(
    P("M6 4v10l6 6h10"),
    P("M2 14h3M2 20h3", THIN),
    P("M12 23v-2M6 23v-2", THIN),
  ),
  sketch_mirror: icon(P("M12 3v18", DASHDOT), P("M3 18l5-11 2 11Z"), P("M21 18l-5-11-2 11Z")),
  dimension: icon(
    L(4, 6, 4, 18),
    L(20, 6, 20, 18),
    arrow(12, 10, 4.5, 10, 2.4),
    arrow(12, 10, 19.5, 10, 2.4),
  ),
  project: icon(P("M4 9l8-5 8 5-8 5Z"), P("M4 15l8 5 8-5", DASH), L(12, 14, 12, 19)),
  include: icon(block(0.6, THIN), flat(p0, [0, 0], [1, 1], -0.05, { "stroke-width": 2.5 })),
  intersection_curve: icon(
    P("M3 8l9-4 9 4-9 4Z"),
    P("M8 3v15l4 3 4-3V3", DASH),
    P("M8 6l4 2 4-2", { "stroke-width": 2.6 }),
  ),
  face_offset_curve: icon(R(3, 4, 18, 16, 2), R(7, 8, 10, 8, 1, DASH)),
  trace: icon("pen-tool"),
  canvas: icon("image"),
  snap: icon("magnet"),
  infinite: icon("infinity"),
  normal: icon(P("M3 18c5-3 13-3 18 0"), arrow(12, 15.8, 12, 4, 2.8)),
  chain: icon(P("M3 18h5a4 4 0 0 0 4-4V8a4 4 0 0 1 4-4h5"), dot(3, 18), dot(12, 11), dot(21, 4)),
};

const constraints = {
  c_coincident: icon(O(12, 12, 6), dot(12, 12), L(3, 21, 9, 15), L(15, 9, 21, 3)),
  c_collinear: icon(L(2, 16, 10, 12), L(14, 10, 22, 6), P("M10 12l4-2", DASH)),
  c_concentric: icon(O(12, 12, 8.5), O(12, 12, 4.5), dot(12, 12)),
  c_equal: icon(L(5, 9, 19, 9), L(5, 15, 19, 15)),
  c_fix: icon("anchor"),
  c_group: icon("group"),
  c_horizontal: icon(L(3, 12, 21, 12), dot(3, 12), dot(21, 12), P("M9 7h6", THIN)),
  c_vertical: icon(L(12, 3, 12, 21), dot(12, 3), dot(12, 21), P("M7 9v6", THIN)),
  c_hv: icon(L(4, 20, 4, 4), L(4, 20, 20, 20), dot(4, 4), dot(20, 20)),
  c_midpoint: icon(L(3, 17, 21, 7), dot(12, 12), P("M12 12v8", DASH), L(9.5, 20, 14.5, 20)),
  c_parallel: icon(L(4, 18, 14, 4), L(10, 20, 20, 6)),
  c_perpendicular: icon(L(12, 4, 12, 20), L(4, 20, 20, 20), P("M12 15h5v5", THIN)),
  c_pierce: icon(P("M3 9l9-5 9 5-9 5Z"), L(12, 3, 12, 22), dot(12, 9.5)),
  c_polygon: icon(
    P("M12 3l8 4.5v9L12 21l-8-4.5v-9Z", DASH),
    dot(12, 3),
    dot(20, 7.5),
    dot(20, 16.5),
    dot(12, 21),
    dot(4, 16.5),
    dot(4, 7.5),
  ),
  c_smooth: icon(P("M3 18c4 0 6-12 9-12s5 12 9 12"), dot(12, 6)),
  c_symmetry: icon(P("M12 2v20", DASHDOT), dot(5, 12), dot(19, 12), P("M7 12h3M14 12h3", THIN)),
  c_tangent: icon(O(10, 13, 7), L(3, 6, 21, 6)),
  constraint_angle: icon(L(4, 20, 21, 20), L(4, 20, 17, 6), P("M13 20a9 9 0 0 0-2.6-6.3", THIN)),
  constraint_concentric: icon(O(12, 12, 8.5), O(12, 12, 4.5, DASH), L(12, 2, 12, 22, DASHDOT)),
  constraint_distance: icon(
    L(4, 4, 4, 20),
    L(20, 4, 20, 20),
    arrow(12, 12, 5, 12, 2.4),
    arrow(12, 12, 19, 12, 2.4),
  ),
  constraint_flush: icon(R(3, 9, 8, 11), R(13, 9, 8, 11), L(2, 9, 22, 9)),
  constraint_insert: icon(
    R(3, 14, 18, 7),
    P("M10 21v-7h4v7", DASH),
    cylinder(iso(12, 9, 5), 0, 0, -0.2, 1.1, 0.45, 5),
  ),
  constraint_mate: icon(R(4, 3, 16, 6), R(4, 15, 16, 6), arrow(12, 9, 12, 13.5, 2.2)),
  constraint_point_on_axis: icon(L(12, 2, 12, 22, DASHDOT), dot(12, 9), O(12, 9, 4)),
  constraint_tangent: icon(O(9, 12, 6), L(15, 3, 15, 21)),
  constrain: icon("lock"),
  constrainer: icon("pencil-ruler"),
  auto_constrain: with_("ruler", "wand-sparkles"),
};

const planeAt = (a: Attrs = {}) => P("M2 14l7-8h13l-7 8Z", a);
const axisLine = (x1: number, y1: number, x2: number, y2: number) =>
  P(line(x1, y1, x2, y2), DASHDOT);
const construction = {
  construction_line: icon(P("M2 20L22 4", DASH), dot(8, 15.2), dot(16, 8.8)),
  construction_line_angle: icon(
    L(3, 20, 21, 20),
    P("M3 20L19 4", DASH),
    P("M11 20a8 8 0 0 0-2.3-5.7", THIN),
  ),
  construction_line_bisector: icon(L(3, 20, 21, 20), L(3, 20, 13, 4), P("M3 20L22 11", DASH)),
  construction_line_horizontal: icon(P("M2 12h20", DASH), dot(12, 12)),
  construction_line_vertical: icon(P("M12 2v20", DASH), dot(12, 12)),
  construction_line_parallel: icon(L(3, 19, 19, 3), P("M6 22L22 6", DASH)),
  construction_line_perpendicular: icon(
    L(3, 18, 21, 18),
    P("M12 3v18", DASH),
    P("M12 14h4v4", THIN),
  ),
  construction_line_tangent_at: icon(O(10, 14, 6), P("M2 3l20 9.5", DASH), dot(12.6, 8.6)),
  construction_line_tangent_external: icon(O(7, 13, 4), O(17, 13, 4), P("M2 9h20", DASH)),
  construction_line_tangent_two: icon(
    O(7, 13, 4),
    O(17, 13, 4),
    P("M2 9h20", DASH),
    P("M2 17h20", DASH),
  ),
  plane: icon(planeAt()),
  plane_along_path: icon(P("M3 20c6 0 8-16 18-16", DASH), P("M8 18l3-8 4 2-3 8Z")),
  plane_angle: icon(planeAt(), P("M9 6l4-4h9l-4 4", DASH)),
  plane_auto: badge(icon(planeAt()), "sparkles"),
  plane_axis_point: icon(planeAt(), axisLine(2, 20, 22, 20), dot(18, 4)),
  plane_midplane: icon(
    P("M2 8l7-5h13l-7 5Z"),
    P("M2 20l7-5h13l-7 5Z"),
    P("M2 14l7-5h13l-7 5Z", DASH),
  ),
  plane_perpendicular: icon(P("M2 20l7-5h13l-7 5Z"), P("M11 17V3h6v12", DASH)),
  plane_square_to_line: icon(planeAt(), L(15, 12, 15, 2), dot(15, 12)),
  plane_tangent: icon(O(12, 15, 6), P("M2 9l5-4h15l-5 4Z")),
  plane_three_points: icon(planeAt(DASH), dot(6, 13), dot(10, 7), dot(19, 8)),
  plane_two_edges: icon(planeAt(DASH), L(2, 14, 9, 6), L(15, 14, 22, 6)),
  axis: icon(axisLine(4, 20, 20, 4), arrowHead(20, 4, -Math.PI / 4, 3)),
  axis_edge: icon(box(iso(12, 15, 8), [0, 0, 0], [1, 1, 0.6], THIN), axisLine(7, 21, 21, 4)),
  axis_normal_to_face: icon(planeAt(), axisLine(12, 22, 12, 2)),
  axis_through_cylinder: icon(
    cylinder(iso(12, 15, 7), 0, 0, -0.4, 0.8, 0.7, 7),
    axisLine(12, 23, 12, 1),
  ),
  axis_two_planes: icon(
    P("M2 14l7-8h13l-7 8Z"),
    P("M7 21V9l8-6v12", DASH),
    axisLine(11, 22, 11, 2),
  ),
  axis_two_points: icon(axisLine(3, 21, 21, 3), dot(7, 17), dot(17, 7)),
  point_along_path: icon(P("M3 19c3 0 4-6 8-6s4-8 10-8", DASH), O(11, 13, 2.6)),
  point_center: icon(O(12, 12, 8.5, DASH), O(12, 12, 2.6)),
  point_edge_plane: icon(planeAt(DASH), L(14, 2, 10, 22), O(12, 11, 2.6)),
  point_three_planes: icon(P("M2 14l7-8h13l-7 8Z", DASH), P("M11 3v18", DASH), O(11, 10, 2.6)),
  point_two_edges: icon(L(3, 4, 21, 20), L(3, 20, 21, 4), O(12, 12, 2.6)),
  point_vertex: icon(box(iso(10, 15, 8), [0, 0, 0], [1, 1, 0.6], THIN), O(10, 10.2, 2.6)),
  origin: icon(
    arrow(7, 17, 7, 3, 2.6),
    arrow(7, 17, 21, 17, 2.6),
    arrow(7, 17, 2.5, 21.5, 2.2),
    dot(7, 17),
  ),
  joint_origin: icon(O(12, 12, 3), L(12, 9, 12, 2), L(15, 12, 22, 12), L(9.9, 14.1, 4, 20)),
};

const patchShape = (a: Attrs = {}) => P("M3 17C6 11 8 6 12 5s7 3 9 7c-3 4-5 8-9 8s-6-2-9-3Z", a);
const surfaces = {
  surface: icon(
    P("M3 15c3-3 6-8 10-8s6 3 8 6"),
    P("M3 15c3 2 7 5 11 4s5-4 7-6"),
    P("M8 11.2c2 2 3 5 3 8", THIN),
    P("M14 7.2c1 3 1 7 0 11.8", THIN),
  ),
  patch: icon(patchShape(), patchShape(SHADE)),
  boundary: icon(patchShape(DASH), dot(3, 17), dot(12, 5), dot(21, 12), dot(12, 20)),
  boundary_fill: icon(
    P("M3 5h18v14H3Z", DASH),
    P("M3 12h18M12 5v14", THIN),
    P("M3 5h9v7H3Z", SHADE),
  ),
  blend: icon(L(2, 18, 8, 18), L(16, 6, 22, 6), P("M8 18c5 0 3-12 8-12", DASH)),
  blend_surface: icon(P("M2 20h7l-2-6H2"), P("M22 4h-7l2 6h5"), P("M9 20c6 0 2-10 8-10", DASH)),
  stitch: icon(
    patchShape(),
    ...[7, 11, 15].map((x) => L(x, 9 + (x - 7) * 0.15, x + 2, 13 + (x - 7) * 0.15)),
  ),
  unstitch: badge(icon(patchShape(DASH)), "scissors"),
  ruled: icon(
    P("M3 6c5 3 13-3 18 0"),
    P("M3 18c5-3 13 3 18 0"),
    ...[6, 10, 14, 18].map((x) => L(x, 6.8, x, 17.2)),
  ),
  offset_surface: icon(
    P("M3 18c4-6 14-6 18 0"),
    P("M3 12c4-6 14-6 18 0", DASH),
    arrow(12, 13.5, 12, 8.6, 2.2),
  ),
  extend_law: icon(
    P("M3 16c3-4 6-6 10-6"),
    P("M13 10c3 0 5 1 8 3", DASH),
    arrowHead(21, 13, 0.5, 2.6),
  ),
  reverse_normal: icon(
    P("M3 17c5-3 13-3 18 0"),
    arrow(12, 14.8, 12, 4, 2.6),
    P("M16 6l2 4-2 4", DASH),
  ),
  midsurface: icon(R(3, 6, 18, 12, 1.5), P("M3 12h18", DASH)),
  silhouette: icon(O(12, 12, 8.5), P("M3.5 12c2 3 15 3 17 0", DASH)),
  zebra: icon(patchShape(), P("M6 15l4-8M10 17l5-11M15 18l4-8", THIN)),
  iso_curve: icon(patchShape(), P("M9 6.5c0 4 1 9 2 13.4M15 5.6c1 4 1 9 0 14", THIN)),
  iso_analysis: icon(
    patchShape(),
    P("M9 6.5c0 4 1 9 2 13.4M15 5.6c1 4 1 9 0 14M4 14c5-1 11-1 17-2", THIN),
  ),
  curvature_comb: icon(
    P("M3 18c4-9 14-9 18 0"),
    ...[5, 8, 12, 16, 19].map((x, k) =>
      L(x, 18 - [5.1, 8.5, 11.2, 8.5, 5.1][k]!, x, 5 + [6, 2, 0, 2, 6][k]!),
    ),
    P("M5 11c3-9 11-9 14 0", DASH),
  ),
  curvature_map: icon(patchShape(), patchShape(SHADE), P("M5 12c5-2 10-2 15 1", THIN)),
  edge_continuity: icon(P("M3 18c4 0 6-3 9-6"), P("M12 12c3-3 5-6 9-6", DASH), dot(12, 12)),
  draft_analysis: icon(solids.draft[0]!.nodes, P("M7 14l6-6M10 16l6-6", THIN)),
  min_radius: icon(P("M3 20h6a7 7 0 0 0 7-7V3"), dot(9, 13), L(9, 13, 14, 18, THIN)),
  project_surface: icon(
    P("M3 18c4-5 14-5 18 0"),
    P("M7 7h10", DASH),
    ...arrow(12, 8, 12, 14, 2.2),
    P("M7 15.2c3-1.2 7-1.2 10 0", { "stroke-width": 2.6 }),
  ),
  fit_section: icon(P("M3 18c4-9 14-9 18 0"), P("M2 13h20", DASH)),
};

const sheetIso = iso(12, 14.5, 8.5);
const sheetPart = {
  sheet: icon(box(sheetIso, [0, 0, 0], [1.2, 1, 0.12])),
  flat: icon(
    flat(sheetIso, [0, 0], [1.2, 1]),
    P(
      poly(sheetIso, [
        [0.6, 0, 0],
        [0.6, 1, 0],
      ]),
      DASH,
    ),
  ),
  flange: icon(box(sheetIso, [0, 0, 0], [1.1, 1, 0.12]), box(sheetIso, [0, 0, 0], [0.12, 1, 1])),
  path_flange: icon(
    box(sheetIso, [0, 0, 0], [1.1, 1, 0.12]),
    box(sheetIso, [0, 0, 0], [0.12, 1, 0.8]),
    P("M3 21h7", DASH),
  ),
  hem: icon(P("M3 8h14a4.5 4.5 0 0 1 0 9H8"), L(3, 20, 21, 20, DASH)),
  jog: icon(P("M2 9h7l4 6h9"), P("M2 12h6.4l4 6H22")),
  fold: icon(L(3, 20, 13, 20), P("M13 20h8", DASH), L(13, 20, 13, 6), turn(13, 20, 7.5, -8, -78)),
  unfold: icon(L(3, 18, 21, 18), P("M12 18L17 7", DASH), arrow(18, 10, 20.5, 14, 2.4)),
  refold: icon(
    L(3, 18, 12, 18),
    L(12, 18, 17, 7),
    P("M12 18h9", DASH),
    arrow(20, 15, 17.5, 10, 2.4),
  ),
  convert_sheet: badge(icon(block(0.6)), "layers"),
  lip: icon(P("M3 20V9h14v-4h4"), L(3, 20, 21, 20)),
  gusset: icon(L(4, 3, 4, 21), L(4, 21, 21, 21), Z(SHADE, 4, 9, 4, 21, 16, 21), L(4, 9, 16, 21)),
  gusset_side_center: icon(
    L(4, 3, 4, 21),
    L(4, 21, 21, 21),
    L(4, 9, 16, 21),
    P("M2 15l20 0", DASH),
  ),
  gusset_side_negative: icon(
    L(4, 3, 4, 21),
    L(4, 21, 21, 21),
    L(4, 9, 16, 21),
    arrow(13, 13, 9, 9, 2.2),
  ),
  gusset_side_positive: icon(
    L(4, 3, 4, 21),
    L(4, 21, 21, 21),
    L(4, 9, 16, 21),
    arrow(9, 9, 15, 15, 2.2),
  ),
  sheet_tab: icon(R(3, 10, 18, 10), R(8, 4, 8, 6)),
  sheet_corner_butt: icon(L(4, 20, 4, 4), L(4, 20, 20, 20), L(8, 4, 8, 16), L(8, 16, 20, 16)),
  sheet_corner_overlap: icon(L(4, 20, 4, 4), L(4, 20, 20, 20), L(8, 4, 8, 20), L(8, 16, 20, 16)),
  sheet_corner_overlap_flipped: icon(
    L(4, 20, 4, 4),
    L(4, 20, 20, 20),
    L(4, 16, 20, 16),
    L(8, 4, 8, 16),
  ),
  sheet_rules: icon("book-check"),
  bendtable: icon("table-2"),
  frame_member: icon(box(iso(10, 12.5, 11), [0, 0, 0], [1.1, 0.34, 0.34])),
  frame_plate: icon(
    box(iso(10, 12.5, 11), [0, 0, 0], [1.1, 0.34, 0.34]),
    flat(iso(10, 12.5, 11), [1.1, -0.25], [1.1, 0.6], 0),
  ),
  frame_cope: icon(L(3, 9, 21, 9), L(3, 15, 21, 15), P("M12 3v4a2 2 0 0 0 4 0V3", {})),
  frame_trim: badge(icon(box(iso(10, 12.5, 11), [0, 0, 0], [1.1, 0.34, 0.34])), "scissors"),
  rotate_member: icon(
    box(iso(10, 12.5, 11), [0, 0, 0], [1.1, 0.34, 0.34]),
    turn(12, 12, 10, 200, 330, 4.5),
  ),
  corner_join: icon(P("M4 20V4h6v10h10v6Z"), L(4, 20, 10, 14)),
  end_plate: icon(R(5, 9, 11, 6), R(16, 5, 3, 14)),
  end_cap: icon(R(4, 9, 12, 6), R(16, 8, 3, 8)),
  end_cap_inward: icon(R(4, 9, 14, 6), R(14, 8, 3, 8), arrow(21, 12, 17.5, 12, 2)),
  end_cap_outward: icon(R(4, 9, 11, 6), R(17, 8, 3, 8), arrow(15, 12, 22, 12, 2)),
};

/** The reference line and arrow of a weld symbol; `art` sits at (14, 13). */
const refLine = [L(8, 13, 22, 13), L(3, 20, 8, 13), arrowHead(3, 20, Math.atan2(7, -5), 2.6)];
const weldSymbol = (...art: IconNode[]) =>
  icon(refLine, ...art).map((placed) => ({ ...placed, y: placed.y - 2.5 }));
const tee = [L(3, 21, 21, 21), L(10, 21, 10, 4)];
const fillet = (a: Attrs = SOLID) => Z(a, 10, 21, 10, 14, 17, 21);
const plates = [R(2, 13, 8.5, 6), R(13.5, 13, 8.5, 6)];
const groove = {
  weld_groove_square: weldSymbol(L(12, 13, 12, 18), L(16, 13, 16, 18)),
  weld_groove_v: weldSymbol(L(10, 18.5, 14, 13), L(18, 18.5, 14, 13)),
  weld_groove_bevel: weldSymbol(L(12, 13, 12, 19), L(12, 13, 17, 19)),
  weld_groove_u: weldSymbol(L(14, 13, 14, 15.5), P("M10.5 19a3.5 3.5 0 0 1 7 0")),
  weld_groove_j: weldSymbol(L(12, 13, 12, 19), P("M12 15.5a4 3.5 0 0 1 4 3.5")),
  weld_groove_x: weldSymbol(L(10, 18.5, 18, 7.5), L(18, 18.5, 10, 7.5)),
  weld_groove_k: weldSymbol(L(12, 7, 12, 19), L(12, 13, 17, 19), L(12, 13, 17, 7)),
  weld_groove_y: weldSymbol(L(10, 18.5, 14, 13), L(18, 18.5, 14, 13), L(14, 13, 14, 9)),
  weld_groove_hy: weldSymbol(L(12, 9, 12, 19), L(12, 13, 17, 19)),
};
const weldProcess = (mark: string) => badge(icon(tee, fillet()), mark);
const weld = {
  ...groove,
  weld: icon(tee, fillet()),
  weld_symbol: weldSymbol(Z(SOLID, 12, 13, 12, 19, 18, 13)),
  weld_type_fillet: weldSymbol(Z(SOLID, 12, 13, 12, 19, 18, 13)),
  weld_type_groove: weldSymbol(L(10, 18.5, 14, 13), L(18, 18.5, 14, 13)),
  weld_type_groove_fillet: weldSymbol(
    L(10, 18.5, 14, 13),
    L(18, 18.5, 14, 13),
    Z(SOLID, 12, 13, 12, 8, 17, 13),
  ),
  weld_type_spot: weldSymbol(O(15, 13, 3)),
  weld_type_fusion_spot: weldSymbol(O(15, 13, 3, SOLID)),
  weld_type_resistance_seam: weldSymbol(O(15, 13, 3), L(10, 11, 20, 11), L(10, 15, 20, 15)),
  weld_type_fusion_seam: weldSymbol(O(15, 13, 3, SOLID), L(10, 11, 20, 11), L(10, 15, 20, 15)),
  weld_type_seam_only: weldSymbol(L(10, 11, 20, 11), L(10, 15, 20, 15)),
  weld_type_plug_slot: weldSymbol(R(12, 13, 6, 4.5)),
  weld_type_stud: weldSymbol(O(15, 17, 3), L(13, 15, 17, 19), L(17, 15, 13, 19)),
  weld_type_edge: weldSymbol(P("M11 18v-3a3 3 0 0 1 6 0v3")),
  weld_type_flanged_butt: weldSymbol(P("M10 19a3 3 0 0 1 3-3v-3M18 19a3 3 0 0 0-3-3v-3")),
  weld_type_flanged_corner: weldSymbol(L(12, 13, 12, 19), P("M17 19a3 3 0 0 0-3-3v-3")),
  weld_type_overlay: weldSymbol(P("M10 18a2 2 0 0 1 4 0a2 2 0 0 1 4 0")),
  weld_type_bead_line: weldSymbol(P("M10 17h8a4 4 0 0 0-8 0Z")),
  weld_type_projection: weldSymbol(O(15, 13, 3), ...arrow(15, 6, 15, 9.6, 1.8)),
  weld_type_root_gap: icon(
    plates,
    L(12, 9, 12, 13),
    arrow(9, 11, 11, 11, 1.4),
    arrow(15, 11, 13, 11, 1.4),
  ),
  weld_type_sheet_rip: icon(R(3, 6, 18, 12, 1), P("M12 6v12", DASH)),
  weld_type_stake: icon(R(3, 13, 18, 4), R(3, 17, 18, 4), P("M12 6v15", { "stroke-width": 3 })),
  weld_type_cold_pressure: weldProcess("hammer"),
  weld_type_diffusion: weldProcess("thermometer"),
  weld_type_explosion: weldProcess("bomb"),
  weld_type_friction: weldProcess("rotate-cw"),
  weld_type_friction_stir: weldProcess("refresh-cw"),
  weld_type_magnetic_pulse: weldProcess("magnet"),
  weld_type_ultrasonic: weldProcess("waves"),
  weld_backing_run: icon(
    plates,
    L(9, 14, 12, 10),
    L(15, 14, 12, 10),
    P("M10 20a2 2 0 0 0 4 0Z", SOLID),
  ),
  weld_convert: badge(icon(tee, fillet()), "repeat"),
  weld_define: badge(icon(tee, fillet()), "pencil"),
  weld_new_bead: badge(icon(tee, fillet()), "plus"),
  weld_folder: badge(icon("folder"), [...tee, fillet()]),
  weld_folder_tack: badge(icon("folder"), [L(3, 21, 21, 21), dot(7, 17), dot(12, 17), dot(17, 17)]),
  weld_state_clash: badge(icon(tee, fillet()), "zap"),
  weld_state_lost_reference: badge(icon(tee, fillet()), "unlink"),
  weld_state_no_mass: badge(icon(tee, fillet()), "circle-off"),
  weld_state_tight: badge(icon(tee, fillet()), "minimize-2"),
  // Flat masters: the weld dialog's choices.
  weld_both_sides: weldSymbol(Z(SOLID, 12, 13, 12, 19, 18, 13), Z(SOLID, 12, 13, 12, 7, 18, 13)),
  weld_flip_side: icon("flip-vertical-2"),
  weld_flag_all_around: weldSymbol(O(8, 13, 3)),
  weld_flag_field: weldSymbol(L(8, 13, 8, 3), Z(SOLID, 8, 3, 14, 5, 8, 7)),
  weld_flag_tack: icon(
    L(3, 18, 21, 18),
    ...[6, 12, 18].map((x) => R(x - 1.5, 14.5, 3, 3.5, 1.5, SOLID)),
  ),
  weld_face_flat: icon(tee, Z({}, 10, 21, 10, 11, 20, 21)),
  weld_face_convex: icon(tee, P("M10 21V11c5 0 10 5 10 10Z")),
  weld_face_concave: icon(tee, P("M10 21V11c0 6 4 10 10 10Z")),
  weld_face_blended: icon(tee, P("M10 21V9c1 7 5 11 12 12Z")),
  weld_tint_concave: icon(tee, P("M10 21V11c0 6 4 10 10 10Z", SOLID)),
  weld_end_square: icon(R(3, 9, 15, 6), L(18, 7, 18, 17)),
  weld_end_rounded: icon(P("M3 9h12a3 3 0 0 1 0 6H3")),
  weld_end_tapered: icon(P("M3 9h12l5 3-5 3H3")),
  weld_corner_mitre: icon(P("M4 20V4h16"), P("M8 20V8h12"), L(4, 4, 8, 8)),
  weld_corner_wrap: icon(P("M4 20V8a4 4 0 0 1 4-4h12"), P("M8 20V8h12", DASH)),
  weld_extent_chain: icon(
    L(3, 12, 21, 12),
    ...[4, 10, 16].flatMap((x) => [L(x, 8, x + 4, 8), L(x, 16, x + 4, 16)]),
  ),
  weld_extent_staggered: icon(
    L(3, 12, 21, 12),
    ...[4, 13].map((x) => L(x, 8, x + 4, 8)),
    ...[8.5, 17].map((x) => L(x - 4, 16, x, 16)),
  ),
  weld_show_passes: icon(
    P("M2 20h7l-4-11H2"),
    P("M22 20h-7l4-11h3"),
    P("M9 20a3 2 0 0 0 6 0", SOLID),
    P("M7.6 16a4.4 2.6 0 0 0 8.8 0"),
    P("M6.4 12.5a5.6 2.8 0 0 0 11.2 0"),
  ),
  weld_show_penetration: icon(plates, Z(SOLID, 9, 14, 15, 14, 12, 18)),
  weld_show_section: icon(plates, P("M3 16l3-2M3 19l6-5M8 20l3-2M14 20l6-6M18 20l4-3", THIN)),
  weld_tangent_chain: icon(P("M3 18h5a5 5 0 0 0 5-5V4"), P("M5 21h3a8 8 0 0 0 8-8V4", DASH)),
};

const sheetFrame = [R(2, 4, 20, 16, 1.5), L(14, 16, 22, 16), L(14, 16, 14, 20)];
const onSheet = (...art: IconNode[]) => icon(sheetFrame, ...art);
const smallBox = box(iso(9, 11.5, 4.5), [0, 0, 0], [1, 1, 0.8]);
const dimension = (x1: number, x2: number, y: number) => [
  L(x1, y - 2, x1, y + 2),
  L(x2, y - 2, x2, y + 2),
  ...arrow((x1 + x2) / 2, y, x1 + 0.4, y, 1.8),
  ...arrow((x1 + x2) / 2, y, x2 - 0.4, y, 1.8),
];
const drawing = {
  drawing_base_view: onSheet(R(6, 7, 7, 6)),
  drawing_projected_view: onSheet(
    R(5, 7, 5, 5),
    R(13, 7, 5, 5, 0, DASH),
    ...arrow(10.5, 9.5, 12.5, 9.5, 1.6),
  ),
  drawing_view_pictorial: onSheet(...smallBox),
  drawing_view_auxiliary: onSheet(
    R(5, 8, 5, 5),
    P("M12 13l5-5", DASH),
    arrowHead(17, 8, -Math.PI / 4, 2),
  ),
  drawing_detail_view: onSheet(O(7, 10, 2.5), O(15.5, 9.5, 4), L(9.2, 8.8, 11.6, 8.2)),
  drawing_section_view: onSheet(
    P("M4 10h16", DASHDOT),
    ...arrow(5, 10, 5, 7, 1.6),
    ...arrow(19, 10, 19, 7, 1.6),
    P("M6 13l3-2M8 14l4-3M11 14l2-1.4", THIN),
  ),
  drawing_view_break: icon(
    R(2, 7, 7.5, 10),
    R(14.5, 7, 7.5, 10),
    P("M9.5 5l1 3.5-1.5 3.5 1.5 3.5-1 3.5", THIN),
    P("M14.5 5l1 3.5-1.5 3.5 1.5 3.5-1 3.5", THIN),
  ),
  drawing_view_flat_pattern: onSheet(R(5, 7, 10, 7), P("M5 10.5h10", DASH)),
  drawing_view_draft: badge(onSheet(R(6, 7, 7, 6)), "pencil"),
  drawing_view_copy_to_sheet: icon("copy"),
  drawing_view_move_to_sheet: icon("file-output"),
  drawing_sheet_sketch: badge(icon(sheetFrame), "pencil"),
  drawing_dimension: icon(
    L(4, 18, 4, 6),
    L(20, 18, 20, 6),
    ...arrow(12, 10, 4.5, 10, 2.4),
    ...arrow(12, 10, 19.5, 10, 2.4),
    L(4, 18, 20, 18),
  ),
  drawing_dimension_chain: icon(
    ...dimension(3, 10, 10),
    ...dimension(10, 21, 10),
    L(3, 18, 21, 18),
  ),
  drawing_dimension_suggest: badge(
    icon(
      L(4, 18, 4, 6),
      L(20, 18, 20, 6),
      ...arrow(12, 10, 4.5, 10, 2.4),
      ...arrow(12, 10, 19.5, 10, 2.4),
    ),
    "sparkles",
  ),
  drawing_dimension_tidy: icon(...dimension(3, 21, 6), ...dimension(3, 15, 12), L(3, 18, 21, 18)),
  drawing_model_dimensions: badge(
    icon(...dimension(3, 21, 5), box(iso(12, 13, 7), [0, 0, 0], [1, 1, 0.7], THIN)),
    "download",
  ),
  drawing_centre_line: icon(L(4, 4, 4, 20), L(20, 4, 20, 20), P("M12 2v20", DASHDOT)),
  drawing_centre_mark: icon(O(12, 12, 7), L(12, 2, 12, 22, DASHDOT), L(2, 12, 22, 12, DASHDOT)),
  drawing_hole_callout: icon(
    O(8, 15, 4.5),
    L(11, 12, 16, 6),
    L(16, 6, 22, 6),
    O(19, 3, 1.8, THIN),
    L(17.5, 4.8, 20.5, 1.2, THIN),
  ),
  drawing_chamfer_note: icon(P("M3 21V9l6-6h12"), L(6, 6, 13, 13), L(13, 13, 21, 13)),
  drawing_leader: icon(...arrow(14, 9, 4, 19, 2.6), L(14, 9, 21, 9), L(15, 5, 21, 5)),
  drawing_note: icon("sticky-note"),
  drawing_balloon: icon(O(16, 8, 5), L(12.5, 11.5, 5, 19), dot(5, 19)),
  drawing_auto_balloon: badge(icon(O(14, 8, 5), L(10.5, 11.5, 4, 18), dot(4, 18)), "sparkles"),
  drawing_datum: icon(R(7, 3, 10, 8), L(12, 11, 12, 15), Z(SOLID, 7, 21, 17, 21, 12, 15)),
  drawing_gdt: icon(
    R(2, 7, 20, 10),
    L(9, 7, 9, 17),
    L(16, 7, 16, 17),
    O(5.5, 12, 2.2, THIN),
    L(5.5, 8.8, 5.5, 15.2, THIN),
    L(2.3, 12, 8.7, 12, THIN),
  ),
  drawing_hatch: icon(
    R(3, 3, 18, 18, 1.5),
    P("M3 9l6-6M3 15L15 3M3 21L21 3M9 21l12-12M15 21l6-6", THIN),
  ),
  drawing_surface_texture: icon(L(2, 18, 9, 18), L(5, 13, 9, 18), L(9, 18, 16, 4), L(16, 4, 22, 4)),
  drawing_weld: weldSymbol(Z(SOLID, 12, 13, 12, 19, 18, 13)),
  drawing_revision: icon(Z({}, 12, 4, 21, 20, 3, 20)),
  drawing_revision_tag: icon(Z({}, 14, 3, 21, 15, 7, 15), L(9, 15, 4, 21)),
  drawing_revision_table: badge(icon("table"), [Z({}, 12, 4, 21, 20, 3, 20)]),
  drawing_issue_revision: icon("file-check"),
  drawing_parts_list: icon("table"),
  drawing_parts_renumber: icon("list-ordered"),
  drawing_edit_table: with_("table", "pencil"),
  drawing_align_annotations: icon("align-left"),
  drawing_align_views: icon("align-horizontal-distribute-center"),
  drawing_space_annotations: icon("align-vertical-space-between"),
  drawing_image: icon("image"),
  drawing_print: icon("printer"),
  drawing_replace_model: icon("replace"),
  drawing_resources: icon("folder-open"),
  drawing_check: icon("clipboard-check"),
  drawing_update: with_("file", "refresh-cw"),
};

const render = {
  render_all_shots: icon("images"),
  render_appearance: icon("palette"),
  render_aspect_frame: icon("ratio"),
  render_backdrop: icon(P("M3 4h18v8c0 5-4 8-9 8H3"), L(3, 20, 21, 20)),
  render_cancel: icon("x"),
  render_check: icon("scan-eye"),
  render_compare: icon("square-split-horizontal"),
  render_copy_look: icon("clipboard-copy"),
  render_environment: icon("globe"),
  render_execute: icon("play"),
  render_export_image: icon("image-down"),
  render_exposure: icon("sun-medium"),
  render_fit_product: icon("scan"),
  render_frame_guides: icon("frame"),
  render_from_material: with_("image", "gem"),
  render_ground: icon(P("M2 18l5-6h15l-5 6Z"), O(12, 8, 3.5)),
  render_image: icon("image"),
  render_lens: icon("aperture"),
  render_library: icon("library"),
  render_light_area: icon(R(5, 3, 14, 5, 1), P("M7 11l-2 4M12 11v5M17 11l2 4", THIN)),
  render_light_by_highlight: icon(O(12, 13, 7), P("M9 10a3 3 0 0 1 3-2", {}), dot(10, 10)),
  render_light_point: icon("lightbulb"),
  render_light_spot: icon("flashlight"),
  render_lighting_presets: icon("sun-moon"),
  render_output_size: icon("proportions"),
  render_paint: icon("paint-bucket"),
  render_pick_up: icon("pipette"),
  render_quality: icon("gauge"),
  render_replace_all: icon("replace-all"),
  render_results: icon("gallery-horizontal"),
  render_same_look: icon("copy-check"),
  render_scene: icon("clapperboard"),
  render_shot: icon("camera"),
  render_shots_strip: icon("film"),
  render_solo_light: with_("lightbulb", "circle-dot"),
  render_sun: icon("sun"),
  render_transparent_background: icon(
    R(3, 3, 18, 18, 2),
    R(9, 3, 6, 6, 0, SHADE),
    R(3, 9, 6, 6, 0, SHADE),
    R(15, 9, 6, 6, 0, SHADE),
    R(9, 15, 6, 6, 0, SHADE),
  ),
  render_update_shot: with_("camera", "refresh-cw"),
};

const pointer = (mark: string | ReadonlyArray<IconNode>) => badge(icon("mouse-pointer-2"), mark);
const hand = (mark: string) => badge(icon("hand"), mark);
const style = (faces: "wire" | "hidden" | "shaded" | "translucent") => {
  const q = iso(12, 13.5, 9.5);
  const back = [
    P(
      poly(q, [
        [0, 0, 0],
        [1, 0, 0],
      ]),
    ),
    P(
      poly(q, [
        [0, 0, 0],
        [0, 1, 0],
      ]),
    ),
    P(
      poly(q, [
        [0, 0, 0],
        [0, 0, 0.75],
      ]),
    ),
  ];
  const faceFill: Attrs = faces === "shaded" ? { ...SHADE, opacity: 0.45 } : SHADE;
  return icon(
    ...(faces === "wire"
      ? back
      : faces === "hidden"
        ? back.map(([tag, a]) => [tag, { ...a, ...DASH }] as IconNode)
        : []),
    ...(faces === "shaded" || faces === "translucent"
      ? [
          topFace(q, [0, 0], [1, 1], 0.75),
          P(
            poly(
              q,
              [
                [1, 0, 0.75],
                [1, 1, 0.75],
                [1, 1, 0],
                [1, 0, 0],
              ],
              true,
            ),
            faceFill,
          ),
        ]
      : []),
    box(q, [0, 0, 0], [1, 1, 0.75]),
  );
};

const lucideNamed: Record<string, string> = {
  accessibility: "accessibility",
  activate: "mouse-pointer-click",
  agent_chat: "message-square",
  align: "align-horizontal-justify-center",
  appearance: "palette",
  cam: "drill",
  camera: "camera",
  capture: "aperture",
  checkpoint: "flag",
  colored_components: "swatch-book",
  compare: "square-split-horizontal",
  component: "package",
  compute: "cpu",
  configuration_table: "table-properties",
  copy: "copy",
  cut: "scissors",
  decal: "sticker",
  delete: "trash-2",
  dots: "ellipsis",
  drive: "circle-play",
  dxf: "file-input",
  edit: "pencil",
  environment_map: "globe",
  eraser: "eraser",
  export: "file-output",
  feature_group: "layers",
  filter: "funnel",
  finish: "check",
  finish_edit: "circle-check",
  folder: "folder",
  graph: "chart-spline",
  import: "file-input",
  inspect: "scan-search",
  library: "library",
  list: "list",
  measure: "ruler",
  new: "file-plus",
  open: "folder-open",
  params: "sliders-horizontal",
  paste: "clipboard-paste",
  placeholder: "square-dashed",
  plastic_assign: "beaker",
  plastic_rule: "book-check",
  play: "play",
  reach: "circle-dot-dashed",
  rename: "text-cursor-input",
  reorder: "arrow-up-down",
  rest: "circle-pause",
  restore: "archive-restore",
  revert: "undo-2",
  rollback: "history",
  select: "mouse-pointer-2",
  status_error: "circle-x",
  status_recovery: "life-buoy",
  status_warning: "triangle-alert",
  svg: "file-code",
  timeline_1d: "chart-gantt",
  timeline_2d: "grid-2x2",
  timeline_play: "play",
  timeline_stop: "square",
  update: "refresh-cw",
  // flat
  ambient_occlusion: "blend",
  assistant: "sparkles",
  briefcase: "briefcase",
  bug_report: "bug",
  chevron: "chevron-down",
  chevron_right: "chevron-right",
  close: "x",
  disclosure_closed: "chevron-right",
  disclosure_open: "chevron-down",
  discord: "message-circle",
  display: "monitor",
  document_browser: "list-tree",
  export_tray: "share",
  import_tray: "import",
  eye: "eye",
  find_kinds: "list-filter",
  fit: "maximize",
  grid: "grid-3x3",
  help: "circle-question-mark",
  home: "house",
  isolate: "focus",
  unisolate: "scan",
  kofi: "coffee",
  link: "link",
  link_broken: "unlink",
  lookat: "scan-eye",
  moon: "moon",
  nav_settings: "settings-2",
  orbit: "orbit",
  pan: "move",
  panel_dock_bottom: "panel-bottom",
  panel_dock_left: "panel-left",
  panel_dock_right: "panel-right",
  panel_float: "picture-in-picture-2",
  panel_popout: "external-link",
  panel_reset_height: "fold-vertical",
  plus: "plus",
  prefs_appearance: "palette",
  prefs_assistant: "sparkles",
  prefs_design: "pencil-ruler",
  prefs_general: "settings",
  prefs_graphics: "monitor-cog",
  prefs_layout: "layout-dashboard",
  prefs_mouse3d: "joystick",
  prefs_navigation: "compass",
  prefs_pen: "pen-tool",
  prefs_plugins: "plug",
  prefs_shortcuts: "keyboard",
  prefs_sketch: "pencil-line",
  prefs_tools: "wrench",
  redo: "redo-2",
  undo: "undo-2",
  refresh: "refresh-cw",
  reload: "rotate-cw",
  reset: "rotate-ccw",
  review_mark: "badge-check",
  save: "save",
  send: "send",
  settings: "settings",
  settings_keyboard: "keyboard",
  settings_monitor: "monitor",
  settings_mouse: "mouse",
  settings_palette: "palette",
  settings_plug: "plug",
  settings_profile: "user",
  shield: "shield",
  sort_by: "arrow-down-wide-narrow",
  spin: "loader-circle",
  status_pin: "pin",
  stop: "circle-stop",
  style: "paintbrush",
  suppress: "ban",
  swap: "arrow-left-right",
  turn_around: "rotate-3d",
  window_here: "app-window",
  window_other: "square-arrow-out-up-right",
  zoom: "zoom-in",
  ws_animate: "film",
  ws_design: "box",
  ws_drawing: "file",
  ws_render: "aperture",
};

const assemblies = {
  joint: icon(
    O(12, 12, 4),
    R(2, 10, 6, 4, 1),
    R(16, 10, 6, 4, 1),
    turn(12, 12, 7.5, 200, 340, 7.5),
  ),
  joint_folder: badge(icon("folder"), [O(12, 12, 4), R(2, 10, 6, 4, 1), R(16, 10, 6, 4, 1)]),
  as_built: badge(icon(O(12, 12, 4), R(2, 10, 6, 4, 1), R(16, 10, 6, 4, 1)), "lock"),
  rigid_group: with_("boxes", "lock"),
  motion_link: with_("link-2", "rotate-cw"),
  collision_auto: with_("boxes", "zap"),
  contact_all: icon(R(3, 4, 8, 8, 1), R(13, 12, 8, 8, 1), dot(12, 12)),
  contact_new: badge(icon(R(3, 4, 8, 8, 1), R(13, 12, 8, 8, 1)), "plus"),
  contact_off: badge(icon(R(3, 4, 8, 8, 1), R(13, 12, 8, 8, 1)), "x"),
  contact_sets: badge(icon(R(3, 4, 8, 8, 1), R(13, 12, 8, 8, 1)), "layers"),
  interference: icon(
    box(iso(9.5, 12, 6.5), [0, 0, 0], [1, 1, 0.9]),
    box(iso(14.5, 14.5, 6.5), [0, 0, 0], [1, 1, 0.9]),
    P("M12 12l3 1.7-3 1.7-3-1.7Z", SOLID),
  ),
  section: icon(
    block(0.75),
    P(
      poly(
        p0,
        [
          [0.5, -0.2, 1.05],
          [0.5, 1.2, 1.05],
          [0.5, 1.2, -0.3],
          [0.5, -0.2, -0.3],
        ],
        true,
      ),
      SHADE,
    ),
  ),
  pattern: icon(R(3, 3, 7, 7, 1, SOLID), R(14, 3, 7, 7, 1), R(3, 14, 7, 7, 1), R(14, 14, 7, 7, 1)),
  pattern_rect: icon(
    R(3, 3, 7, 7, 1, SOLID),
    R(14, 3, 7, 7, 1),
    R(3, 14, 7, 7, 1),
    R(14, 14, 7, 7, 1),
  ),
  pattern_circ: icon(
    O(12, 12, 8, DASH),
    O(12, 4, 2.4, SOLID),
    O(20, 12, 2.4),
    O(12, 20, 2.4),
    O(4, 12, 2.4),
  ),
  pattern_path: icon(
    P("M3 19c3 0 4-6 8-6s4-8 10-8", DASH),
    O(4, 18.5, 2.2, SOLID),
    O(11, 13, 2.2),
    O(19, 5.6, 2.2),
  ),
  pattern_center: icon(O(12, 12, 8, DASH), dot(12, 12), O(12, 4, 2.4), O(20, 12, 2.4)),
  pattern_flip: icon(R(3, 9, 7, 7, 1, SOLID), R(14, 9, 7, 7, 1), turn(12, 8, 5, 200, 340, 3)),
  drag_assembly: hand("boxes"),
  drag_joint: hand("rotate-cw"),
  drag_none: hand("x"),
  drag_subassembly: hand("box"),
  drag_scope_assembly: hand("boxes"),
  drag_scope_joint: hand("rotate-cw"),
  drag_scope_none: hand("x"),
  drag_scope_subassembly: hand("box"),
  select_bodies: pointer("box"),
  select_components: pointer("boxes"),
  select_faces_edges: pointer("square"),
  select_features: pointer("layers"),
  select_parts: pointer("package"),
  select_sketch: pointer("pencil"),
  agent_link: with_("bot", "link"),
  ground_shadow: icon(box(iso(12, 11, 8.5), [0, 0, 0], [1, 1, 0.8]), E(12, 20, 9, 2.4, SHADE)),
  perspective: icon(P("M2 20l6-14h8l6 14Z"), L(12, 6, 12, 20), P("M4.6 14h14.8", THIN)),
  style_wireframe: style("wire"),
  style_hidden_edges: style("hidden"),
  style_shaded: style("shaded"),
  style_translucent: style("translucent"),
  insert_mesh: badge(
    icon(P("M12 3l9 5v8l-9 5-9-5V8Z"), L(12, 3, 12, 21), L(3, 8, 21, 16), L(21, 8, 3, 16)),
    "plus",
  ),
  mesh_body: icon(P("M12 3l9 5v8l-9 5-9-5V8Z"), L(12, 3, 12, 21), L(3, 8, 21, 16), L(21, 8, 3, 16)),
  mesh_reduce: badge(icon(P("M12 3l9 5v8l-9 5-9-5V8Z"), L(3, 8, 21, 16), L(21, 8, 3, 16)), "minus"),
};

/** Every SolidCraft master name, its icon. */
export const ICONS: Readonly<Record<string, Icon>> = {
  ...Object.fromEntries(
    Object.entries(lucideNamed).map(([name, lucideName]) => [name, icon(lucideName)]),
  ),
  ...solids,
  ...sketch,
  ...constraints,
  ...construction,
  ...surfaces,
  ...sheetPart,
  ...weld,
  ...drawing,
  ...render,
  ...assemblies,
};

/** Studio's mark for the editor's loading screen, in place of SolidCraft's logo. */
const LOADING_LOGO = NodePath.join(ROOT, "brand/mark.svg");

/**
 * Writes Studio's icon for every master in a SolidCraft checkout (`crates/look/icons/design/svg`)
 * and its loading logo; throws naming every master Studio has no icon for, so none is left as
 * SolidCraft drew it.
 */
export function run(solidcraft: string): number {
  const masters = NodePath.join(solidcraft, "crates/look/icons/design/svg");
  const missing: string[] = [];
  let written = 0;
  for (const family of NodeFS.readdirSync(masters)) {
    for (const file of NodeFS.readdirSync(NodePath.join(masters, family))) {
      if (!file.endsWith(".svg")) continue;
      const name = file.slice(0, -4);
      const drawn = ICONS[name];
      if (drawn === undefined) {
        missing.push(`${family}/${name}`);
        continue;
      }
      NodeFS.writeFileSync(NodePath.join(masters, family, file), iconSvg(drawn));
      written += 1;
    }
  }
  if (missing.length > 0) throw new Error(`Studio has no icon for ${missing.join(", ")}`);
  NodeFS.writeFileSync(
    NodePath.join(solidcraft, "assets/styles/web/loading-logo.svg"),
    NodeFS.readFileSync(LOADING_LOGO, "utf8"),
  );
  return written;
}

if (process.argv[1] === NodeURL.fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (target === undefined)
    throw new Error("usage: studio-solidcraft-icons.ts <solidcraft checkout>");
  process.stdout.write(`Studio's icons: ${run(target)} masters written.\n`);
}
