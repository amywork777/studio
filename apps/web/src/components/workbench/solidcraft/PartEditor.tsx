import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { pluginEnvironment } from "~/state/plugins";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { useProjectModels } from "../useFolderModels";
import { useCadService, type CadPost } from "../useVersions";
import type { ListedParameter } from "./partEditor.logic";
import {
  PartEditorSync,
  type DesignEditor,
  type PartEditorStatus,
  type PartService,
  type PartState,
} from "./partEditorSync";

/** SolidCraft's browser app, built into Studio's web app (`scripts/studio-solidcraft-web.sh`). */
const EDITOR_PAGE = `${import.meta.env.BASE_URL}solidcraft/index.html?embed=editor`;
const TICK_MS = 900;

let built: Promise<boolean> | null = null;
/**
 * Whether this Studio has the editor built in. Without it a part opens in the CAD view's edit mode
 * as before; the dev server would otherwise answer the missing page with Studio's own.
 */
function partEditorBuilt(): Promise<boolean> {
  built ??= fetch(`${import.meta.env.BASE_URL}solidcraft/REVISION`)
    .then((reply) => reply.ok && !(reply.headers.get("content-type") ?? "").includes("html"))
    .catch(() => false);
  return built;
}

interface SolidCraftApi {
  readonly request: (method: string, params?: unknown) => Promise<unknown>;
  readonly execute: (command: string, params?: unknown) => Promise<unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The embed's `window.solidcraft`, once its wasm has started. */
async function solidCraftOf(frame: HTMLIFrameElement): Promise<SolidCraftApi> {
  for (let tries = 0; tries < 600; tries += 1) {
    const api = (frame.contentWindow as (Window & { solidcraft?: SolidCraftApi }) | null)
      ?.solidcraft;
    if (api !== undefined) return api;
    await sleep(100);
  }
  throw new Error(
    "The part editor did not start. Run scripts/studio-solidcraft-web.sh to build it.",
  );
}

function designEditor(api: SolidCraftApi): DesignEditor {
  const revisionOf = (reply: unknown) =>
    isRecord(reply) ? `${String(reply.document_id)}:${String(reply.revision)}` : "";
  return {
    revision: async () => revisionOf(await api.request("document.revision")),
    exportDesign: async () => {
      const reply = await api.request("document.export");
      return { text: isRecord(reply) ? String(reply.text) : "", revision: revisionOf(reply) };
    },
    importDesign: async (text, name) => {
      await api.request("document.import", { text, name });
    },
    userParameters: async () => {
      const reply = await api.execute("parameters.list", { filter: "user" });
      const rows = isRecord(reply) && Array.isArray(reply.parameters) ? reply.parameters : [];
      return rows.filter(isRecord).map((row): ListedParameter => ({
        name: String(row.name),
        expression: String(row.expression),
        value: typeof row.value === "number" ? row.value : null,
        unit: String(row.unit ?? ""),
        source: String(row.source ?? ""),
      }));
    },
  };
}

/**
 * The part editor: SolidCraft's editor over a part whose script is its source, in place of the
 * CAD view's edit mode. `partEditorSync.ts` keeps the two in step; this frames it and wires it to
 * Studio's CAD service, its export and the chat's hand-edit note.
 */
export function PartEditor(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly file: string;
  readonly front: boolean;
  readonly onAddContext?: ((content: ReadonlyArray<unknown>) => void) | undefined;
  readonly onShowViewer: () => void;
}) {
  const threadRef = scopeThreadRef(props.environmentId, props.threadId);
  const cad = useCadService(threadRef);
  const exportModel = useAtomCommand(pluginEnvironment.exportModel, { reportFailure: false });
  const readFile = useAtomQueryRunner(projectEnvironment.readFile, {
    reportFailure: false,
    refresh: true,
  });
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState<PartEditorStatus>({ kind: "loading" });
  // What the session calls, read as they are now, so a re-render does not restart it.
  const now = useEffectEvent(() => ({
    cad,
    exportModel,
    readFile,
    front: props.front,
    onAddContext: props.onAddContext,
  }));
  const ready = cad !== null;
  const { environmentId, file } = props;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs the SolidCraft page and its timer, outside React.
  useEffect(() => {
    if (!loaded || !ready || frame.current === null) return;
    let stopped = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const post: CadPost = (path, body) => {
      const { cad: ask } = now();
      return ask === null ? Promise.resolve(null) : ask(path, body);
    };
    const asState = (reply: unknown) => (isRecord(reply) ? (reply as PartState) : null);
    const service: PartService = {
      state: async (body) => asState(await post("/api/v1/local/edit/state", body)),
      change: async (body) => asState(await post("/api/v1/local/edit/change", body)),
      // As New part builds a script (`buildPart`): the engine does not build on a file's change.
      rebuild: async () => {
        await post("/api/v1/local/edit/change", { file, build: true });
      },
      step: async (state) => {
        if (state.document === undefined || state.root === undefined)
          return { error: "The part has no build to show yet." };
        for (let tries = 0; tries < 240; tries += 1) {
          const probe = await post("/api/v1/local/edit/state", { file, probe: true });
          if (!isRecord(probe) || probe.partBuilding !== true) break;
          await sleep(500);
        }
        const name = (state.name ?? "part").replace(/[^\w.-]/g, "_");
        const relativePath = `.studio/part-editor/${name}.step`;
        const written = await now().exportModel({
          environmentId,
          input: { cwd: state.root, source: state.document, destinations: [relativePath] },
        });
        if (written._tag === "Failure") {
          const failure = squashAtomCommandFailure(written);
          return {
            error: failure instanceof Error ? failure.message : "The part could not be exported.",
          };
        }
        const read = await now().readFile({
          environmentId,
          input: { cwd: state.root, relativePath },
        });
        if (read._tag !== "Success") return { error: "The part's STEP could not be read." };
        if (read.value.truncated)
          return { error: "This part is too large for the part editor yet (over 1 MB as STEP)." };
        return { text: read.value.contents };
      },
    };
    const name = file.split(/[\\/]/).pop() ?? file;
    void solidCraftOf(frame.current)
      .then(async (api) => {
        if (stopped) return;
        const sync = new PartEditorSync(file, service, designEditor(api), {
          handEdit: (note) =>
            now().onAddContext?.([
              { type: "text", text: note, _meta: { "openai/title": `Hand edit · ${name}` } },
            ]),
          status: (next) => {
            if (!stopped) setStatus(next);
          },
        });
        await sync.load();
        if (stopped) return;
        timer = setInterval(() => {
          if (now().front) void sync.tick();
        }, TICK_MS);
      })
      .catch((error: unknown) => {
        if (!stopped)
          setStatus({
            kind: "said",
            text: error instanceof Error ? error.message : String(error),
            failed: true,
          });
      });
    return () => {
      stopped = true;
      if (timer !== undefined) clearInterval(timer);
    };
  }, [loaded, ready, environmentId, file]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PartEditorBar onSwitch={props.onShowViewer} switchLabel="CAD viewer">
        {status.kind === "loading" || status.kind === "syncing" ? (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Spinner className="size-3" />
            {status.kind === "loading" ? "Reading the part" : status.what}
          </span>
        ) : status.kind === "said" ? (
          <span className={status.failed ? "text-destructive" : "text-muted-foreground"}>
            {status.text}
          </span>
        ) : (
          <span className="text-muted-foreground">Named sizes change the script.</span>
        )}
      </PartEditorBar>
      <iframe
        ref={frame}
        title="Part editor"
        src={EDITOR_PAGE}
        // Same origin on purpose: Studio drives the editor through its `window.solidcraft`.
        // oxlint-disable-next-line react/iframe-missing-sandbox -- Studio's own build, served by Studio.
        sandbox="allow-scripts allow-same-origin allow-downloads"
        className="min-h-0 w-full flex-1 border-0"
        onLoad={() => setLoaded(true)}
      />
    </div>
  );
}

