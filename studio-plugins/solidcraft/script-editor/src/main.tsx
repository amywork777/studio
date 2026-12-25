// @effect-diagnostics globalTimers:off globalConsole:off - The standalone plugin runs in a browser without an Effect runtime.
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { X } from "lucide-react";
import { createBridge, type HostContext } from "../../editor/src/bridge";
import type { LastPicture } from "../../../../apps/web/src/components/workbench/solidcraft/lastPicture";
import type { PartMesh } from "../../../../apps/web/src/components/workbench/solidcraft/partMesh";
import type { ScriptSnapshot } from "../../../../apps/web/src/components/workbench/solidcraft/scriptPart";
import { start, type SolidCraft } from "./runtime";
import { studioNativeTheme } from "./studioTheme";
import {
  NativeSessions,
  sameSourceFiles,
} from "../../../../apps/web/src/components/workbench/solidcraft/nativeSessions";
import { persistentSnapshots } from "./nativeSnapshotPort";
import {
  reconcileNative,
  type ParameterReconciliation,
} from "../../../../apps/web/src/components/workbench/solidcraft/reconcileNative";
import {
  mergeNative,
  type NativeMerge,
  sameModel,
  scriptBaseline,
} from "../../../../apps/web/src/components/workbench/solidcraft/mergeNative";
import { behindNote, openingWatch, Unopenable } from "./opening";
import { Workspace } from "./workspace";
import { RibbonTypeface } from "./RibbonTypeface";
import {
  hideNativeCube,
  NativeViewCube,
  setNativeViewerControls,
  type MarkupHandle,
} from "./nativeViewCube.jsx";
import { explodeMoves, type PlacedBody } from "./explode.js";
import { hand, stillHand } from "./nativeViewportCamera.js";
import { ChangeBar } from "./ChangeBar";
import { PlayBar } from "./PlayBar.jsx";
import { Player } from "./player";
import { QuickEdit, type QuickEditHandle } from "./QuickEdit";
import type { Chip } from "./overlay";
import { Requirements, type RequirementsHandle } from "./Requirements";
import { pageView } from "./capture";
import { Early } from "./early";
import { EarlyMeasure } from "./EarlyMeasure";
import { Preview } from "./preview";
import { StudioContext, type Picks } from "./studioContext";
import { geometryEdit } from "../../../../apps/web/src/components/workbench/solidcraft/solidText";
import { CompactTools, panelVisibility, toolIcons } from "./CompactTools";
import { WorkspaceBar } from "./WorkspaceBar";
import { contextWorkspace, landingMove, openedBecause, type Landing } from "./landing";
import {
  compactWorkspaceForTab,
  compactWorkspaces,
  type CompactWorkspace,
} from "./compactWorkspaces";

const bridge = createBridge();
const workspace = new Workspace(bridge);
const studio = new StudioContext(bridge);
const root = createRoot(document.getElementById("root")!);
type State = ScriptSnapshot | { unchanged: true; rebuilding?: boolean; revision?: number };
type Revision = { document_id: string; revision: number };
let part: ScriptSnapshot | undefined;
let app: SolidCraft;
/** The part as it was just built, on screen while SolidCraft works its design out. */
const built = new Preview(() => app);
/** What a person does with that part, and all of it while SolidCraft itself is still starting. */
const early = new Early(
  () => app,
  bridge,
  () => render(),
);
pageView.picture = () => early.picture();
/** The build that is on screen, while it stands in for the part. */
let builtVersion: string | undefined;
/** The part on its way, by the names its script gives it. */
let coming: { name?: string; file?: string } | undefined;
/** A part is about to be shown, so its tools have taken their place. */
let arriving = false;
/** Where each part was looked at from when the person left it. */
const views = new Map<string, Record<string, unknown>>();
/** How a part was looked at when Studio last closed, for its first look in this run. */
let lastView: Promise<LastPicture["view"] | null> = Promise.resolve(null);
let tellView: (last: LastPicture | null) => void = () => {};
function askLastView() {
  early.last = undefined;
  lastView = new Promise((resolve) => {
    tellView = (last) => {
      early.last = last?.theme === nativeTheme.base ? last : undefined;
      resolve(last?.view ?? null);
    };
    setTimeout(resolve, 300, null);
  });
  window.parent.postMessage({ studioNativeAsksView: lease, theme: nativeTheme.base }, "*");
}
/** Where to look at a part from: as it was left, if the script is still that one, or all of it. */
async function viewOf(files: Record<string, string> | undefined) {
  const ownScope = scope;
  if (!views.has(ownScope) && files) {
    const last = await lastView;
    if (last && ownScope === scope && sameSourceFiles(last.files, files))
      views.set(ownScope, last.camera);
  }
  return views.get(ownScope) ?? { fit: true };
}
/** The page is out of sight, at a size that is not its own. */
let parked = false;
/** The lease whose page is on screen, at its own size. */
let onScreen: number | undefined;
/** Each open part's last frame, for its tab to show the moment it is picked again. */
const lastFrames = new Map<string, { picture: HTMLCanvasElement; base: string }>();
/** The last frame of the part being switched to, over the canvas until the part itself is drawn. */
let curtain: HTMLCanvasElement | undefined;
/** The tools stay as they are until the part being switched to is ready, and then change once. */
let holding = false;
let sessions: NativeSessions<ScriptSnapshot, ReturnType<Workspace["checkpoint"]>>;
let scope = "";
let baseline: Revision & { text: string };
let busy = false;
let notice = "";
let error = "";
let failedNativeRevision: string | undefined;
/** Studio asked for another part while this one had an unfinished edit. */
let leaving = false;
let parameterReconciliation: ParameterReconciliation | undefined;
let lease: number | undefined;
let canQueue = false;
let picks: Picks | undefined;
/** Until when what was picked ahead stays named, for SolidCraft to name it itself. */
let carried = 0;
/** Picks the person took off the message without unselecting them. */
let dropped = new Set<string>();
/** Tolerances the person picked to talk about. */
let askedAbout: Chip[] = [];
let tolerancesShown = true;
const tolerances: { current: RequirementsHandle | null } = { current: null };
const sizes: { current: QuickEditHandle | null } = { current: null };
const lookAtSizes = () =>
  sizes.current?.look().catch((e) => console.warn("[SolidCraft] The sizes could not be read", e));
/** A motion shows the part away from where it is built, so nothing placed on the part as built fits it. */
let away = false;
const player = new Player(
  () => app,
  (next) => {
    if (next === away) return;
    away = next;
    render();
  },
);
const markup: { current: MarkupHandle | null } = { current: null };
const followCamera = (lens?: Parameters<Early["follow"]>[0]) => {
  early.follow(lens);
  tolerances.current?.follow();
  sizes.current?.follow();
  markup.current?.follow();
};
/** There is a drawing on the view. */
let inked = false;
function markInked(next: boolean) {
  if (next === inked) return;
  inked = next;
  render();
}
/** The part alone, with the tools put away. */
let previewing = false;
/** The feature tree beside the model, as the person last left it. */
let treeShown = true;
let presentation: "narrow" | "full" = "full";
let compactWorkspace: CompactWorkspace = "part";
let narrowRender = false;
let toolsHidden = false;
/** One of SolidCraft's own panels is open where the change box sits. */
let panelOpen = false;
/** One of SolidCraft's own menus is open; some open where the change box sits. */
let menuOpen = false;
let agentWorking = false;
let checkAgentWork = false;
/** Where each document was left, by hand or by an agent, for when the person comes back to its tab. */
const left = new Map<string, Landing>();
let choseThisTurn = false;
let because: string | undefined;
/** Something the agent finished that waits for the person instead of interrupting them. */
let offer: { label: string; workspace?: CompactWorkspace; show: () => Promise<void> } | undefined;
/** The model on screen is older than the script, which is still building or did not build. */
let behind = false;
/** The rebuilt part, until it takes the place of the one on screen. */
let incoming: ScriptSnapshot | undefined;
/** The rebuilt part waits for the person to finish what they are doing. */
let waiting = false;
/** What was last found not to fit together: the rebuilt part and the person's own edit. */
let blocked: { part: ScriptSnapshot; edit: string } | undefined;
/** The part being opened is still being built, so the page looks for it more often. */
let building = false;
let reading: Promise<unknown> = Promise.resolve();
/** The canvas changed size while a sheet covered the model, so the model is framed for the old one. */
let modelNeedsFit = false;
const finishFirst = "Finish or cancel the command first";

