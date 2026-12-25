// @effect-diagnostics globalConsole:off globalTimers:off globalDate:off extendsNativeError:off - Browser-owned native synchronization uses wall-clock debounce and diagnostics outside the Effect runtime.
import { sameSourceFiles } from "./nativeSessions";
import { readElementFacts, readPartMesh, type ReadService } from "./partMesh";
import { readOpenedDocument } from "../partContext";
import { nativeDelta, type NativeBindings } from "./projection";
import { plainSizes } from "./plainSizes";
import { withScriptSolids } from "./solidText";
import { sourceParameters } from "./sourceParameters";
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
  /** Why it was not read, where the service names it: "no-script" for a file with no part script. */
  reason?: string;
  unchanged?: boolean;
  name: string;
  document: string;
  script?: string;
  units: string;
  files: Record<string, string>;
  components: unknown[];
  sketches?: {
    consumed?: string | null;
    state?: { frame?: { origin: number[] } } | null;
  }[];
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
  partBuilt?: boolean;
  partBuilding?: boolean;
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
    token?: string;
    unchanged?: boolean;
    /** SolidCraft's part is not what the script makes with this change. */
    rebuild?: boolean;
  }>;
  read?: ReadService;
  note: (text: string) => void;
  built: () => void;
  exports?: (document: string, files: Record<string, string>) => Promise<void>;
  sync?: (payload: Record<string, unknown>, capture?: boolean) => Promise<unknown>;
}

/** The edit service answered, and the part's script is what stands in the way: asking again won't help. */
export class ScriptProblem extends Error {}

const route = "/api/v1/local/edit/";

type PlacedSketch = NonNullable<Trace["sketches"]>[number];

const sketchPlace = (sketch: PlacedSketch) => sketch.state?.frame?.origin;

const offOrigin = (sketch: PlacedSketch) =>
  sketchPlace(sketch)?.some((at) => Math.abs(at) > 1e-6) ?? false;

/** Whether a sketch stands somewhere else after an edit that left the part with the same sketches. */
function movedSketches(before: Trace, after: Trace) {
  return after.sketches?.some((sketch, n) => {
    const old = before.sketches?.[n];
    const was = old && sketchPlace(old);
    return sketchPlace(sketch)?.some((at, axis) => Math.abs(at - (was?.[axis] ?? at)) > 1e-6);
  });
}