/** The strip above the part editor or the CAD view of a part: what it is doing, and the way to the other. */
export function PartEditorBar(props: {
  readonly children?: React.ReactNode;
  readonly switchLabel: string;
  readonly onSwitch: () => void;
}) {
  return (
    <div className="flex h-8 shrink-0 items-center gap-2 border-b px-2 text-xs">
      <span className="font-medium">Part editor</span>
      <div className="min-w-0 flex-1 truncate">{props.children}</div>
      <Button size="xs" variant="ghost" onClick={props.onSwitch}>
        {props.switchLabel}
      </Button>
    </div>
  );
}

/**
 * Whether the CAD tab's file is a part with a script beside it (the CAD service's probe, as edit
 * mode asks it): null until known, and for anything that is not.
 */
export function usePartEditable(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  file: string | null,
): boolean | null {
  const cad = useCadService(scopeThreadRef(environmentId, threadId));
  const [known, setKnown] = useState<{ readonly file: string; readonly editable: boolean } | null>(
    null,
  );
  const ready = cad !== null;
  const ask = useEffectEvent((body: unknown) =>
    cad === null ? Promise.resolve(null) : cad("/api/v1/local/edit/state", body),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks Studio's CAD service, outside React, once per file.
  useEffect(() => {
    if (file === null || !ready) return;
    let stopped = false;
    void partEditorBuilt()
      .then((present) => (present ? ask({ file, probe: true }) : null))
      .then((reply) => {
        if (!stopped) setKnown({ file, editable: isRecord(reply) && reply.editable === true });
      });
    return () => {
      stopped = true;
    };
  }, [file, ready]);
  return file !== null && known?.file === file ? known.editable : null;
}

/**
 * The script of the part a CAD tab shows: its file, or for a tab that opens a model by its
 * document id (a new part's), that model's script as the project's model list holds it.
 */
export function usePartScript(input: {
  readonly environmentId: EnvironmentId;
  readonly file: string | undefined;
  readonly source: unknown;
  readonly folder: string | undefined;
  readonly mutationId?: string | null | undefined;
}): string | undefined {
  const id = input.file === undefined && typeof input.source === "string" ? input.source : null;
  const folder = id === null ? undefined : input.folder?.replace(/[\\/]+$/, "");
  const models = useProjectModels({
    environmentId: input.environmentId,
    folders: folder === undefined ? [] : [folder],
    mutationId: input.mutationId,
  });
  if (id === null || folder === undefined) return input.file;
  const model = models.get(folder)?.find((entry) => entry.id === id);
  return model === undefined ? undefined : `${folder}/${model.script}`;
}
