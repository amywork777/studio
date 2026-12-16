// @effect-diagnostics globalConsole:off - Native synchronization diagnostics stay in the developer console.
import { nativeDelta, type NativeBindings } from "./projection";
import type { DesignParameter } from "./designState";
import type { ModelDimension } from "./dimensions";

interface Size {
  id: string;
  name: string;
  text: string;
  value: number;
  unit: string;
  file: string;
  line: number;
}
interface Trace {
  ok: boolean;
  error?: string;
  unchanged?: boolean;
  name: string;
  document: string;
  units: string;
  files: Record<string, string>;
  components: unknown[];
  sketches?: unknown[];
  rows?: unknown[];
  params: Size[];
  dimensions: (Pick<ModelDimension, "label" | "anchor" | "lines"> & {
    id: string;
    name: string;
    display: string;
    unit?: string;
    row: string;
    leaves: string[];
  })[];
  features: {
    key: string;
    kind: string;
    name?: string;
    named?: string;
    rows: string[];
    sketch?: { label: string; plane: string } | null;
  }[];
  building?: { scripts: string[]; done: number; error: string | null; documents: string[] };
  change?: { name: string; from: string; to: string; file: string; line: number };
}

interface ScriptSource {
  name: string;
  text: string;
}

export interface PartPort {
  post: (route: string, body: Record<string, unknown>) => Promise<unknown>;
  solid: (
    tool: string,
    args: Record<string, unknown>,
  ) => Promise<{
    parameters: DesignParameter[];
    design: string | null;
    source?: ScriptSource | null;
    native?: NativeBindings;
    change?: Record<string, unknown>;
    note?: string;
    unchanged?: boolean;
  }>;
  note: (text: string) => void;
  built: () => void;
}

const route = "/api/v1/local/edit/";
async function edit(port: PartPort, action: string, body: Record<string, unknown>) {
  const result = (await port.post(route + action, body)) as Trace | null;
  if (!result?.ok)
    throw new Error(result?.error || "Could not read this size. Check the part script.");
  return result;
}

function editableDimensions(trace: Trace) {
  return trace.dimensions.filter((d) => d.leaves.length && Number.isFinite(Number(d.display)));
}
function sizes(trace: Trace) {
  return [
    ...trace.params.map((p) => p.value),
    ...editableDimensions(trace).map((d) => Number(d.display)),
  ];
}

function snapshot(
  trace: Trace,
  parameters: DesignParameter[],
  design: string | null,
  revision: number,
  source?: ScriptSource | null,
  bindings?: NativeBindings,
) {
  const named = trace.params.map((p, i) => ({
    ...parameters[i],
    name: p.id,
    label: trace.params.some((other) => other.id !== p.id && other.name === p.name)
      ? `${p.name} · ${p.file}`
      : p.name,
    expression: p.text,
    unit: p.unit,
  }));
  const counts = new Map<string, number>();
  const timeline = trace.features.map((f, i) => {
    const n = (counts.get(f.kind) ?? 0) + 1;
    counts.set(f.kind, n);
    return {
      id: i,
      name: f.named || f.name || f.kind + n,
      sketch: f.sketch,
      rows: [f.key, ...(f.rows ?? [])],
      type: f.kind,
    };
  });
  const dimensions = editableDimensions(trace).map((d) => ({
    ...d,
    param: d.id,
  }));
  return {
    unchanged: false as const,
    script: true,
    revision,
    name: trace.name,
    path: trace.document,
    units: trace.units,
    timeline,

    dimensions,
    parameters: named,
    design,
    source,
    native: bindings,
  };
}

export type ScriptSnapshot = ReturnType<typeof snapshot>;

// A frame owns one projection. Only Text2CAD ever writes the project, using the hashes read with the value.
export class ScriptPart {
  private trace: Trace;
  private revision = 1;
  private loading = false;
  private rebuilding = false;
  private dirty = true;
  private nativeSynced = false;
  private bindings: NativeBindings = { parameters: {} };
  private constructor(
    private file: string,
    private port: PartPort,
    trace: Trace,
  ) {
    this.trace = trace;
  }

  get document() {
    return this.trace.document;
  }

  static async open(file: string, port: PartPort) {
    const trace = await edit(port, "state", { file });
    if (!trace.document || trace.components.length || !trace.files) return null;
    return new ScriptPart(file, port, trace);
  }

  async call(name: string, args: Record<string, unknown>) {
    if (this.loading) {
      if (name === "editor_state") return { unchanged: true, rebuilding: this.rebuilding };
      throw new Error("The part is updating. Try again.");
    }
    this.loading = true;
    try {
      if (name === "editor_state") return await this.refresh(args);
      if (name === "editor_native_change") return await this.nativeChange(args);
      if (name !== "editor_change") {
        this.dirty = true;
        throw new Error("This native operation cannot round-trip yet. The preview is unsaved.");
      }
      if (this.rebuilding || this.dirty || args.revision !== this.revision)
        throw new Error("The part changed. Read the new sizes before editing.");
      const trace = this.trace;
      const literal = trace.params.findIndex((p) => p.id === args.name);
      const dimension = editableDimensions(trace).findIndex((d) => d.id === args.name);
      if (literal < 0 && dimension < 0) throw new Error("Unknown dimension.");
      const index = literal >= 0 ? literal : trace.params.length + dimension;
      const expression = String(args.expression).trim();
      if (
        !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(expression) ||
        !Number.isFinite(Number(expression))
      )
        throw new Error("Enter a number.");
      const evaluated = await this.port.solid("part_dimension", {
        values: sizes(trace),
        change: { index, expression },
      });
      const value = evaluated.parameters[index]?.value;
      if (!Number.isFinite(value)) throw new Error("SolidCraft could not resolve this size.");
      const reply = await edit(this.port, "change", {
        file: this.file,
        files: trace.files,
        ...(literal >= 0 ? { literal: args.name } : { dimension: args.name }),
        text: String(value),
      });
      const change = reply.change;
      if (!change) throw new Error("No dimension changed.");
      this.trace = reply;
      this.revision++;
      this.dirty = true;
      this.rebuilding = true;
      this.port.note(
        `In edit mode I changed ${change.name} from ${change.from} to ${change.to} (${change.file}, line ${change.line}).`,
      );
      return { ok: true };
    } finally {
      this.loading = false;
    }
  }

