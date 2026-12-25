// @effect-diagnostics globalConsole:off - Runs in the page's own browser context, outside Effect.
import type { LastPicture } from "../../../../apps/web/src/components/workbench/solidcraft/lastPicture";
import type { PartMesh } from "../../../../apps/web/src/components/workbench/solidcraft/partMesh";
import type { Bridge } from "../../editor/src/bridge";
import { BuiltPart, elementId, measured, type Element } from "./builtPart.js";
import { cameraOrientation } from "./cubeCamera";
import { hand } from "./nativeViewportCamera.js";
import type { Chip } from "./overlay";
import { QuickView, type Lens } from "./quickView.js";
import type { SolidCraft } from "./runtime";
import { pickLabel } from "./studioContext";

type Camera = Parameters<typeof cameraOrientation>[0] & {
  distance: number;
  fov: number;
  target: number[];
};
type Params = Record<string, unknown>;

export const MEASURE = "inspect.measure";
/** SolidCraft's own first look at a part, and its lens when it draws in perspective. */
const HOME: Camera = {
  distance: 150,
  fov: 0,
  frame: null,
  pitch: 0.6154797086703869,
  roll: 0,
  target: [0, 0, 0],
  up: "z",
  yaw: -Math.PI / 4,
};
const PERSPECTIVE = 0.6;
/** SolidCraft's half height of a view, for each mm its camera stands off. */
const ORTHOGRAPHIC_SCALE = 0.4;
/** The shares of the free part of a view a part is framed in. */
const FILLS = [0.78, 0.75];
const RIBBON = 117;
const HISTORY = 41;
const BROWSER = 250;
/** The cube's place from the right of the view under the full ribbon. */
const HOME_BUTTON = { right: 99, top: 138 };

/**
 * The part before SolidCraft has it. SolidCraft draws the built part while it works the design out, and
 * until SolidCraft itself has started this draws it. All that time a person can look round it,
 * pick on it and measure it, and SolidCraft takes over with the same view and the same picks.
 */
export class Early {
  built: BuiltPart | undefined;
  picks: Element[] = [];
  measuring = false;
  /** The person turned, moved or zoomed the view, so nothing frames the part again. */
  moved = false;
  /** SolidCraft has not started, so all of the part is drawn here. */
  alone = false;
  full = true;
  /** SolidCraft's Browser is up, or will be once SolidCraft draws it. */
  tree = () => true;
  last: LastPicture | undefined;
  /** The room that picture's panels take of the view as it is now. */
  private panels: LastPicture["panels"];
  private view: QuickView | undefined;
  private lens: Lens | undefined;
  private over: Element | null = null;
  /** The part of the view this draws in, clear of SolidCraft's panels. */
  private free: [number, number][] = [];
  private camera: Camera = HOME;
  private set: Params = {};
  private gone: (() => void)[] = [];
  private looking = 0;
  private backdrop: HTMLCanvasElement | undefined;
  /** The picture under the part is of the whole view, not only of its tree. */
  private pictured = false;
  /** The view is still the one in the picture under it, which has more in it than this draws. */
  private resting = false;
  /** Nobody has looked round the part since it opened as it was left. */
  private asLeft = false;

  private sizes = new ResizeObserver(() => this.resized());

  constructor(
    private app: () => SolidCraft | undefined,
    private bridge: Bridge,
    private changed: () => void,
  ) {
    window.addEventListener("pointermove", (event) => {
      if (!this.built || hand.pressed || this.looking) return;
      this.looking = requestAnimationFrame(() => {
        this.looking = 0;
        this.hover(event);
      });
    });
  }

  /** What the view's controls ask: SolidCraft, or this while it is still starting. */
  readonly desk: SolidCraft = {
    starting: true,
    request: <T>(method: string, params: Params = {}) => this.answer(method, params) as Promise<T>,
  };

  get shown() {
    return this.built !== undefined;
  }