/** Leaves SolidCraft's window the model alone. The Render look is a picture, without joint marks. */
function applyToolsVisibility() {
  return app.request("engine.execute", {
    command: "tab.window.clean",
    params: { window: 0, on: toolsHidden || previewing || Boolean(look) },
  });
}

let expandedLayout: Awaited<ReturnType<typeof panelVisibility>> | undefined;
let compactAvailable = false;
let nativeSketchRibbon = false;

function renderPreview(on: boolean) {
  return app.request("engine.execute", { command: "view.render_focus", params: { on } });
}

/** How the model was drawn before Render's opening picture; set while that picture is up. */
let look: { visualStyle: number; showGrid: boolean; perspective: boolean } | undefined;

/** Render opens on the picture Studio's Preview makes. SolidCraft's final render is a tool there. */
async function showLook(on: boolean) {
  if (on === Boolean(look)) return;
  if (on) {
    const { ui } = await app.request<{ ui: NonNullable<typeof look> }>("ui.inspect");
    look = { visualStyle: ui.visualStyle, showGrid: ui.showGrid, perspective: ui.perspective };
    await app.request("ui.set", { visualStyle: 1, showGrid: false, perspective: true });
  } else {
    const before = look;
    look = undefined;
    await app.request("ui.set", { ...before });
  }
  await applyToolsVisibility();
  if (hostContext) theme(hostContext);
  await applyNativeTheme();
}

async function openRenderTools() {
  await showLook(false);
  await app.request("ui.workspace", { workspace: "render" });
  await app.request("ui.set", { tab: compactWorkspaces.rendering.tab });
  render();
}

/** An assembly comes apart the way Studio's own viewer takes it apart. */
async function waysApart(command: string) {
  if (command !== "explode.create") return {};
  // A SolidCraft installed before this has only its own way.
  const placed = await app.request<PlacedBody[]>("ui.studioPlaced").catch(() => []);
  const moves = explodeMoves(placed);
  return moves.length ? { params: { moves } } : {};
}

async function updateNarrowRender() {
  const next =
    compactAvailable && presentation === "narrow" && compactWorkspace === "rendering" && !look;
  if (next === narrowRender) return;
  await renderPreview(next);
  narrowRender = next;
}

/** A press or a key opens and closes SolidCraft's menus, a frame or two after it. */
for (const type of ["pointerup", "keyup"])
  window.addEventListener(
    type,
    () =>
      setTimeout(async () => {
        if (!app) return;
        void lookAtSizes();
        const menu = await app.request<unknown[]>("ui.handles", { prefix: "menu:" });
        if (menu.length > 0 === menuOpen) return;
        menuOpen = !menuOpen;
        render();
      }, 60),
    true,
  );

async function inspectNativeTools() {
  const current = compactWorkspace;
  const { ui, forms_prototype, tool, dialog, windows } = await app.request<{
    ui: { tab: string; showTimeline: boolean };
    forms_prototype?: { active: boolean };
    tool?: string;
    dialog?: unknown;
    windows?: string[];
  }>("ui.inspect");
  // Everything drawn over the bottom of the model rises over SolidCraft's History.
  document.documentElement.style.setProperty("--history", ui.showTimeline ? "41px" : "0px");
  const editing = Boolean(tool || dialog || windows?.length || forms_prototype?.active);
  const covered = Boolean(dialog || windows?.length);
  if (covered !== panelOpen) {
    panelOpen = covered;
    render();
  }
  if (current !== compactWorkspace) return editing;
  const sketchRibbon = ui.tab === "SKETCH" || ui.tab === "DRAWING SKETCH";
  if (compactAvailable && presentation === "narrow" && sketchRibbon !== nativeSketchRibbon) {
    await app.request("ui.studioRibbon", { hidden: !sketchRibbon });
    nativeSketchRibbon = sketchRibbon;
    await applyNativeTheme();
    render();
  }
  const next =
    look && current === "rendering"
      ? current
      : compactWorkspaceForTab(ui.tab, current, forms_prototype?.active);
  if (next !== compactWorkspace) {
    // Picked in SolidCraft's own ribbon.
    compactWorkspace = next;
    pickedWorkspace(next);
    if (expandedLayout) await applyPanels();
    await updateNarrowRender();
    render();
  }
  return editing;
}

function pickedWorkspace(next: CompactWorkspace) {
  left.set(scope, { workspace: next });
  choseThisTurn = true;
  because = undefined;
}

async function openWorkspace({ workspace: next, drawing }: Landing) {
  // SolidCraft's own three; a ribbon tab alone would leave the last sheet on screen.
  const picture = next === "rendering" && compactAvailable && presentation === "narrow";
  const native =
    next === "drawing" ? "drawing" : next === "rendering" && !picture ? "render" : "design";
  await app.request("ui.workspace", { workspace: native });
  if (next === "drawing") {
    const { views } = await app.request<{ views: { kind: string }[] }>("engine.execute", {
      command: "tab.view.list",
      params: {},
    });
    const sheet =
      drawing ?? (views.some(({ kind }) => kind === "sheet") ? undefined : workspace.drawings()[0]);
    if (sheet)
      await app.request("engine.execute", { command: "drawing.open", params: { drawing: sheet } });
  }
  await app.request("ui.set", { tab: compactWorkspaces[picture ? "part" : next].tab });
  compactWorkspace = next;
  await showLook(picture);
  if (expandedLayout) await applyPanels();
  if ((modelNeedsFit || picture) && next !== "drawing") {
    modelNeedsFit = false;
    await app.request("ui.camera", { fit: true });
  }
  await updateNarrowRender();
}

/** The Studio viewer's Preview: the part as a picture, nothing of the app over it. */
function showPreview(on: boolean) {
  void enqueue(async () => {
    if (on === previewing) return;
    const rendering = compactWorkspace === "rendering";
    try {
      if (on && rendering && !look) await openWorkspace({ workspace: "rendering" });
      previewing = on;
      if (!rendering || presentation === "full") await showLook(on);
      await applyToolsVisibility();
    } catch (problem) {
      notice = String(problem);
    }
    render();
  });
}

function choose(next: CompactWorkspace) {
  if (previewing) showPreview(false);
  if (offer?.workspace === next) return showOffer();
  void enqueue(async () => {
    if (next === compactWorkspace) return;
    try {
      await openWorkspace({ workspace: next });
      pickedWorkspace(next);
    } catch (problem) {
      notice = String(problem);
    }
    render();
  });
}

const readyLabel = (landing: Landing) =>
  landing.drawing ? "Drawing ready" : `${compactWorkspaces[landing.workspace].label} ready`;

/** Shows what the agent's turn left, or offers it when the person is busy. */
async function land(landing: Landing, editing: boolean) {
  const move = landingMove({
    editing,
    chose: choseThisTurn,
    current: compactWorkspace,
    landing,
  });
  if (move === "stay") return;
  if (move === "offer")
    offer = {
      label: readyLabel(landing),
      workspace: landing.workspace,
      show: () => showLanding(landing),
    };
  else await showLanding(landing);
  render();
}

async function showLanding(landing: Landing) {
  const { drawing } = landing;
  if (drawing && (await unsyncedEdit()))
    throw new Error("Undo the edit that isn’t in the script yet, then open the drawing.");
  if (drawing && part) await load({ ...part, design: baseline.text }, true);
  await openWorkspace(landing);
  // The new copy was placed for a view without the tree.
  if (drawing) modelNeedsFit = true;
  left.set(scope, landing);
  because = undefined;
}

function showOffer() {
  void enqueue(async () => {
    const current = offer;
    if (!current) return;
    if ((await inspectNativeTools()) || (await editInProgress())) {
      notice = finishFirst;
    } else {
      try {
        await current.show();
        offer = undefined;
        notice = "";
      } catch (problem) {
        notice = problem instanceof Error ? problem.message : String(problem);
      }
    }
    render();
  });
}

async function unsyncedEdit() {
  const revision = await app.request<Revision>("document.revision");
  return revision.document_id === baseline.document_id && revision.revision !== baseline.revision;
}

/** Sets a size on the model, then in the script. */
function changeSize(name: string, expression: string) {
  return new Promise<void>((resolve, reject) => {
    void enqueue(async () => {
      try {
        await app.request("engine.execute", {
          command: "parameters.change",
          params: { name, expression },
        });
        await lookAtSizes();
        resolve();
      } catch (problem) {
        return reject(problem);
      }
      if (part) await checkNative(part);
    });
  });
}

