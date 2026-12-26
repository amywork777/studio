import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { pluginEnvironment } from "~/state/plugins";
import { studioProjectsEnvironment } from "~/state/studioProjects";
import { useAtomCommand } from "~/state/use-atom-command";
import { TEXT_TO_CAD } from "../library/skillAvailability";
import { documentApi, readOpenedDocument } from "../partContext";
import { useCadService, useEnvironmentCadGet } from "../useVersions";
import { isScriptSource } from "./editorTarget";
import { designRequest } from "./scriptPart";
import { useSolidCraft } from "./useSolidCraft";

/** What was read ahead, once for each version of a part while the app runs. */
const asked = new Set<string>();
/** The last reading of each part, by its file. */
const readings = new Map<string, unknown>();
const KEPT = 40;
const place = (environmentId: string, file: string) => JSON.stringify([environmentId, file]);

/** A part as the Overview read it, once. Whoever opens it checks it against the files it was read from. */
export function takeReading(environmentId: string, file: string) {
  const key = place(environmentId, file);
  const reading = readings.get(key);
  readings.delete(key);
  return reading;
}
/** One script at a time, so the machine stays free for what the person does meanwhile. */
let reading: Promise<unknown> = Promise.resolve();
/** The parts nearest the top of a page: the rest are read when they are opened. */
const MOST = 12;
const BOARD = /\.kicad_pcb$/i;
/** KiCad takes seconds to draw a board, and the service answers "not yet" meanwhile. */
const DRAWING_ASKS = 6;
/** A part never built here is built once, and its design needs the built part's colours and joints. */
const BUILD_ASKS = 120;
const BUILD_PAUSE = 500;
/** One part made ready at a time, after every script was read. */
let making: Promise<unknown> = Promise.resolve();

/** How long to leave a computer that is busy or on battery before looking again. */
const PAUSE_LOOK = 20_000;

interface ListedPart {
  readonly root: string;
  readonly file: { readonly path: string; readonly version?: string | undefined };
}

/**
 * Gets the listed parts ready before anyone opens them: reads each script, which runs it, builds a
 * part never built here, then works out its design where SolidCraft is installed. The project's files do not change.
 * List parts only for a trusted project (`projectTrust.ts`). Each waits for a computer with room.
 */
export function useReadAhead(threadRef: ScopedThreadRef, parts: readonly ListedPart[]) {
  const service = useCadService(threadRef);
  const ready = service !== null;
  const ask = useStableCallback((file: string) =>
    service ? service("/api/v1/local/edit/state", { file }) : Promise.reject(new Error("closed")),
  );
  const { environmentId } = threadRef;
  const get = useEnvironmentCadGet(environmentId);
  const installed = useSolidCraft(environmentId);
  const draw = useStableCallback(async (path: string) => {
    const board = readOpenedDocument(await service?.("/api/v1/documents", { path }));
    if (!board || !get) return;
    for (let asks = 0; asks < DRAWING_ASKS; asks++)
      if ((await get(`${documentApi(board)}/plot`)) !== null) return;
  });
  const request = useStableCallback(
    useAtomCommand(pluginEnvironment.request, { reportFailure: false }),
  );
  const askPause = useAtomCommand(studioProjectsEnvironment.aheadPause, { reportFailure: false });
  const paused = useStableCallback(async () => {
    const result = await askPause({ environmentId, input: {} });
    return result._tag === "Success" && result.value.pause !== null;
  });
  const installedNow = useStableCallback(() => installed === true);
  const make = useStableCallback(async (file: string, reading: unknown, still: () => boolean) => {
    const { ok, document, files } = (reading ?? {}) as Record<string, unknown>;
    if (!ok || !document || !files) return;
    const probe = async () =>
      (await service?.("/api/v1/local/edit/state", { file, probe: true })) as {
        partBuilt?: boolean;
        partBuilding?: boolean;
      } | null;
    let held = await probe();
    if (held?.partBuilt === false && !held.partBuilding)
      await service?.("/api/v1/local/edit/change", { file, build: true });
    for (let asks = 0; held?.partBuilt === false && asks < BUILD_ASKS; asks++) {
      await new Promise((resolve) => setTimeout(resolve, BUILD_PAUSE));
      if (!still()) return;
      held = await probe();
      if (held?.partBuilt === false && !held.partBuilding) return;
    }
    if (!installedNow() || !held?.partBuilt || !still()) return;
    await request({
      environmentId,
      input: {
        threadId: null,
        pluginId: TEXT_TO_CAD,
        server: "solidcraft",
        method: "tools/call",
        params: { name: "part_design_ahead", arguments: designRequest(reading) },
      },
    });
  });
  const wanted = JSON.stringify(
    parts
      .map(({ root, file }) => [`${root.replace(/[\\/]+$/, "")}/${file.path}`, file.version ?? ""])
      .filter(([file]) => isScriptSource(file!) || BOARD.test(file!))
      .slice(0, MOST),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- warms the CAD service, outside React, for the parts the page lists
  useEffect(() => {
    if (!ready) return;
    let shown = true;
    let leave = () => {};
    const left = new Promise<void>((resolve) => {
      leave = resolve;
    });
    const still = () => shown;
    // Whether the page is still shown once the computer has room.
    const room = async () => {
      while (still() && (await paused())) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          left,
          new Promise((resolve) => {
            timer = setTimeout(resolve, PAUSE_LOOK);
          }),
        ]);
        clearTimeout(timer);
      }
      return shown;
    };
    for (const [file, version] of JSON.parse(wanted) as [string, string][])
      reading = reading.then(async () => {
        const key = JSON.stringify([environmentId, file, version]);
        if (!shown || asked.has(key) || !(await room())) return;
        asked.add(key);
        try {
          if (BOARD.test(file)) return await draw(file);
          const read = await ask(file);
          readings.set(place(environmentId, file), read);
          making = making
            .then(async () => ((await room()) ? make(file, read, still) : undefined))
            .catch(() => {})
            // Left before its turn: the next look at the Overview takes it up again.
            .then(() => {
              if (!shown) asked.delete(key);
            });
          const [oldest] = readings.keys();
          if (readings.size > KEPT) readings.delete(oldest!);
        } catch {
          asked.delete(key);
        }
      });
    return () => {
      shown = false;
      leave();
    };
  }, [ready, environmentId, wanted, ask, draw, make, paused]);
}