  show(mesh: PartMesh, colours: Record<string, string>, alone = false) {
    const canvas = document.getElementById("solidcraft_canvas");
    if (!canvas?.parentElement) return;
    try {
      this.built = new BuiltPart(mesh);
      this.view ??= new QuickView(canvas.parentElement, {}, () => this.clear());
      this.view.colours = { body: "#b0bac6", edge: "#282c34", ...colours };
      this.view.show(this.built, alone);
    } catch (problem) {
      console.warn("[SolidCraft] The built part could not be picked on ahead", problem);
      this.clear();
      return;
    }
    this.alone = alone;
    this.resting = false;
    this.picks = [];
    this.over = null;
    hand.click = (event) => this.click(event);
    if (alone) {
      this.layPicture(canvas);
      this.sizes.observe(canvas);
    }
    this.follow(this.lens);
  }

  /** SolidCraft has drawn the part as well, so from here the view is its own. */
  async handOver() {
    const app = this.app();
    if (!this.alone || !app) return;
    this.sizes.disconnect();
    this.alone = false;
    if (Object.keys(this.set).length) await app.request("ui.set", this.set);
    this.set = {};
    await app.request("ui.camera", { ...this.camera });
    await app.request("document.revision");
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    this.keepTree();
    if (!this.built || !this.view) return;
    this.view.canvas.style.clipPath = "";
    this.view.show(this.built, false);
    this.view.mark(this.picks, this.over);
    this.follow(this.lens);
  }

  /** How the view stands, for SolidCraft to start from. */
  stands(): Params {
    return { ...this.camera };
  }

  /** All of the part, clear of panels SolidCraft may not have laid out yet. */
  async whole(): Promise<Params> {
    const app = this.app();
    if (!this.built) return { fit: true };
    if (this.alone || !app) return { ...this.fitted(this.camera) };
    return { ...this.fitted(await app.request<Camera>("ui.camera")) };
  }

  frame(view: Params) {
    if (view.fit) this.camera = this.fitted(this.camera);
    else this.camera = { ...this.camera, ...view };
  }

  /** Looks at the part as it was left, which the picture under it already shows. */
  start(view: Params) {
    this.frame(view);
    this.asLeft = !view.fit;
    this.rest();
  }

  private laid = "";
  private layout() {
    const { width, height } = this.size();
    return [width, height, this.full].join();
  }

  private rest() {
    this.resting = this.asLeft && this.pictured;
    this.view?.show(this.built!, !this.resting);
    this.view?.mark(this.picks, this.over);
    this.follow(this.lens);
  }

  /** The view changed size, or its tools changed layout, before SolidCraft had started. */
  resized() {
    if (!this.alone || !this.built || this.laid === this.layout()) return;
    this.layPicture(document.getElementById("solidcraft_canvas")!);
    if (!this.asLeft && !this.moved) this.frame({ fit: true });
    this.rest();
  }

  /** SolidCraft's tree is all but empty until it has the design, so the last one stays over it till then. */
  private keepTree() {
    const tree = this.panels?.tree;
    if (!tree || !this.backdrop || !this.tree()) return this.dropTree();
    const top = this.full ? RIBBON : 0;
    this.backdrop.style.clipPath = `polygon(0 ${top}px, ${tree[0]}px ${top}px, ${tree[0]}px ${tree[1]}px, 0 ${tree[1]}px)`;
  }

  dropTree() {
    this.backdrop?.remove();
    this.backdrop = undefined;
  }

  private wake() {
    this.asLeft = false;
    if (!this.resting || !this.built || !this.view) return;
    this.resting = false;
    this.view.show(this.built, true);
    this.view.mark(this.picks, this.over);
    this.follow(this.lens);
  }

  clear() {
    this.view?.dispose();
    this.view = undefined;
    this.dropTree();
    this.sizes.disconnect();
    this.panels = undefined;
    this.asLeft = this.pictured = false;
    this.built = undefined;
    this.alone = this.measuring = false;
    this.picks = [];
    this.over = null;
    this.set = {};
    hand.click = undefined;
    for (const next of this.gone.splice(0)) next();
  }