async function togglePanel() {
  const { showBrowser } = await panelVisibility(app);
  await app.request("ui.set", { showBrowser: !showBrowser });
  treeShown = !showBrowser;
  if (!early.alone) early.dropTree();
  render();
}

window.addEventListener("keydown", (event) => {
  if (previewing && event.key === "Escape") showPreview(false);
});

const hasTree = () => compactWorkspace !== "rendering";
early.tree = () => treeShown && hasTree();

async function applyPanels() {
  if (!compactAvailable || presentation !== "narrow") return;
  await app.request("ui.set", { showBrowser: treeShown && hasTree(), showTimeline: false });
}

const chips = (): Chip[] => [
  ...(early.picks.length
    ? early.chips(part?.file ?? coming?.file ?? "")
    : (picks?.references ?? [])
  ).filter(({ reference }) => !dropped.has(reference)),
  ...askedAbout,
];

async function clearChips() {
  askedAbout = [];
  dropped = new Set();
  picks = undefined;
  carried = 0;
  early.unpick();
  render();
  if (!app) return;
  await app.request("engine.execute", { command: "select.set", params: { items: [] } });
}

function dropChip(chip: Chip) {
  if (askedAbout.includes(chip)) askedAbout = askedAbout.filter((each) => each !== chip);
  else dropped.add(chip.reference);
  render();
}

function canvasGap({ native }: ScriptSnapshot) {
  if (native?.jointsMissing) return "Some of the script’s joints aren’t shown here";
  if (native?.motionsMissing)
    return native.motionsMissing.length > 1
      ? "Some of the script’s motions can’t play here"
      : `The script’s motion ${native.motionsMissing[0]!.replaceAll("_", " ")} can’t play here`;
  if (native?.requirementsMissing) return "The script’s tolerances couldn’t be shown here";
  if (native?.solid)
    return native.assembly
      ? "Shown as finished parts. Their steps are in the script"
      : "Shown as a finished solid. Its steps are in the script";
}

async function applyPresentation() {
  const narrow = presentation === "narrow";
  if (narrow && compactAvailable && !expandedLayout) {
    expandedLayout = await panelVisibility(app);
  }
  if (compactAvailable) {
    await app.request("ui.studioRibbon", { hidden: narrow });
    nativeSketchRibbon = false;
    await applyNativeTheme();
    if (expandedLayout) {
      if (narrow) await applyPanels();
      else {
        await app.request("ui.set", expandedLayout);
        expandedLayout = undefined;
      }
    }
    if (compactWorkspace === "rendering" && Boolean(look) !== narrow)
      await openWorkspace({ workspace: "rendering" });
    if (narrow) await inspectNativeTools();
  }
  await updateNarrowRender();
}

// The edit service accepts one operation at a time. Keep the revision displayed when
// Enter was pressed, even when a poll is already reloading a newer version.
let pending = Promise.resolve();
function enqueue(operation: () => Promise<void>) {
  const epoch = lease;
  pending = pending
    .then(() => (epoch === lease ? operation() : undefined))
    .catch((e) => {
      if (epoch !== lease) return;
      if (part) {
        error = String(e);
        window.parent.postMessage({ studioNativeReady: lease }, "*");
      } else if (opening.failed(e, Date.now())) {
        error = String(e);
        window.parent.postMessage({ studioNativeFailed: "document", reason: error, lease }, "*");
      } else console.warn("[SolidCraft] The part is not open yet", e);
      render();
    });
  return pending;
}
const opening = openingWatch();

function Editor() {
  const message = error || notice;
  const owner = lease;
  const requirements = part?.native?.requirements ?? [];
  const overModel = !busy && !built.shown && part && compactWorkspace !== "drawing";
  const narrow = compactAvailable && presentation === "narrow";
  const covered = panelOpen || menuOpen || previewing;
  const showCompact =
    (part || arriving) && narrow && !nativeSketchRibbon && !toolsHidden && !previewing;
  return (
    <>
      <WorkspaceBar
        current={compactWorkspace}
        because={part ? because : undefined}
        aside={part && !busy ? canvasGap(part) : undefined}
        tolerances={
          overModel && compactWorkspace !== "rendering" && requirements.length
            ? {
                shown: tolerancesShown,
                toggle: () => {
                  tolerancesShown = !tolerancesShown;
                  render();
                },
              }
            : undefined
        }
        disabled={busy || !part || built.shown}
        choose={choose}
      />
      {showCompact && (
        <CompactTools
          app={app ?? early.desk}
          held={busy && !early.shown}
          dark={nativeTheme.base === "dark"}
          workspace={compactWorkspace}
          paletteVersion={appliedTheme}
          start={async (command) => {
            if (early.shown || built.shown) {
              notice = "Getting its tools ready";
              render();
              await early.overWith();
              await built.over();
              notice = "";
              render();
              if (!part || lease !== owner) return;
            }
            document.getElementById("solidcraft_canvas")?.focus({ preventScroll: true });
            if (look && command !== "ui.palette") await openRenderTools();
            else if (narrowRender && command !== "render.start") await renderPreview(false);
            return command === "ui.palette"
              ? app.request("ui.palette")
              : app.request("ui.start", { command, ...(await waysApart(command)) });
          }}
          showHistory={async () => {
            const { showTimeline } = await panelVisibility(app);
            await app.request("ui.set", { showTimeline: !showTimeline });
          }}
          onError={(problem) => {
            notice = String(problem);
            render();
          }}
        />
      )}
      <main>
        <section
          inert={(busy || !part) && !built.shown && !early.shown}
          aria-busy={busy}
          style={{ visibility: error && !part ? "hidden" : "visible" }}
        >
          <canvas id="solidcraft_canvas" tabIndex={0} />
        </section>
        {!busy &&
          part &&
          (!narrow || nativeSketchRibbon) &&
          !document.documentElement.hasAttribute("data-studio-font-rasterizer") && (
            <RibbonTypeface key={lease} app={app} palette={nativeTheme.colors} font={ribbonFont} />
          )}
        {(part || built.shown || early.shown) && (
          <NativeViewCube
            key={lease}
            app={early.desk}
            path={part?.path ?? ""}
            held={busy && !built.shown && !early.shown}
            starting={early.alone}
            scheme={nativeTheme.base}
            drop={narrow && !nativeSketchRibbon ? 32 : 0}
            ribbon={(!narrow || nativeSketchRibbon) && !toolsHidden}
            onCamera={followCamera}
            markup={markup}
            onInked={markInked}
            panel={hasTree() && !toolsHidden ? () => void togglePanel() : undefined}
            preview={() => showPreview(true)}
            previewing={previewing}
          />
        )}
        {part && previewing && (
          <div className="preview-bar">
            <span>{part.name.replaceAll("_", " ")}</span>
            <button
              type="button"
              aria-label="Exit preview"
              autoFocus
              onClick={() => showPreview(false)}
            >
              <X />
            </button>
          </div>
        )}
        {overModel &&
          !previewing &&
          !away &&
          tolerancesShown &&
          requirements.length > 0 &&
          compactWorkspace !== "rendering" && (
            <Requirements
              key={`${lease}:${part!.revision}`}
              ref={tolerances}
              app={app}
              path={part!.file}
              requirements={requirements}
              pick={(chip) => {
                if (!askedAbout.some(({ reference }) => reference === chip.reference))
                  askedAbout = [...askedAbout, chip];
                render();
              }}
            />
          )}
        {overModel && !covered && !away && compactWorkspace !== "rendering" && (
          <QuickEdit
            key={`sizes:${lease}`}
            ref={sizes}
            app={app}
            native={part!.native}
            change={changeSize}
            beside={treeShown && hasTree()}
          />
        )}
        {overModel && <PlayBar player={player} raised={failedNativeRevision !== undefined} />}
        {early.measuring && (
          <EarlyMeasure
            sizes={early.measured()!}
            close={() => void early.desk.request("ui.key", { key: "Escape" })}
          />
        )}
        {(part || ((built.shown || early.shown) && coming?.file)) &&
          (compactWorkspace !== "rendering" || look) && (
            <ChangeBar
              beside={narrow && treeShown && hasTree()}
              covered={covered}
              key={`change:${lease}`}
              path={part?.file ?? coming!.file!}
              chips={chips()}
              bridge={bridge}
              canQueue={canQueue}
              unsaved={failedNativeRevision !== undefined}
              held={leaving && part ? part.name.replaceAll("_", " ") : undefined}
              owns={() => lease === owner}
              drop={dropChip}
              clear={() => void clearChips()}
              inked={inked}
              ink={() => markup.current?.canvas() ?? undefined}
              dropInk={() => markup.current?.clear()}
              undo={() =>
                void enqueue(async () => {
                  await app.request("engine.execute", { command: "edit.undo", params: {} });
                })
              }
            />
          )}
        {behind && !busy && !error && !offer && (
          <div className="ready-chip updating" role="status">
            {waiting
              ? "Updated part ready. Finish this edit to see it"
              : built.shown
                ? "Getting its tools ready"
                : "Updating"}
          </div>
        )}
        {offer && !busy && (
          <div
            className="ready-chip"
            data-raised={failedNativeRevision !== undefined || undefined}
            role="status"
          >
            <span>{offer.label}</span>
            <button type="button" onClick={showOffer}>
              Show
            </button>
            {offer.workspace && (
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => {
                  offer = undefined;
                  render();
                }}
              >
                <X />
              </button>
            )}
          </div>
        )}
        {message && (
          <div className="notice" role={error ? "alert" : "status"}>
            <span>{message}</span>
            {error ? (
              <button
                onClick={() =>
                  void enqueue(async () => {
                    await reading.catch(() => {});
                    const next = await bridge.call<State>("editor_state", { force: true });
                    if (!next.unchanged) await replace(next, true);
                    settle();
                  })
                }
              >
                Reload from script
              </button>
            ) : (
              !busy && (
                <button
                  aria-label="Dismiss"
                  onClick={() => {
                    error = notice = "";
                    render();
                  }}
                >
                  <X />
                </button>
              )
            )}
          </div>
        )}
      </main>
    </>
  );
}