async function edit(port: PartPort, action: string, body: Record<string, unknown>) {
  const result = (await port.post(route + action, body)) as Trace | null;
  if (!result) throw new Error("The CAD service did not answer.");
  if (!result.ok)
    throw new Error(result.error || "Could not read this size. Check the part script.");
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

/** What SolidCraft's design is worked out from: the same reading of a script asks for the same design. */
export function designRequest(reading: unknown) {
  const trace = reading as Trace;
  return {
    document: trace.document,
    trace,
    values: sizes(trace),
    labels: [...trace.params.map((p) => p.name), ...editableDimensions(trace).map((d) => d.name)],
  };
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
    /** The script as the project names it, for a person or an agent to read. */
    file: scriptFile(trace),
    sourceFiles: trace.files,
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

function scriptFile(trace: Trace) {
  return Object.keys(trace.files).find((file) => trace.script?.endsWith(`/${file}`)) ?? trace.name;
}

// A frame owns one projection. Only Text2CAD ever writes the project, using the hashes read with the value.
export class ScriptPart {
  private trace: Trace;
  /** The reading of the script that the model on screen was made from. */
  private shown: Trace;
  private revision = 1;
  private loading = false;
  /** The script did not read the last time it was asked for. */
  private unread = false;
  private rebuilding = false;
  /** The service was asked whether it holds this part's document. */
  private asked = false;
  /** Its first build here is still running, so all there is to show is the STEP saved beside it. */
  private firstBuild = false;
  private savedStep: Promise<{ kind: string; id: string } | null> | undefined;
  /** The document the last mesh handed over is of. */
  private meshed: { kind: string; id: string; version: string } | null = null;
  private dirty = true;
  private nativeSynced = false;
  private exportWanted = 0;
  private exportStarted = 0;
  private exportCompleted = 0;
  private exportDue = 0;
  private exportFilesCompleted = 0;
  private exportFilesRun: { revision: number; done: boolean; error?: unknown } | null = null;
  private exportFailure: string | null = null;
  private bindings: NativeBindings = { parameters: {} };
  private design: string | null = null;
  private constructor(
    private file: string,
    private port: PartPort,
    trace: Trace,
  ) {
    this.trace = this.shown = trace;
  }

  get document() {
    return this.trace.document;
  }

  /** The part's script, which names it when it was opened by its document id. */
  get script() {
    return this.trace.script ?? this.trace.name;
  }

  /** `known` is an earlier reading of the part: `refresh` checks its files before a model is made from it. */
  static async open(file: string, port: PartPort, known?: unknown) {
    const early = known as Trace | null | undefined;
    if (early?.ok && early.document && early.files) return new ScriptPart(file, port, early);
    const trace = (await port.post(`${route}state`, { file })) as Trace | null;
    if (trace === null) throw new Error("The CAD service did not answer.");
    if (!trace.ok && trace.reason === "no-script") return null;
    if (!trace.ok) throw new ScriptProblem(trace.error || "The part’s script could not be read.");
    if (!trace.document || !trace.files) return null;
    return new ScriptPart(file, port, trace);
  }

  async call(name: string, args: Record<string, unknown>) {
    // The model on screen stays in use while the script is read, so these never wait for it.
    if (name === "editor_sync" || name === "editor_capture_reply")
      return (await this.port.sync?.(args, name === "editor_capture_reply")) ?? {};
    if (name === "editor_selection" || name === "editor_source_selection")
      return await this.port.solid(
        name === "editor_selection" ? "part_native_selection" : "part_source_selection",
        { ...args, document: this.shown.document, trace: this.shown },
      );
    // Asked for while the design is being worked out, which is what it stands in for.
    if (name === "editor_mesh") return (await this.mesh(args)) ?? { none: true };
    if (name === "editor_facts")
      return (
        (this.port.read && this.meshed && args.version === this.meshed.version
          ? await readElementFacts(this.port.read, this.meshed, args)
          : null) ?? { none: true }
      );
    if (this.loading) {
      if (name === "editor_state") return { unchanged: true, rebuilding: this.rebuilding };
      throw new Error("The part is updating. Try again.");
    }
    this.loading = true;
    try {
      if (name === "editor_workspace_state" || name === "editor_workspace_save") {
        return await this.port.solid(
          name === "editor_workspace_state" ? "part_workspace_state" : "part_workspace_save",
          {
            ...args,
            document: this.trace.document,
            files: this.trace.files,
          },
        );
      }
      if (name === "editor_exports") {
        for (let attempt = 0; attempt < 180; attempt++) {
          const read = await edit(this.port, "state", { file: this.file, files: this.trace.files });
          if (!read.unchanged)
            throw new Error("The source changed before export. Wait for it to reload.");
          await this.updateExports(read, true);
          if (this.exportFilesCompleted >= this.exportWanted)
            return { ok: true, revision: this.revision };
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        throw new Error("The latest export is still rebuilding.");
      }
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
      const size = {
        ...(literal >= 0 ? { literal: args.name } : { dimension: args.name }),
        text: String(value),
      };
      const carried = await this.carriedSketches(size);
      const reply = await edit(this.port, "change", {
        file: this.file,
        files: trace.files,
        ...(carried?.change ?? size),
      });
      const change = reply.change;
      if (!change) throw new Error("No dimension changed.");
      this.trace = reply;
      this.revision++;
      this.dirty = true;
      this.rebuilding = true;
      this.port.note(
        carried?.note ??
          `In edit mode I changed ${change.name} from ${change.from} to ${change.to} (${change.file}, line ${change.line}).`,
      );
      return { ok: true };
    } finally {
      this.loading = false;
    }
  }

  /** The built part's mesh, once the script it was built from is the one last read. */
  private async mesh({ sourceFiles, after }: Record<string, unknown>) {
    const { files, document } = this.trace;
    // Until the service was asked, the reading may be one the script has moved past.
    if (!this.port.read || !this.asked) return null;
    if (this.rebuilding)
      return this.firstBuild && !sourceFiles && after === undefined
        ? this.savedMesh(this.port.read)
        : null;
    if (sourceFiles && sameSourceFiles(sourceFiles as Record<string, string>, files)) return null;
    const mesh = await readPartMesh(
      this.port.read,
      { kind: "model", id: document },
      typeof after === "string" ? after : undefined,
    );
    if (!mesh || this.rebuilding || this.trace.files !== files) return null;
    this.meshed = { kind: "model", id: document, version: mesh.version };
    return {
      ...mesh,
      name: this.trace.name,
      file: scriptFile(this.trace),
      sourceFiles: files,
    };
  }

  private async savedMesh(read: ReadService) {
    // The file a script writes is its first part's, which alone goes by the script's name.
    const file =
      scriptFile(this.trace).replace(/^.*\//, "") === `${this.trace.name}.py`
        ? this.trace.script?.replace(/\.py$/i, ".step")
        : null;
    if (!file) return null;
    this.savedStep ??= this.port.post("/api/v1/documents", { path: file }).then(readOpenedDocument);
    const step = await this.savedStep;
    const mesh = step && (await readPartMesh(read, step));
    if (!step || !mesh || !this.rebuilding) return null;
    this.meshed = { ...step, version: mesh.version };
    return { ...mesh, name: this.trace.name, file: scriptFile(this.trace), saved: true };
  }

  /** The edit that resizes the part and keeps its sketches on the faces they are drawn on. */
  private async carriedSketches(operation: Record<string, unknown>) {
    if (!this.trace.sketches?.some((sketch) => sketch.consumed && offOrigin(sketch))) return null;
    const { change, note } = await this.port.solid("part_resize", {
      document: this.trace.document,
      trace: this.trace,
      operation,
    });
    return change ? { change, note } : null;
  }

  private async nativeChange(args: Record<string, unknown>) {
    if (this.rebuilding || this.dirty || args.revision !== this.revision)
      throw new Error("The part changed. Read the current script before editing.");
    if (typeof args.before !== "string" || typeof args.after !== "string")
      throw new Error("Expected native design snapshots.");
    const before = plainSizes(withScriptSolids(args.before, this.design));
    const after = plainSizes(withScriptSolids(args.after, this.design));
    const delta = nativeDelta(before, after, this.bindings);
    if (delta.kind === "unchanged") return { unchanged: true };
    const transaction = await this.port.solid("part_history_begin", {
      document: this.trace.document,
      trace: this.trace,
      before,
      after,
    });
    let operation: Record<string, unknown>;
    let note: string;
    let resizes = delta.kind === "size";
    // SolidCraft can't replay these parts itself, so the script rebuilds them.
    let rebuilds = Boolean(this.bindings.solid || this.bindings.assembly?.scripted);
    let stale = false;
    if (transaction.change) {
      operation = transaction.change;
      note = transaction.note ?? "Updated source from native undo/redo.";
    } else if (delta.kind === "size") {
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
      const carried = await this.carriedSketches(operation);
      operation = carried?.change ?? operation;
      note = carried?.note ?? `In SolidCraft I changed ${delta.name} to ${text}.`;
    } else {
      const translated = await this.port.solid("part_native_change", {
        document: this.trace.document,
        trace: this.trace,
        before,
        after,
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
      resizes = "input" in operation;
      stale = translated.rebuild === true;
      const carried = resizes ? await this.carriedSketches(operation) : null;
      operation = carried?.change ?? operation;
      note = carried?.note ?? note;
    }
    const reply = await edit(this.port, "change", {
      ...operation,
      file: this.file,
      files: this.trace.files,
      ...(rebuilds ? {} : { rebuild: false }),
    });
    if (!reply.change) throw new Error("No script change was saved.");
    if (!rebuilds && (stale || (resizes && movedSketches(this.trace, reply)))) {
      // SolidCraft leaves a sketch where it was drawn, and a size only where it was retyped, so the
      // script's own part is shown instead.
      rebuilds = true;
      await edit(this.port, "change", { file: this.file, build: true });
    }
    try {
      await this.port.solid("part_history_commit", {
        token: transaction.token,
        document: reply.document,
        trace: reply,
      });
    } catch (error) {
      console.warn("Native undo transaction unavailable", error);
    }
    this.trace = this.shown = reply;
    this.revision++;
    if (rebuilds) {
      this.dirty = this.rebuilding = true;
      this.port.note(note);
      return { ok: true, rebuilding: true };
    }
    this.dirty = false;
    this.rebuilding = false;
    this.nativeSynced = true;
    this.exportWanted = this.revision;
    this.exportDue = Date.now() + 500;
    this.port.note(note);
    // Refresh source mappings without evaluating or importing a native document.
    try {
      const mapped = await this.port.solid("part_bindings", {
        trace: reply,
        nativeDocument: after,
        previousMapping: this.bindings,
      });
      this.bindings = mapped.native ?? { parameters: {} };
    } catch (error) {
      // The source write already succeeded. Acknowledge it, never retry that mutation.
      this.bindings = { parameters: {} };
      console.warn("Native source bindings unavailable", error);
    }
    return {
      ok: true,
      revision: this.revision,
      sourceFiles: this.trace.files,
      nativeReconcile: { parameters: sourceParameters(this.trace.params, this.bindings) },
    };
  }

  private async updateExports(read: Trace, immediate = false) {
    if (!this.exportWanted) return;
    const build = read.building;
    const active = build && build.done < build.scripts.length;
    if (this.exportStarted && !active) {
      // CAD exposes the latest global batch. Another part may have replaced it;
      // never treat an unrelated completion as proof that this export is current.
      const ours = build?.documents.includes(this.trace.document);
      if (ours && build?.error && this.exportStarted === this.exportWanted)
        throw new Error(build.error);
      if (ours && !build?.error) this.exportCompleted = this.exportStarted;
      this.exportStarted = 0;
    }
    const written = this.exportFilesRun;
    if (written?.done) {
      if (written.error && written.revision === this.exportWanted) throw written.error;
      if (!written.error) this.exportFilesCompleted = written.revision;
      this.exportFilesRun = null;
      if (this.exportFilesCompleted === this.exportWanted) this.port.built();
    }
    if (
      this.exportCompleted === this.exportWanted &&
      this.exportFilesCompleted < this.exportWanted &&
      !this.exportFilesRun
    ) {
      if (!this.port.exports) {
        this.exportFilesCompleted = this.exportWanted;
        this.port.built();
      } else {
        const run = { revision: this.exportWanted, done: false, error: undefined as unknown };
        this.exportFilesRun = run;
        // The CLI write is asynchronous: native source synchronization must remain available.
        void this.port.exports(this.trace.document, { ...this.trace.files }).then(
          () => {
            run.done = true;
          },
          (error) => {
            run.error = error;
            run.done = true;
          },
        );
      }
    }
    if (
      !active &&
      !this.exportStarted &&
      !this.exportFilesRun &&
      this.exportCompleted < this.exportWanted &&
      (immediate || Date.now() >= this.exportDue)
    ) {
      await edit(this.port, "change", { file: this.file, build: true });
      this.exportStarted = this.exportWanted;
    }
  }

  /** Whether this part is still building. The parts that use it build after it, and nobody waits for them. */
  private async pending(build: Trace["building"]) {
    if (!build || build.done >= build.scripts.length) return false;
    if (!build.documents.includes(this.trace.document)) return false;
    return (await edit(this.port, "state", { file: this.file, probe: true })).partBuilding === true;
  }

  private async refresh(args: Record<string, unknown>) {
    const { file, port } = this;
    if (
      args.sourceFiles &&
      !sameSourceFiles(args.sourceFiles as Record<string, string>, this.trace.files)
    )
      args = { ...args, revision: undefined };
    const read = await edit(port, "state", { file, files: this.trace.files }).catch((error) => {
      this.unread = true;
      throw error;
    });
    if (read.unchanged) {
      try {
        await this.updateExports(read);
        this.exportFailure = null;
      } catch (error) {
        // A generated-file failure must not interrupt native modeling. Explicit exports
        // still surface the failure through editor_exports rather than serving stale files.
        const message = String(error);
        if (message !== this.exportFailure)
          console.warn("SolidCraft background export failed", error);
        this.exportFailure = message;
      }
    }
    let build = read.building;
    // A build that ran while the script did not read says nothing about the one that does.
    if (this.unread && this.rebuilding && read.unchanged)
      build = (await edit(port, "change", { file, build: true })).building;
    this.unread = false;
    if (!read.unchanged) {
      // A build already running for an earlier change read an earlier script.
      if (this.rebuilding || !(await this.pending(build)))
        build = (await edit(port, "change", { file, build: true })).building;
      this.nativeSynced = false;
      this.exportWanted = this.exportStarted = this.exportCompleted = this.exportFilesCompleted = 0;
      // Keep an older asynchronous writer as a barrier. Its hash check may reject
      // it, but only waiting for completion prevents it overwriting newer files.
      this.trace = read;
      this.revision++;
      this.dirty = true;
      this.rebuilding = true;
    }
    if (!this.asked) {
      // A part never built on this machine (a project just copied, an example) has no document to open.
      const held = await edit(port, "state", { file, probe: true });
      if (held.partBuilt === false && !this.rebuilding) {
        if (!held.partBuilding)
          build = (await edit(port, "change", { file, build: true })).building;
        this.rebuilding = this.dirty = this.firstBuild = true;
      }
      this.asked = true;
    }
    if (this.rebuilding || !this.nativeSynced) {
      if (await this.pending(build)) {
        this.rebuilding = this.dirty = true;
        return { unchanged: true, rebuilding: true };
      }
    }
    if (this.rebuilding) {
      if (build?.error) throw new Error(build.error);
      // Agent edits and version restores already rebuilt the source document. Reuse
      // that completed build to refresh sibling files without delaying native import.
      // A first build here follows no edit, and opening a part must not rewrite its files.
      this.exportWanted = this.exportCompleted = this.firstBuild ? 0 : this.revision;
      this.exportStarted = 0;
      this.rebuilding = this.firstBuild = false;
      await this.updateExports(read, true);
    }
    if (!this.dirty && this.nativeSynced && !args.force && args.revision === this.revision)
      return { unchanged: true, revision: this.revision };
    if (!this.dirty && !args.force && args.revision === this.revision) return { unchanged: true };
    const result = await port.solid("part_design", designRequest(this.trace));
    // STEP conversion can outlive an agent save. Never publish the old design with a newer script.
    const verified = await edit(port, "state", { file, files: this.trace.files });
    if (!verified.unchanged) {
      this.dirty = true;
      return { unchanged: true, rebuilding: true };
    }
    this.dirty = false;
    this.shown = this.trace;
    this.bindings = result.native ?? { parameters: {} };
    this.design = result.design;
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