  /** Waits for the document's own part to be the one on screen. */
  overWith() {
    return this.shown ? new Promise<void>((resolve) => this.gone.push(resolve)) : Promise.resolve();
  }

  follow(lens: Lens | undefined) {
    if (lens) this.lens = lens;
    this.view?.draw(this.lens);
  }

  unpick() {
    this.picks = [];
    this.view?.mark(this.picks, this.over);
    this.follow(this.lens);
  }

  /** The picks as the agent reads them. An assembly's later parts wait for SolidCraft to name them. */
  chips(file: string): Chip[] {
    const { built } = this;
    if (!built || this.measuring) return [];
    const path = built.saved ? file.replace(/\.py$/i, ".step") : file;
    return this.picks.flatMap((pick) => {
      const selector = built.selector(pick);
      if (!selector) return [];
      const size = typeof pick.facts?.length === "number" ? pick.facts.length : undefined;
      const shape = built.shape(pick);
      return {
        reference: `${path}#${selector}`,
        label: pickLabel({
          selector,
          ...(shape ? { type: shape } : {}),
          ...(size ? { size } : {}),
        }),
        at: pick.point.map((value) => Number(value.toFixed(2))),
      };
    });
  }

  measured() {
    return this.built && this.measuring ? measured(this.built, this.picks) : undefined;
  }

  private place({ clientX, clientY }: MouseEvent): [number, number] {
    const { left, top } = this.view!.canvas.getBoundingClientRect();
    return [clientX - left, clientY - top];
  }

  private off: string[] = [];

  private hover(event: PointerEvent) {
    if (!this.view) return;
    const over =
      event.target === document.getElementById("solidcraft_canvas") && !this.inPanels(event)
        ? this.view.at(...this.place(event), this.off)
        : null;
    if ((over && elementId(over)) === (this.over && elementId(this.over))) return;
    this.over = over;
    this.view.mark(this.picks, over);
    this.follow(this.lens);
  }

  private inPanels(event: MouseEvent) {
    if (!this.alone) return false;
    const [x, y] = this.place(event);
    const { height } = this.size();
    const tree = this.panels?.tree;
    return (
      (this.full && (y < RIBBON || y > height - HISTORY)) || (!!tree && x < tree[0] && y < tree[1])
    );
  }

  private click(event: PointerEvent) {
    const { view, built } = this;
    if (!view || !built || event.button || this.inPanels(event)) return;
    const pick = view.at(...this.place(event), this.off);
    const adds = event.shiftKey || event.metaKey || event.ctrlKey;
    const same = pick && this.picks.findIndex((other) => elementId(other) === elementId(pick));
    if (!pick) this.picks = [];
    else if (same !== null && same >= 0 && (adds || this.measuring))
      this.picks = this.picks.filter((_, index) => index !== same);
    else if (this.measuring) this.picks = [...(this.picks.length > 1 ? [] : this.picks), pick];
    else this.picks = adds ? [...this.picks, pick] : [pick];
    view.mark(this.picks, this.over);
    this.follow(this.lens);
    this.changed();
    if (pick) void this.read(built, pick);
  }

  private async read(built: BuiltPart, pick: Element) {
    const { version } = built;
    const key = built.keys[built.bodies[pick.body]!.part];
    const { kind, ordinal } = pick;
    const facts = await this.bridge
      .call<Record<string, unknown>>("editor_facts", { version, key, kind, ordinal })
      .catch(() => ({ none: true }));
    if ("none" in facts || !this.picks.includes(pick)) return;
    pick.facts = facts;
    this.changed();
  }

  private measure(on: boolean) {
    this.measuring = on;
    this.unpick();
    this.changed();
    return {};
  }