function render() {
  if (holding) return;
  root.render(<Editor />);
}
/** Gives the tools their place, and SolidCraft the size that leaves it, before anything is framed. */
async function arrive() {
  if (part || arriving) return;
  arriving = true;
  flushSync(render);
  await frame();
  await frame();
}

/** Lets Studio show the page, with everything around the model already in its place. */
function ready(epoch: number | undefined) {
  holding = false;
  flushSync(render);
  void raiseCurtain();
  window.parent.postMessage({ studioNativeReady: epoch }, "*");
}
let nativeTheme: ReturnType<typeof studioNativeTheme>;
let hostContext: HostContext | undefined;
let appliedTheme = "";
let ribbonFont = "system-ui, sans-serif";

function theme(context: HostContext) {
  hostContext = context;
  nativeTheme = studioNativeTheme(context, look !== undefined);
  ribbonFont = context.styles?.variables?.["--font-sans"]?.trim() || "system-ui, sans-serif";
  document.documentElement.dataset.theme = context.theme ?? "dark";
  const { colors, base } = nativeTheme;
  document.documentElement.dataset.studioShadowInk =
    base === "light" ? colors.text_dim : colors.app_bar;
  // Keep the atlas on one face until the runtime is reopened.
  document.documentElement.dataset.studioCanvasFont ??= ribbonFont;
  for (const [key, value] of Object.entries(context.styles?.variables ?? {}))
    document.documentElement.style.setProperty(key, value);
  for (const [key, value] of Object.entries({
    "--bg": colors.control_fill,
    "--panel": colors.app_bar,
    "--raised": colors.hover,
    "--text": colors.text,
    "--muted": colors.text_dim,
    "--border": colors.border,
    "--view-top": colors.viewport_top,
    "--view-bottom": colors.viewport_bottom,
  }))
    document.documentElement.style.setProperty(key, value);
}

async function applyNativeTheme() {
  const key = JSON.stringify(nativeTheme);
  if (key === appliedTheme) return;
  try {
    await app.request("ui.prefs", { theme_import: nativeTheme });
  } catch (error) {
    console.warn("[SolidCraft] Studio appearance could not be applied", error);
  }
  appliedTheme = key;
  if (presentation === "narrow") render();
}

async function load(next: ScriptSnapshot, force = false) {
  app.beginNativeLoad?.();
  const epoch = lease;
  const ownScope = scope;
  if (!next.design) throw new Error("No SolidCraft design was returned.");
  const camera = early.alone
    ? early.stands()
    : part?.path === next.path || built.shown
      ? await app.request<Record<string, unknown>>("ui.camera")
      : await viewOf(next.sourceFiles);
  // A fresh sidecar CAS token is required even when the geometry source stayed unchanged.
  const design = await workspace.restore(next.design);
  const asked = part ? undefined : workspace.asked();
  const timing = (window.__solidcraftLoad ??= {});
  timing.importStart = performance.now();
  const loaded = await sessions
    .load(
      ownScope,
      { ...next, design },
      workspace.checkpoint(),
      workspace.identity(),
      () => epoch === lease && ownScope === scope,
      force,
    )
    .catch((e) => {
      throw new Unopenable(e instanceof Error ? e.message : String(e));
    });
  if (epoch !== lease || ownScope !== scope) return;
  workspace.resume(loaded.workspace);
  baseline = loaded.baseline;
  parameterReconciliation = undefined;
  modelNeedsFit = false;
  if (!loaded.hit) await app.request("ui.camera", camera);
  const context = contextWorkspace(next.native);
  if (!part) {
    const back = asked ?? left.get(ownScope);
    if (back) left.set(ownScope, back);
    const target = back ?? { workspace: context };
    // SolidCraft keeps the last document's ribbon, so a new one always names its own.
    await openWorkspace(target);
    because = back ? undefined : openedBecause(context);
  } else if (context !== contextWorkspace(part.native) && !choseThisTurn) {
    await openWorkspace({ workspace: context });
    because = openedBecause(context);
  }
  await applyPresentation();
  await arrive();
  // The tree and ribbon have just taken their room, so the first fit was for another view.
  if (!loaded.hit && camera.fit && compactWorkspace !== "drawing")
    await app.request("ui.camera", { fit: true });
  if (toolsHidden || previewing) await applyToolsVisibility();
  if (epoch !== lease || ownScope !== scope) return;
  await hideNativeCube(app).catch(() => {});
  if (epoch !== lease || ownScope !== scope) return;
  part = next;
  player.load(next.native?.motions ?? []);
  opening.reset();
  failedNativeRevision = undefined;
  timing.importEnd = performance.now();
  timing.nativeSessionHit = loaded.hit ? 1 : 0;
  timing.nativeSnapshotHits = sessions.persistentHits;
  timing.nativeSessionActivations = (timing.nativeSessionActivations ?? 0) + (loaded.hit ? 1 : 0);
  timing.nativeSessionImports = (timing.nativeSessionImports ?? 0) + (loaded.hit ? 0 : 1);
  if (!built.shown) busy = false;
  error = notice = "";
  ready(epoch);
  if (!loaded.hit) sessions.flushSnapshot(() => epoch === lease && ownScope === scope);
}

const mayShowBuilt = () => compactWorkspace !== "drawing" && compactWorkspace !== "rendering";

/** Shows the part as it was just built, for as long as SolidCraft's own document of it takes. */
async function showBuilt(
  answer: Promise<State>,
  known?: ScriptSnapshot,
  first?: Promise<PartMesh | undefined>,
) {
  const epoch = lease;
  const asked = first && (await first);
  const mesh =
    asked ??
    (await built.wait(
      () =>
        bridge.call<PartMesh | { none: true }>("editor_mesh", {
          sourceFiles: known?.sourceFiles,
          after: known ? undefined : builtVersion,
        }),
      // A part this page or its cache still holds is up as soon as the mesh would be.
      answer.then((next) =>
        next.unchanged
          ? Boolean(known || built.shown || !next.rebuilding)
          : Boolean(known) || next === sessions.candidate(scope),
      ),
      // Most looks at the script find nothing new, and answer sooner than this.
      known && !behind ? 250 : 0,
    ));
  if (!mesh || epoch !== lease) return;
  await enqueue(async () => {
    if (known) {
      if (part !== known || hand.pressed || away || look || !mayShowBuilt()) return;
      if ((await inspectNativeTools()) || (await editInProgress()) || (await unsyncedEdit()))
        return;
      if (await built.show(mesh)) {
        hand.picks = false;
        early.show(mesh, nativeTheme.colors);
      }
    } else {
      if (part) return;
      builtVersion = mesh.version;
      if (built.shown) {
        await built.show(mesh);
        early.show(mesh, nativeTheme.colors);
        notice = "";
        render();
        return;
      }
      compactWorkspace =
        left.get(scope)?.workspace ?? (mesh.bodies.length > 1 ? "assembly" : "part");
      if (!mayShowBuilt()) return;
      coming = mesh;
      await sessions.makeRoom(mesh.name);
      if (!(await built.show(mesh))) return;
      hand.picks = false;
      if (!early.alone) early.show(mesh, nativeTheme.colors);
      await openWorkspace({ workspace: compactWorkspace });
      await applyPresentation();
      await hideNativeCube(app).catch(() => {});
      await arrive();
      if (early.alone) await early.handOver();
      else {
        const view = await viewOf(mesh.sourceFiles);
        await app.request("ui.camera", view.fit ? await early.whole() : view);
      }
      notice = mesh.saved ? "This is the saved STEP file. The script is still building" : "";
      (window.__solidcraftLoad ??= {}).builtShown = performance.now();
      ready(epoch);
    }
    render();
  });
}

