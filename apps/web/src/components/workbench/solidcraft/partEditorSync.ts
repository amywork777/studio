import {
  designText,
  editorSizes,
  handEditNote,
  judgeEdit,
  type EditorSize,
  type ListedParameter,
  type TracedSize,
} from "./partEditor.logic";

/** The CAD service's reading of a part (`/api/v1/local/edit/state`, `.../change`). */
export interface PartState {
  readonly ok?: boolean;
  readonly unchanged?: boolean;
  readonly error?: string;
  readonly name?: string;
  readonly document?: string;
  readonly root?: string;
  readonly files?: Readonly<Record<string, string>>;
  readonly params?: ReadonlyArray<TracedSize>;
  readonly change?: Record<string, unknown>;
  readonly partBuilding?: boolean;
}

/** Studio's side: the CAD service, and the part's STEP as the engine built it. */
export interface PartService {
  readonly state: (body: Record<string, unknown>) => Promise<PartState | null>;
  readonly change: (body: Record<string, unknown>) => Promise<PartState | null>;
  /** Builds the part from its script as it is now (a script changed outside the editor). */
  readonly rebuild: () => Promise<void>;
  /** The part's document as STEP text, once the engine has built it. */
  readonly step: (
    state: PartState,
  ) => Promise<{ readonly text: string } | { readonly error: string }>;
}

/** SolidCraft's side, its editor embed's control methods (`window.solidcraft`). */
export interface DesignEditor {
  readonly revision: () => Promise<string>;
  readonly exportDesign: () => Promise<{ readonly text: string; readonly revision: string }>;
  readonly importDesign: (text: string, name: string) => Promise<void>;
  readonly userParameters: () => Promise<ReadonlyArray<ListedParameter>>;
}

export type PartEditorStatus =
  | { readonly kind: "loading" }
  | { readonly kind: "ready" }
  | { readonly kind: "syncing"; readonly what: string }
  | { readonly kind: "said"; readonly text: string; readonly failed: boolean };

export interface PartEditorEvents {
  /** A hand edit for the AI's next message (`Hand edit` note). */
  readonly handEdit: (note: string) => void;
  readonly status: (status: PartEditorStatus) => void;
}

const UNDONE =
  "The part editor changes only the part's named sizes, so that change was undone. Ask the AI, or change the script.";

/**
 * One part in the part editor. The script stays the source: what SolidCraft shows is always made
 * from it, a size changed there goes into the script first, and the script changed elsewhere (the
 * AI, a hand edit in the code) comes back into SolidCraft. `tick` is called on a timer; one step
 * runs at a time.
 */
export class PartEditorSync {
  private files: Readonly<Record<string, string>> | undefined;
  private sizes: ReadonlyArray<EditorSize> = [];
  private handed: { readonly text: string; readonly revision: string } | null = null;
  private busy = false;

  constructor(
    private readonly file: string,
    private readonly service: PartService,
    private readonly editor: DesignEditor,
    private readonly events: PartEditorEvents,
  ) {}

  /** Reads the part and hands it to SolidCraft. */
  async load(): Promise<void> {
    await this.step(async () => {
      this.events.status({ kind: "loading" });
      await this.show(await this.service.state({ file: this.file }));
    });
  }

  /** One look at both sides: SolidCraft's edit first, else the script changed elsewhere. */
  async tick(): Promise<void> {
    await this.step(async () => {
      if (this.handed === null) return;
      const revision = await this.editor.revision();
      if (revision !== this.handed.revision) return this.edited();
      const state = await this.service.state({ file: this.file, files: this.files });
      if (state === null || state.unchanged === true) return;
      this.events.status({ kind: "syncing", what: "The script changed; building it" });
      await this.service.rebuild();
      await this.show(state);
    });
  }

  private async step(work: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await work();
    } catch (error) {
      this.events.status({
        kind: "said",
        text: error instanceof Error ? error.message : String(error),
        failed: true,
      });
    } finally {
      this.busy = false;
    }
  }

  /** The part as the script now makes it, handed to SolidCraft. */
  private async show(state: PartState | null): Promise<void> {
    if (state === null || state.ok !== true) {
      this.events.status({
        kind: "said",
        text: state?.error ?? "Studio's CAD service did not answer.",
        failed: true,
      });
      return;
    }
    const step = await this.service.step(state);
    if ("error" in step) {
      this.events.status({ kind: "said", text: step.error, failed: true });
      return;
    }
    this.files = state.files;
    this.sizes = editorSizes(state.params ?? []);
    const name = state.name ?? this.file.split(/[\\/]/).pop() ?? "Part";
    await this.editor.importDesign(
      designText({ name, stepFile: `${name}.step`, step: step.text, sizes: this.sizes }),
      name,
    );
    this.handed = await this.editor.exportDesign();
    this.events.status({ kind: "ready" });
  }

  /** SolidCraft's design moved on: sizes go into the script, anything else is undone. */
  private async edited(): Promise<void> {
    const handed = this.handed;
    if (handed === null) return;
    const now = await this.editor.exportDesign();
    const edit = judgeEdit({
      before: handed.text,
      after: now.text,
      sizes: this.sizes,
      listed: await this.editor.userParameters(),
    });
    if (edit.kind === "none") {
      this.handed = { text: handed.text, revision: now.revision };
      return;
    }
    if (edit.kind === "other") {
      await this.editor.importDesign(handed.text, JSON.parse(handed.text).name ?? "Part");
      this.handed = await this.editor.exportDesign();
      this.events.status({ kind: "said", text: UNDONE, failed: false });
      return;
    }
    let state: PartState | null = null;
    for (const { size, text } of edit.changes) {
      this.events.status({ kind: "syncing", what: `Writing ${size.scriptName} into the script` });
      const reply = await this.service.change({
        file: this.file,
        files: this.files,
        literal: size.literal,
        text,
      });
      if (reply === null || reply.ok !== true) {
        // Refused (the script changed since it was read): show the part as the script is now.
        await this.show(await this.service.state({ file: this.file }));
        this.events.status({
          kind: "said",
          text: reply?.error ?? "The change was not written.",
          failed: true,
        });
        return;
      }
      state = reply;
      this.files = reply.files;
      if (reply.change !== undefined) this.events.handEdit(handEditNote(reply.change));
    }
    this.events.status({ kind: "syncing", what: "Rebuilding the part" });
    await this.show(state);
  }
}