  private async answer(method: string, params: Params): Promise<unknown> {
    if (this.shown) {
      if (method === "ui.start" && params.command === MEASURE) return this.measure(true);
      if (method === "ui.key" && params.key === "Escape" && this.measuring)
        return this.measure(false);
      if (method === "ui.camera" && Object.keys(params).length && !params.fit) this.moved = true;
    }
    const app = this.app();
    if (app && !this.alone) {
      const answer = await app.request<unknown>(method, params);
      if (method !== "ui.inspect" || !this.shown) return answer;
      const status = answer as { ui: { pickOff: string[] } };
      this.off = status.ui.pickOff;
      return { ...status, measuring: this.measuring };
    }
    if (!this.built) throw new Error("SolidCraft is still starting.");
    switch (method) {
      case "ui.camera":
        if (Object.keys(params).length) {
          this.frame(params);
          this.wake();
        }
        return { ...this.camera };
      case "ui.view":
        this.frame({ fit: true });
        this.wake();
        return {};
      case "ui.set":
        Object.assign(this.set, params);
        if (Array.isArray(params.pickOff)) this.off = params.pickOff as string[];
        if (typeof params.perspective === "boolean")
          this.camera = { ...this.camera, fov: params.perspective ? PERSPECTIVE : 0 };
        this.wake();
        return {};
      case "ui.inspect":
        return this.status();
      case "ui.pick":
        return { hits: (params.pixels as [number, number][]).map((pixel) => this.under(pixel)) };
      case "ui.handles":
        return this.handles(String(params.prefix));
      case "engine.execute":
        return params.command === "tab.view.list"
          ? { views: [{ active: true, id: 1, kind: "model", name: "Model" }] }
          : {};
      default:
        return {};
    }
  }

  private under([x, y]: [number, number]) {
    const at = this.view?.at(x / devicePixelRatio, y / devicePixelRatio, ["edges"]);
    return at ? { point: at.point, normal: at.normal } : null;
  }

  private size() {
    const { clientWidth: width, clientHeight: height } =
      document.getElementById("solidcraft_canvas")!;
    return { width, height };
  }

  private status() {
    const { width, height } = this.size();
    return {
      home: false,
      windows: [],
      viewport: [0, 0, width, height],
      measuring: this.measuring,
      ui: {
        tab: "MODEL",
        layout: "compact",
        paletteOpen: false,
        showNavigationBar: false,
        showBrowser: Boolean(this.panels?.tree),
        showTimeline: this.full,
        pickMode: "faces",
        pickOff: [],
        visualStyle: 0,
        showGrid: true,
        showOrigin: false,
        showSketches: true,
        ...this.set,
        perspective: this.camera.fov > 0,
      },
    };
  }

  private handles(prefix: string) {
    const tree = this.panels?.tree;
    if (prefix === "browser:")
      return tree ? [{ name: "browser:magnifier", x: tree[0] - 72, y: 0 }] : [];
    if (prefix === "axis_view:home")
      return [{ name: prefix, x: this.size().width - HOME_BUTTON.right, y: HOME_BUTTON.top }];
    return [];
  }

  /** The whole part in what the panels leave of the view, looked at the way it is now. */
  private fitted(camera: Camera): Camera {
    const { min, max } = this.built!;
    const { width, height } = this.size();
    const left = this.panels?.tree?.[0] ?? (this.tree() ? BROWSER : 0);
    const top = this.full ? RIBBON : 0;
    const free = [Math.max(1, width - left), Math.max(1, height - top - (this.full ? HISTORY : 0))];
    const { x, y, z } = cameraOrientation(camera);
    const across = [0, 1].map((side) =>
      [x, y, z].reduce(
        (sum, axis, each) => sum + Math.abs(axis[side]!) * (max[each]! - min[each]!),
        0,
      ),
    );
    // Millimetres to each of the page's pixels.
    const scale = Math.max(...across.map((mm, side) => mm / (free[side]! * FILLS[side]!)), 1e-6);
    const lift = ((this.full ? HISTORY : 0) - top) / 2;
    const perMm = camera.fov > 0 ? Math.tan(camera.fov / 2) : ORTHOGRAPHIC_SCALE;
    return {
      ...camera,
      distance: (scale * height) / 2 / perMm,
      target: [x, y, z].map(
        (axis, each) =>
          (min[each]! + max[each]!) / 2 - axis[0]! * (left / 2) * scale - axis[1]! * lift * scale,
      ),
    };
  }