/** The part asked for while SolidCraft was still starting. */
let ahead:
  | { lease: number | undefined; answer: Promise<State>; mesh: Promise<PartMesh | undefined> }
  | undefined;
function lookAhead(answer: Promise<State>) {
  const mesh = built.wait(
    () => bridge.call<PartMesh | { none: true }>("editor_mesh", {}),
    answer.then((next) => next.unchanged === true && !next.rebuilding),
  );
  const own = (ahead = { lease, answer, mesh });
  void mesh.then(standIn);
  // The app may still be handing the part over, and says so by having nothing new.
  void answer.then(async (next) => {
    if (!next.unchanged || (await mesh)) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
    if (app || ahead !== own || lease === undefined) return;
    lookAhead(bridge.call<State>("editor_state", {}).catch(() => ({ unchanged: true as const })));
  });
}

/** Shows the part before SolidCraft has started, drawn by the page itself. */
async function standIn(mesh: PartMesh | undefined) {
  const epoch = lease;
  if (!mesh || epoch === undefined || app) return;
  const view = await viewOf(mesh.sourceFiles);
  if (app || part || epoch !== lease) return;
  compactWorkspace = mesh.bodies.length > 1 ? "assembly" : "part";
  coming = mesh;
  compactAvailable = arriving = true;
  notice = "";
  flushSync(render);
  early.show(mesh, nativeTheme.colors, true);
  if (!early.shown) return;
  early.start(view);
  (window.__solidcraftLoad ??= {}).standInShown = performance.now();
  ready(epoch);
}

/** Selects in SolidCraft what was picked on the part before it had it. */
async function selectAhead(picked: Early["picks"]) {
  const { bodies } = await app.request<{
    bodies: { name: string; bbox?: { min: number[]; max: number[] } }[];
  }>("document.inspect", { measure: true, sketches: false });
  const around = (point: number[]) => (body: (typeof bodies)[number]) =>
    body.bbox !== undefined &&
    point.every((v, axis) => v > body.bbox!.min[axis]! - 0.01 && v < body.bbox!.max[axis]! + 0.01);
  const items = picked.flatMap(({ kind, point, body }) => {
    const own = bodies[body];
    const inside = around(point);
    const of = own && inside(own) ? own : bodies.find(inside);
    return of ? { type: kind, body: of.name, point } : [];
  });
  await app.request("engine.execute", { command: "select.set", params: { items } });
}

async function clearBuilt() {
  builtVersion = undefined;
  const { picks: picked, measuring } = early;
  await built.clear();
  if (!part) {
    hand.picks = true;
    early.clear();
    return;
  }
  // What was picked or measured ahead goes on in SolidCraft.
  if (picked.length)
    await selectAhead(picked).catch((e) =>
      console.warn("[SolidCraft] What was picked ahead could not be selected", e),
    );
  if (measuring) await app.request("ui.start", { command: "inspect.measure" }).catch(() => {});
  if (picked.length) {
    await app.request("document.revision");
    await frame();
    await frame();
    if (!measuring) {
      picks = { key: "", references: early.chips(part.file) };
      carried = performance.now() + 4000;
    }
  }
  hand.picks = true;
  early.clear();
}

/** Works a part's design out beside the page, which stays in use. */
async function workOut(next: ScriptSnapshot, owns: () => boolean) {
  const ownScope = scope;
  const before = workspace.checkpoint();
  const design = await workspace.restore(next.design!);
  const identity = workspace.identity();
  workspace.resume(before);
  if (owns()) await sessions.prepare(ownScope, { ...next, design }, identity);
}

/** Shows a part this page still holds just as it was left; `followScript` then checks its source. */
async function comeBack() {
  const epoch = lease;
  const held = sessions && (await sessions.resume(scope));
  if (!held || epoch !== lease) return false;
  workspace.resume(held.workspace);
  baseline = held.baseline;
  const timing = (window.__solidcraftLoad ??= {});
  timing.nativeSessionHit = 1;
  timing.nativeSessionActivations = (timing.nativeSessionActivations ?? 0) + 1;
  modelNeedsFit = false;
  await openWorkspace(left.get(scope) ?? { workspace: contextWorkspace(held.snapshot.native) });
  await applyPresentation();
  await hideNativeCube(app).catch(() => {});
  const view = views.get(scope);
  if (view && compactWorkspace !== "drawing") await app.request("ui.camera", view);
  if (epoch !== lease) return false;
  part = held.snapshot;
  player.load(part.native?.motions ?? []);
  busy = false;
  ready(epoch);
  // Sheets an agent made meanwhile are in the project, not in the copy held here.
  void enqueue(async () => {
    const seen = workspace.identity();
    const current = part;
    if (!current?.design) return;
    await workspace.restore(current.design);
    if (workspace.identity() !== seen && !(await unsyncedEdit())) await replace(current, true);
  });
  return true;
}

async function readPart() {
  const cached = !part ? sessions.candidate(scope) : undefined;
  const expected = part ?? cached;
  const next = await bridge.call<State>("editor_state", {
    revision: expected?.revision,
    sourceFiles: expected?.sourceFiles,
  });
  // The host rechecked actual source hashes before returning unchanged, not just a local revision counter.
  if (next.unchanged && !next.rebuilding && cached) return cached;
  return next;
}

async function editInProgress() {
  const [document, ui] = await Promise.all([
    app.request<{ active_sketch: number | null }>("document.inspect", {
      measure: false,
      sketches: false,
    }),
    app.request<{ windows: string[]; dialog?: { editing?: number | null } | null }>("ui.inspect"),
  ]);
  if (document.active_sketch != null) return "Finish editing the native sketch.";
  // SolidCraft takes the model back to the feature while its dialog is open.
  if (typeof ui.dialog?.editing === "number") return "Finish editing the feature.";
  if (ui.windows.includes("parameters.change")) return "Close the SolidCraft Parameters dialog.";
}

function setUnsaved(revision: string | undefined) {
  if (failedNativeRevision === revision) return;
  failedNativeRevision = revision;
  render();
}

/** Lets Studio open the part it was asked for once nothing here is left unfinished. */
function release() {
  if (!leaving) return;
  leaving = false;
  render();
  window.parent.postMessage({ studioNativeReleased: true }, "*");
}

async function checkNative(current: ScriptSnapshot) {
  const epoch = lease;
  const ownScope = scope;
  const owns = () => epoch === lease && ownScope === scope;
  if (parameterReconciliation) {
    const editing = await editInProgress();
    if (!owns() || editing) return;
    const acknowledged = await reconcileNative(
      app.request.bind(app),
      baseline,
      parameterReconciliation,
    );
    if (!owns()) return;
    if (acknowledged) {
      baseline = acknowledged;
      parameterReconciliation = undefined;
    }
  }
  const revision = await app.request<Revision>("document.revision");
  if (!owns()) return;
  if (revision.document_id !== baseline.document_id) {
    // Native document navigation cannot change which Studio source this lease may write.
    await app.request("engine.execute", {
      command: "document.activate",
      params: { document_id: baseline.document_id },
    });
    return;
  }
  if (revision.revision === baseline.revision && revision.document_id === baseline.document_id) {
    setUnsaved(undefined);
    return;
  }
  const key = `${revision.document_id}:${revision.revision}`;
  // Until the script's own change is on screen, the person's waits to be joined with it.
  if (behind || key === failedNativeRevision) return;
  const editing = await editInProgress();
  if (!owns()) return;
  if (editing) return;
  const exported = await app.request<typeof baseline>("document.export");
  if (!owns()) return;
  try {
    try {
      await workspace.save(exported.text);
    } catch (e) {
      console.warn("[SolidCraft] Workspace save failed", e);
    }
    if (!owns()) return;
    const result = await bridge.call<{
      unchanged?: boolean;
      /** The script is rebuilding the part; the next poll loads it. */
      rebuilding?: boolean;
      revision?: number;
      sourceFiles?: Record<string, string>;
      nativeReconcile?: ParameterReconciliation;
    }>("editor_native_change", {
      revision: current.revision,
      before: geometryEdit(baseline.text, current.design),
      after: geometryEdit(exported.text, current.design),
    });
    if (!owns()) return;
    // Acknowledge exactly the export sent, even if the user has edited again meanwhile.
    baseline = exported;
    if (result.rebuilding) {
      // The script has this edit, so the rebuilt part may take this copy's place.
      await app.request("document.saved", { revision: exported.revision });
      setUnsaved(undefined);
      return;
    }
    parameterReconciliation = result.nativeReconcile;
    if (result.revision !== undefined)
      part = {
        ...current,
        revision: result.revision,
        sourceFiles: result.sourceFiles ?? current.sourceFiles,
      };
    if (parameterReconciliation) {
      const acknowledged = await reconcileNative(
        app.request.bind(app),
        baseline,
        parameterReconciliation,
      );
      if (!owns()) return;
      if (acknowledged) {
        baseline = acknowledged;
        parameterReconciliation = undefined;
      }
    }
    setUnsaved(undefined);
    if (!result.unchanged) {
      try {
        await workspace.save(baseline.text, true);
      } catch (e) {
        console.warn("[SolidCraft] Workspace source refresh failed", e);
      }
    }
  } catch (e) {
    if (!owns()) return;
    // Keep SolidCraft's native result and undo history, and say the script doesn't have it.
    setUnsaved(key);
    console.warn("[SolidCraft] Background script sync failed; native preview retained", e);
  }
}