  private async nativeChange(args: Record<string, unknown>) {
    if (this.rebuilding || this.dirty || args.revision !== this.revision)
      throw new Error("The part changed. Read the current script before editing.");
    if (typeof args.before !== "string" || typeof args.after !== "string")
      throw new Error("Expected native design snapshots.");
    const delta = nativeDelta(args.before, args.after, this.bindings);
    if (delta.kind === "unchanged") return { unchanged: true };
    let operation: Record<string, unknown>;
    let note: string;
    if (delta.kind === "size") {
      const value = Number(delta.expression);
      if (!delta.expression.trim() || !Number.isFinite(value))
        throw new Error("Native expressions cannot round-trip yet. Enter a numeric value.");
      const binding = delta.binding;
      const text = String(value * (binding.scale ?? 1));
      const input =
        binding.input ??
        (binding.row !== undefined && binding.index !== undefined
          ? { row: binding.row, index: binding.index }
          : undefined);
      operation = binding.literal
        ? { literal: binding.literal, text }
        : binding.dimension
          ? { dimension: binding.dimension, text }
          : input
            ? { input, text }
            : {};
      if (!Object.keys(operation).length)
        throw new Error("This native dimension has no script mapping.");
      note = `In SolidCraft I changed ${delta.name} to ${text}.`;
    } else {
      const translated = await this.port.solid("part_native_change", {
        document: this.trace.document,
        trace: this.trace,
        before: args.before,
        after: args.after,
        mapping: this.bindings,
      });
      if (translated.unchanged) return { unchanged: true };
      if (!translated.change)
        throw new Error(
          `Native ${delta.types.join(", ") || "structural"} edits cannot round-trip yet. The preview is unsaved.`,
        );
      operation = translated.change;
      note =
        translated.note ?? `In SolidCraft I edited ${delta.types.join(", ")} in the part script.`;
    }
    const reply = await edit(this.port, "change", {
      ...operation,
      file: this.file,
      files: this.trace.files,
      rebuild: false,
    });
    if (!reply.change) throw new Error("No script change was saved.");
    this.trace = reply;
    this.revision++;
    this.dirty = false;
    this.rebuilding = false;
    this.nativeSynced = true;
    this.port.note(note);
    // Refresh source mappings without evaluating or importing a native document.
    try {
      const mapped = await this.port.solid("part_bindings", { trace: reply });
      this.bindings = mapped.native ?? { parameters: {} };
    } catch (error) {
      // The source write already succeeded. Acknowledge it, never retry that mutation.
      this.bindings = { parameters: {} };
      console.warn("Native source bindings unavailable", error);
    }
    return { ok: true, revision: this.revision };
  }

  private async refresh(args: Record<string, unknown>) {
    const { file, port } = this;
    const read = await edit(port, "state", { file, files: this.trace.files });
    let build = read.building;
    if (!read.unchanged) {
      if (!build?.documents.includes(read.document) || build.done >= build.scripts.length) {
        build = (await edit(port, "change", { file, build: true })).building;
      }
      this.nativeSynced = false;
      this.trace = read;
      this.revision++;
      this.dirty = true;
      this.rebuilding = true;
    }
    if (
      !this.nativeSynced &&
      build?.documents.includes(this.trace.document) &&
      build.done < build.scripts.length
    ) {
      this.rebuilding = true;
      this.dirty = true;
    }
    if (this.rebuilding) {
      if (build && build.done < build.scripts.length) return { unchanged: true, rebuilding: true };
      if (build?.error) throw new Error(build.error);
      this.rebuilding = false;
      port.built();
    }
    if (!this.dirty && this.nativeSynced && !args.force)
      return { unchanged: true, revision: this.revision };
    if (!this.dirty && !args.force && args.revision === this.revision) return { unchanged: true };
    const result = await port.solid("part_design", {
      document: this.trace.document,
      trace: this.trace,
      values: sizes(this.trace),
      labels: [
        ...this.trace.params.map((p) => p.name),
        ...editableDimensions(this.trace).map((d) => d.name),
      ],
    });
    // STEP conversion can outlive an agent save. Never publish the old design with a newer script.
    const verified = await edit(port, "state", { file, files: this.trace.files });
    if (!verified.unchanged) {
      this.dirty = true;
      return { unchanged: true, rebuilding: true };
    }
    this.dirty = false;
    this.bindings = result.native ?? { parameters: {} };
    return snapshot(
      this.trace,
      result.parameters,
      result.design,
      this.revision,
      result.source,
      result.native,
    );
  }
}