  /** The view as it was left lies under the part, for the panels SolidCraft has yet to draw. */
  private layPicture(canvas: HTMLElement) {
    const { last, full } = this;
    this.pictured = false;
    this.laid = this.layout();
    if (!last?.panels) return this.bare();
    const { width, height } = this.size();
    this.pictured =
      last.panels.full === full &&
      Math.abs(last.at.width - width) <= 2 &&
      Math.abs(last.at.height - height) <= 2;
    const top = full ? RIBBON : 0;
    const bottom = height - (full ? HISTORY : 0);
    // The tree is the same at any size of view, and only starts lower under the full ribbon.
    const from = last.panels.full ? RIBBON : 0;
    if (!this.pictured) {
      if (!last.panels.tree || !this.tree()) return this.bare();
      const [across, down] = last.panels.tree;
      const tree = [across, Math.min(bottom, down - from + top)] as const;
      this.panels = { tree, full };
    } else this.panels = last.panels;
    const under = document.createElement("canvas");
    under.className = "still";
    this.backdrop?.remove();
    this.backdrop = under;
    canvas.after(under);
    const [across, down] = this.panels?.tree ?? [0, 0];
    this.keepTo([
      [across, top],
      [width, top],
      [width, bottom],
      [0, bottom],
      [0, Math.max(top, down)],
      [across, Math.max(top, down)],
    ]);
    const { pictured } = this;
    void createImageBitmap(last.image).then((image) => {
      const scale = image.width / last.at.width;
      under.width = pictured ? image.width : width * scale;
      under.height = pictured ? image.height : height * scale;
      const paper = under.getContext("2d")!;
      if (pictured) return paper.drawImage(image, 0, 0);
      const tree = [across * scale, (down - top) * scale] as const;
      paper.drawImage(image, 0, from * scale, ...tree, 0, top * scale, ...tree);
    });
  }

  private bare() {
    this.dropTree();
    this.panels = this.last?.panels && { tree: null, full: this.full };
    // The ribbon and History have their room before SolidCraft draws them.
    const { width, height } = this.size();
    const [top, bottom] = this.full ? [RIBBON, height - HISTORY] : [0, height];
    this.keepTo([
      [0, top],
      [width, top],
      [width, bottom],
      [0, bottom],
    ]);
  }

  private keepTo(free: [number, number][]) {
    this.free = free;
    this.view!.canvas.style.clipPath = `polygon(${free.map(([x, y]) => `${x}px ${y}px`).join(",")})`;
  }

  /** What this draws of the view just now, for a picture of it. */
  picture() {
    const { view } = this;
    if (!view || !this.shown) return undefined;
    // A WebGL canvas keeps its picture only until the page is next painted.
    this.follow(this.lens);
    if (!this.alone) return { image: view.canvas, whole: false };
    const image = document.createElement("canvas");
    image.width = view.canvas.width;
    image.height = view.canvas.height;
    const paper = image.getContext("2d")!;
    const { width, height } = this.size();
    paper.scale(image.width / width, image.height / height);
    if (this.backdrop) paper.drawImage(this.backdrop, 0, 0, width, height);
    paper.beginPath();
    for (const [x, y] of this.free) paper.lineTo(x, y);
    if (this.backdrop) paper.clip();
    if (!this.resting) {
      const style = getComputedStyle(view.canvas);
      const sky = paper.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, style.getPropertyValue("--view-top").trim());
      sky.addColorStop(1, style.getPropertyValue("--view-bottom").trim());
      paper.fillStyle = sky;
      paper.fillRect(0, 0, width, height);
    }
    paper.drawImage(view.canvas, 0, 0, width, height);
    return { image, whole: true };
  }
}