function present(next: unknown) {
  if ((next !== "narrow" && next !== "full") || next === presentation) return;
  presentation = next;
  early.full = next === "full";
  if (early.alone) early.resized();
  else early.dropTree();
  if (!app) return;
  void enqueue(async () => {
    if (part || built.shown) await applyPresentation();
    if (!part && built.shown)
      await app.request("ui.camera", views.get(scope) ?? (await early.whole()));
    render();
  });
}

// The host waits here before sending a turn so the agent reads acknowledged source.
window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window.parent) return;
  if (typeof event.data?.studioNativeLastView === "number") {
    if (!app) {
      Object.assign(toolIcons[nativeTheme.base], event.data.icons);
      render();
    }
    if (event.data.studioNativeLastView === lease) tellView(event.data.last);
    return;
  }
  if (
    typeof event.data?.studioNativeVisible === "number" &&
    event.data.studioNativeVisible === lease
  ) {
    app?.finishStartupFrames?.();
    parked = false;
    onScreen = lease;
    const room = event.data.studioNativeBar;
    if (room && Object.values(room).every(Number.isFinite))
      for (const side of ["start", "end", "height"])
        document.documentElement.style.setProperty(`--bar-${side}`, `${room[side]}px`);
    present(event.data.studioNativePresentation);
    const shown = lease;
    void uncover().then(() => window.parent.postMessage({ studioNativeSettled: shown }, "*"));
    const wanted: unknown = event.data.studioNativeWorkspace;
    if (typeof wanted === "string" && Object.hasOwn(compactWorkspaces, wanted))
      choose(wanted as CompactWorkspace);
    return;
  }
  if (event.data?.method !== "studio/flush-native") return;
  const id = event.data.id;
  const epoch = lease;
  const ownScope = scope;
  const requireOwnership = () => {
    if (epoch !== lease || ownScope !== scope)
      throw new Error("The native document changed while preparing this turn.");
  };
  const next: unknown = event.data.params?.leaving === true ? event.data.params.next : undefined;
  const shows = typeof next === "string" && next !== ownScope && drawCurtain(next);
  void enqueue(async () => {
    try {
      requireOwnership();
      leaving = false;
      await reading.catch(() => {});
      requireOwnership();
      if (part && busy) throw new Error("Wait for the script update to finish before sending.");
      if (part && behind) {
        if (await unsyncedEdit())
          throw new Error("Your last edit joins the script when this update finishes. Then send.");
        requireOwnership();
      } else if (part) {
        const editing = await editInProgress();
        requireOwnership();
        if (editing) throw new Error(editing);
        for (let attempt = 0; attempt < 8; attempt++) {
          await checkNative(part);
          requireOwnership();
          if (failedNativeRevision)
            throw new Error("Your last edit isn’t in the script yet. Undo it, then send.");
          const current = await app.request<Revision>("document.revision");
          requireOwnership();
          if (
            current.revision === baseline.revision &&
            current.document_id === baseline.document_id
          )
            break;
          if (attempt === 7) throw new Error("Finish editing the native feature before sending.");
        }
      }
      if (event.data?.params?.exports === true) await bridge.call("editor_exports");
      requireOwnership();
      if (part)
        await sessions.acknowledge(part, baseline, workspace.checkpoint(), workspace.identity());
      requireOwnership();
      if (event.data?.params?.leaving === true && part) {
        // It comes back as built, so that is how its tab shows it.
        player.rest();
        if (compactWorkspace !== "drawing")
          views.set(scope, await app.request<Record<string, unknown>>("ui.camera"));
        for (const held of lastFrames.keys())
          if (!sessions.candidate(held)) lastFrames.delete(held);
        if (onScreen === lease && !previewing && !look && !away)
          lastFrames.set(scope, { picture: await copyCanvas(), base: nativeTheme.base });
        else lastFrames.delete(scope);
        parked = true;
      }
      window.parent.postMessage({ jsonrpc: "2.0", id, result: { shows } }, "*");
    } catch (e) {
      if (shows) dropCurtain();
      if (event.data?.params?.leaving === true && epoch === lease) {
        leaving = true;
        render();
      }
      window.parent.postMessage({ jsonrpc: "2.0", id, error: { message: String(e) } }, "*");
    }
  });
});

const frame = () => new Promise(requestAnimationFrame);
/** The first part is laid out for its place on screen behind a cover, not in front of the person. */
async function uncover() {
  if (!("covered" in document.documentElement.dataset)) return;
  if (early.alone) {
    await frame();
    await frame();
    delete document.documentElement.dataset.covered;
    return;
  }
  await Promise.race([
    (built.shown ? Promise.resolve() : enqueue(async () => {})).then(() =>
      app.request("ui.inspect"),
    ),
    new Promise((resolve) => setTimeout(resolve, 1000)),
  ]).catch(() => {});
  await frame();
  await frame();
  delete document.documentElement.dataset.covered;
  // The view is fitted again a moment after it takes its place on screen.
  await new Promise((resolve) => setTimeout(resolve, 250));
}

/** The canvas keeps nothing between frames, so it is copied in one SolidCraft has just drawn. */
async function copyCanvas() {
  let picture!: HTMLCanvasElement;
  for (let tries = 0; tries < 8; tries++) {
    // Any request has SolidCraft draw its next frame.
    void app.request("document.revision").catch(() => {});
    await frame();
    picture = drawnCanvas();
    const { width, height } = picture;
    if (picture.getContext("2d")!.getImageData(width >> 1, height >> 1, 1, 1).data[3]) break;
  }
  return picture;
}

function drawnCanvas() {
  const canvas = document.getElementById("solidcraft_canvas") as HTMLCanvasElement;
  const picture = document.createElement("canvas");
  picture.width = canvas.width;
  picture.height = canvas.height;
  picture.getContext("2d")!.drawImage(canvas, 0, 0);
  return picture;
}

async function still() {
  const picture = await copyCanvas();
  picture.className = "still";
  document.getElementById("solidcraft_canvas")!.after(picture);
  return picture;
}

let pictured = "";
let viewed = "";
/** Shows the part being switched to as it was left, at once. False when it was left at another size or theme. */
function drawCurtain(next: string) {
  const canvas = document.getElementById("solidcraft_canvas") as HTMLCanvasElement;
  const frame = sessions.candidate(next) && lastFrames.get(next);
  if (
    !frame ||
    frame.base !== nativeTheme.base ||
    frame.picture.width !== canvas.width ||
    frame.picture.height !== canvas.height
  )
    return false;
  curtain?.remove();
  curtain = frame.picture;
  curtain.className = "still";
  canvas.after(curtain);
  document.body.inert = holding = true;
  return true;
}

function dropCurtain() {
  curtain?.remove();
  curtain = undefined;
  document.body.inert = holding = false;
  render();
}

/** Takes the last frame away once the part under it is drawn. */
async function raiseCurtain() {
  const drawn = curtain;
  if (!drawn) return;
  await app.request("document.revision").catch(() => {});
  await frame();
  await frame();
  if (curtain === drawn) dropCurtain();
}

