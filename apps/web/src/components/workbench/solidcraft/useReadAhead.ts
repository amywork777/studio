import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { documentApi, readOpenedDocument } from "../partContext";
import { useCadService, useEnvironmentCadGet } from "../useVersions";
import { isScriptSource } from "./editorTarget";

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

interface ListedPart {
  readonly root: string;
  readonly file: { readonly path: string; readonly version?: string | undefined };
}

/**
 * Reads the listed parts' scripts and draws the listed boards before anyone opens them, which is most
 * of the wait to open one: the CAD service keeps what it read. No script is run and no file changes.
 */
export function useReadAhead(threadRef: ScopedThreadRef, parts: readonly ListedPart[]) {
  const service = useCadService(threadRef);
  const ready = service !== null;
  const ask = useStableCallback((file: string) =>
    service ? service("/api/v1/local/edit/state", { file }) : Promise.reject(new Error("closed")),
  );
  const { environmentId } = threadRef;
  const get = useEnvironmentCadGet(environmentId);
  const draw = useStableCallback(async (path: string) => {
    const board = readOpenedDocument(await service?.("/api/v1/documents", { path }));
    if (!board || !get) return;
    for (let asks = 0; asks < DRAWING_ASKS; asks++)
      if ((await get(`${documentApi(board)}/plot`)) !== null) return;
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
    for (const [file, version] of JSON.parse(wanted) as [string, string][])
      reading = reading.then(async () => {
        const key = JSON.stringify([environmentId, file, version]);
        if (!shown || asked.has(key)) return;
        asked.add(key);
        try {
          if (BOARD.test(file)) return await draw(file);
          readings.set(place(environmentId, file), await ask(file));
          const [oldest] = readings.keys();
          if (readings.size > KEPT) readings.delete(oldest!);
        } catch {
          asked.delete(key);
        }
      });
    return () => {
      shown = false;
    };
  }, [ready, environmentId, wanted, ask, draw]);
}