/** Keeps a picture of the view once it is still, for Studio to show the next time this part opens. */
async function keepPicture() {
  if (parked || onScreen !== lease) return;
  if (hand.pressed || behind || away || previewing || look || document.hidden) return;
  const [camera, { revision }] = await Promise.all([
    app.request<Record<string, unknown>>("ui.camera"),
    app.request<Revision>("document.revision"),
  ]);
  const view = JSON.stringify([
    lease,
    revision,
    camera,
    compactWorkspace,
    treeShown,
    nativeTheme.base,
    window.innerWidth,
    window.innerHeight,
  ]);
  const still = view === viewed;
  viewed = view;
  if (!still || view === pictured) return;
  pictured = view;
  const taken = lease;
  const { left, top, width, height } = document
    .getElementById("solidcraft_canvas")!
    .getBoundingClientRect();
  const picture = await copyCanvas();
  const image = await new Promise<Blob | null>((resolve) =>
    picture.toBlob(resolve, "image/webp", 0.9),
  );
  if (!image || taken !== lease) return;
  window.parent.postMessage(
    {
      studioNativePicture: {
        image,
        theme: nativeTheme.base,
        page: { width: window.innerWidth, height: window.innerHeight },
        at: { left, top, width, height },
        panels: { tree: await treeSize(), full: presentation === "full" },
        view:
          part && compactWorkspace !== "drawing" ? { camera, files: part.sourceFiles } : undefined,
      },
      lease: taken,
      icons: toolIcons[nativeTheme.base],
    },
    "*",
  );
}

/** How much of the view the tree covers: its rows are 26 high, and end 13 under the last one's middle. */
async function treeSize(): Promise<readonly [number, number] | null> {
  const { showBrowser } = await panelVisibility(app);
  if (!showBrowser) return null;
  const { rows } = await app.request<{ rows: { y: number }[] }>("ui.browser");
  const last = rows.at(-1);
  return last ? [250, last.y + 14] : null;
}

/** Puts a rebuilt part where the last one was: same view, same sheet, same picks, and no blank frame. */
async function replace(next: ScriptSnapshot, force: boolean) {
  const picture = await still();
  try {
    const { items } = await app.request<{ items: { type?: string; point?: number[] }[] }>(
      "engine.execute",
      { command: "selection.get", params: { detail: true } },
    );
    await load(next, force);
    if (items.length && items.every(({ point }) => point))
      await app
        .request("engine.execute", { command: "select.set", params: { items } })
        .catch(() => {});
    await clearBuilt();
    await app.request("document.revision");
    await frame();
    await frame();
  } finally {
    picture.remove();
  }
}

function settle() {
  behind = waiting = false;
  if (blocked) offer = undefined;
  incoming = blocked = undefined;
  error = notice = "";
  setUnsaved(undefined);
  render();
}

/** Whether showing this design makes SolidCraft work the model out again. */
function changesModel(design: string) {
  const merge = mergeNative(baseline.text, baseline.text, design);
  return merge.kind !== "sizes" || (Boolean(app.evaluate) && merge.sizes.parameters.length > 0);
}

/** The rebuilt part and the person's edit don't fit together, so the person chooses. */
function holdUpdate(next: ScriptSnapshot, edit: string) {
  blocked = { part: next, edit };
  setUnsaved(edit);
  offer = {
    label: "Updated part ready",
    show: async () => {
      await replace(next, true);
      settle();
    },
  };
  render();
}

/** Turns the model on screen into the script's by its sizes, which keeps the view, the picks and undo. */
async function resize(
  next: ScriptSnapshot,
  live: Revision,
  merge: Extract<NativeMerge, { kind: "sizes" }>,
  mine: string,
) {
  const before = workspace.checkpoint();
  await workspace.restore(next.design!);
  // A sheet the agent changed is not in the model on screen.
  if (workspace.checkpoint().saved !== before.saved) return false;
  const { parameters } = merge.sizes;
  let now = { ...live, text: mine };
  if (parameters.length) {
    const applied = await app
      .request<{ applied: boolean } & typeof baseline>("document.parameters.reconcile", {
        ...live,
        parameters,
      })
      .catch(() => undefined);
    if (!applied?.applied) return false;
    now = { document_id: live.document_id, revision: applied.revision, text: applied.text };
  }
  if (!sameModel(now.text, next.design!, merge.touched)) {
    if (parameters.length) {
      await app.request("engine.execute", { command: "edit.undo", params: {} });
      const undone = await app.request<Revision>("document.revision");
      if (live.revision === baseline.revision) baseline = { ...baseline, ...undone };
    }
    return false;
  }
  part = next;
  player.load(next.native?.motions ?? []);
  if (live.revision === baseline.revision) {
    baseline = now;
    await sessions.acknowledge(next, baseline, workspace.checkpoint(), workspace.identity());
  } else
    baseline = { ...baseline, revision: -1, text: scriptBaseline(baseline.text, next.design!) };
  return true;
}

/** The script changed again after this update was read, so a newer one is on its way. */
const movedOn = (problem: unknown) => String(problem).includes("The source changed before");

/** Brings the rebuilt part to the screen between the person's edits, and theirs into it. */
async function takeUpdate() {
  const next = incoming;
  if (!next?.design || !part) return;
  const editing = (await inspectNativeTools()) || Boolean(await editInProgress());
  if (editing !== waiting) {
    waiting = editing;
    render();
  }
  if (editing || hand.pressed) return;
  const live = await app.request<Revision>("document.revision");
  if (live.document_id !== baseline.document_id) return;
  const edit = `${live.document_id}:${live.revision}`;
  if (blocked?.part === next && blocked.edit === edit) return;
  const edited = live.revision !== baseline.revision;
  const mine = edited
    ? (await app.request<typeof baseline>("document.export")).text
    : baseline.text;
  // Without an edit of the person's to keep, the copy worked out in the worker is quicker to show.
  const inPlace = edited || !changesModel(next.design);
  const merge = mergeNative(baseline.text, mine, next.design, inPlace);
  if (merge.kind === "conflict") {
    await clearBuilt();
    return holdUpdate(next, edit);
  }
  try {
    if (merge.kind !== "sizes" || !(await resize(next, live, merge, mine))) {
      const fitted =
        merge.kind === "sizes" ? mergeNative(baseline.text, mine, next.design, false) : merge;
      if (fitted.kind === "conflict") return holdUpdate(next, edit);
      if (!edited) await sessions.supersede(baseline);
      await replace(next, edited);
      const sizes = fitted.kind === "model" ? fitted.sizes.parameters : [];
      if (sizes.length)
        await app.request("document.parameters.reconcile", {
          document_id: baseline.document_id,
          revision: baseline.revision,
          parameters: sizes,
        });
    }
  } catch (problem) {
    if (movedOn(problem)) {
      incoming = undefined;
      return;
    }
    blocked = { part: next, edit };
    await clearBuilt();
    throw problem;
  }
  await clearBuilt();
  settle();
  await checkNative(part);
}

/** Reads the script beside the model on screen, which stays in use throughout. */
async function followScript() {
  const epoch = lease;
  const ownScope = scope;
  const owns = () => epoch === lease && ownScope === scope;
  const current = incoming ?? part!;
  let next: State;
  try {
    const answer = bridge.call<State>("editor_state", {
      revision: current.revision,
      sourceFiles: current.sourceFiles,
    });
    reading = answer;
    await showBuilt(answer, current);
    next = await answer;
  } catch (problem) {
    if (!owns()) return;
    await clearBuilt();
    behind = true;
    error = behindNote(problem);
    render();
    return;
  }
  if (!owns()) return;
  if (next.unchanged && next.rebuilding) {
    if (behind && !error && !incoming) return;
    behind = true;
    incoming = undefined;
    waiting = false;
    error = "";
    render();
    return;
  }
  if (!next.unchanged) {
    behind = true;
    error = "";
    render();
    if (next.design && changesModel(next.design)) {
      try {
        await workOut(next, owns);
      } catch (e) {
        if (movedOn(e)) return;
        console.warn("[SolidCraft] The update is worked out on the page instead", e);
      }
      if (!owns()) return;
    }
    incoming = next;
  }
  if (incoming) {
    await enqueue(takeUpdate);
    return;
  }
  if (behind) settle();
  if (!checkAgentWork) return;
  await enqueue(async () => {
    checkAgentWork = false;
    try {
      const editing = await inspectNativeTools();
      const landing = await workspace.agentWork();
      if (!owns()) return;
      if (landing) await land(landing, editing || (await unsyncedEdit()));
    } catch (e) {
      console.warn("[SolidCraft] Agent work could not be shown", e);
    }
  });
}

/** Reads and opens the part. The page takes other work while it waits. */
async function openPart(answer = readPart(), first?: Promise<PartMesh | undefined>) {
  const epoch = lease;
  const ownScope = scope;
  const owns = () => epoch === lease && ownScope === scope;
  answer.catch(() => {});
  await showBuilt(answer, undefined, first);
  const next = await answer.catch(() => undefined);
  building = Boolean(next?.unchanged && next.rebuilding);
  if (!owns()) return;
  if (built.shown && next && !next.unchanged && next.design && app.evaluate)
    await workOut(next, owns).catch((e) =>
      console.warn("[SolidCraft] The part is worked out on the page instead", e),
    );
  await enqueue(async () => {
    const next = await answer;
    if (part) return;
    if (!next.unchanged) {
      if (early.shown) await stillHand();
      if (!owns()) return;
      busy = true;
      render();
      const picture = built.shown ? await still() : undefined;
      try {
        await load(next);
        if (!owns()) return;
        await clearBuilt();
        busy = false;
        error = notice = "";
        render();
        if (picture) {
          await app.request("document.revision");
          await frame();
          await frame();
        }
      } finally {
        picture?.remove();
      }
      (window.__solidcraftLoad ??= {}).interactive ??= performance.now();
    } else if (next.rebuilding && !built.shown) {
      busy = true;
      notice = "Rebuilding from script…";
      render();
    }
  });
}

async function followModel() {
  const epoch = lease;
  const ownScope = scope;
  const owns = () => epoch === lease && ownScope === scope;
  const current = part;
  if (!current || busy) return;
  const editing = await inspectNativeTools();
  if (editing) player.rest();
  if (notice === finishFirst && !editing && !(await editInProgress())) {
    notice = "";
    render();
  }
  await checkNative(current);
  if (!owns()) return;
  await lookAtSizes();
  if (
    leaving &&
    !failedNativeRevision &&
    !(await editInProgress()) &&
    !(behind && (await unsyncedEdit()))
  )
    release();
  try {
    await studio.sync(app, current, editing || away, (next) => {
      if (!next && picks && performance.now() < carried) return;
      carried = 0;
      if (JSON.stringify(next) === JSON.stringify(picks)) return;
      if (next?.key !== picks?.key) dropped = new Set();
      picks = next;
      render();
    });
  } catch (e) {
    console.warn("[SolidCraft] Studio context sync failed", e);
  }
  if (!editing) await keepPicture().catch(() => {});
}

async function poll() {
  polling = undefined;
  if (part && !busy) {
    await enqueue(followModel);
    if (part && !busy) await followScript();
  } else await openPart();
  // A part that would not open is asked again, so one the agent then fixes comes up by itself.
  const soon = (incoming && hand.pressed) || (behind && !error && !waiting) || (!part && !error);
  const wait = soon ? 150 : part || !error ? 650 : 5000;
  polling = setTimeout(poll, !part && building ? 75 : wait);
}
/** An empty document shows its origin; a part's own hides it. */
async function hideOrigin() {
  await app.request("engine.execute", {
    command: "browser.visibility",
    params: { folder: "origin", visible: false },
  });
  const { revision } = await app.request<Revision>("document.revision");
  await app.request("document.saved", { revision });
}

let polling: ReturnType<typeof setTimeout> | undefined;

async function boot() {
  document.documentElement.dataset.covered = "";
  notice = "Opening SolidCraft…";
  busy = true;
  render();
  const context = await bridge.initialize();
  theme(context);
  canQueue = context["studio/canAddContext"] === true;
  setNativeViewerControls(context["studio/viewerControls"]);
  toolsHidden = context["studio/editLayout"] === "ai";
  studio.context(context);
  agentWorking = Boolean(context["studio/working"]);
  lease = context["studio/nativeLease"];
  scope = context["studio/nativeScope"] ?? "";
  askLastView();
  present(context["studio/nativePresentation"]);
  bridge.onContext((next) => {
    present(next["studio/nativePresentation"]);
    const previousFont = ribbonFont;
    theme(next);
    const queueing = next["studio/canAddContext"] === true;
    if (queueing !== canQueue) {
      canQueue = queueing;
      render();
    }
    setNativeViewerControls(next["studio/viewerControls"]);
    if (app && (previousFont !== ribbonFont || JSON.stringify(nativeTheme) !== appliedTheme))
      render();
    if (app) void enqueue(applyNativeTheme);
    studio.context(next);
    const working = Boolean(next["studio/working"]);
    if (agentWorking && !working) checkAgentWork = true;
    if (!agentWorking && working) choseThisTurn = false;
    agentWorking = working;
    const hide = next["studio/editLayout"] === "ai";
    if (hide !== toolsHidden) {
      toolsHidden = hide;
      if (app && part)
        void enqueue(async () => {
          await applyToolsVisibility();
          render();
        });
    }

    if (next["studio/nativeLease"] === lease) return;
    lease = next["studio/nativeLease"];
    leaving = false;
    picks = undefined;
    early.moved = false;
    askedAbout = [];
    dropped = new Set();
    inked = false;
    player.rest();
    if (previewing) showPreview(false);
    scope = next["studio/nativeScope"] ?? "";
    busy = true;
    render();
    void enqueue(async () => {
      part = undefined;
      arriving = false;
      opening.reset();
      parameterReconciliation = undefined;
      failedNativeRevision = undefined;
      workspace.reset();
      checkAgentWork = false;
      choseThisTurn = false;
      because = offer = incoming = blocked = undefined;
      behind = waiting = false;
      busy = true;
      error = notice = "";
      render();
      await clearBuilt();
      if (!sessions) {
        askLastView();
        lookAhead(
          bridge.call<State>("editor_state", {}).catch(() => ({ unchanged: true as const })),
        );
        return;
      }
      if (await comeBack()) return;
      if (lease !== next["studio/nativeLease"]) return;
      dropCurtain();
      askLastView();
      await sessions.giveUpRoom();
      if (polling === undefined) return;
      clearTimeout(polling);
      void poll();
    });
  });
  const timing = (window.__solidcraftLoad ??= {});
  timing.prepareStart = performance.now();
  const initial = bridge
    .call<State>("editor_state", {})
    .catch((e) => {
      if (context["studio/nativeLease"] !== lease)
        return { unchanged: true as const, rebuilding: true };
      console.warn("[SolidCraft] The part is not open yet", e);
      return { unchanged: true as const };
    })
    .then((state) => {
      timing.prepareEnd = performance.now();
      return state;
    });
  lookAhead(initial);
  app = await start(bridge);
  if (onScreen === lease) app.finishStartupFrames?.();
  if (app.toolbarIcon) {
    // Older installed runtimes have no way to suppress their own ribbon.
    // Keep the native controls available without adding a second toolbar.
    compactAvailable = await app.request<{ hidden: boolean }>("ui.studioRibbon").then(
      (status) => typeof status.hidden === "boolean",
      () => false,
    );
  }
  await applyNativeTheme();
  sessions = new NativeSessions(
    {
      async request<T>(method: string, params?: Record<string, unknown>) {
        const answer = await app.request<T>(method, params);
        // Each new document starts with SolidCraft's own cube over Studio's.
        if (params?.command === "file.new" || method.endsWith(".import"))
          await hideNativeCube(app).catch(() => {});
        if (params?.command === "file.new") await hideOrigin().catch(() => {});
        return answer;
      },
    },
    undefined,
    persistentSnapshots(() => lease),
    app.evaluate,
  );
  // SolidCraft fits on import. Fit again when the Studio side panel takes or releases space.
  const canvas = document.getElementById("solidcraft_canvas")!;
  let fit: number;
  new ResizeObserver(() => {
    clearTimeout(fit);
    fit = window.setTimeout(() => {
      if ((part && !busy) || built.shown)
        void enqueue(async () => {
          if (parked || views.has(scope) || early.moved) return;
          modelNeedsFit = compactWorkspace === "drawing";
          await app.request("ui.camera", await early.whole());
        });
    }, 120);
  }).observe(canvas);
  if (ahead && ahead.lease === lease && !part) await openPart(ahead.answer, ahead.mesh);
  await poll();
}

void boot().catch((e) => {
  error = String(e);
  render();
  window.parent.postMessage({ studioNativeFailed: "runtime", reason: error }, "*");
});
