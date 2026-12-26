// @effect-diagnostics extendsNativeError:off globalTimers:off - Reads the CAD service from the browser, outside the Effect runtime.
import { documentApi } from "../partContext";

/** The part as the CAD service meshed it when it built it, to show while SolidCraft works its design out. */
export interface PartMesh {
  /** The part's own name and its script, once the host has read them. */
  readonly name?: string;
  readonly file?: string;
  /** The script it was built from. */
  readonly sourceFiles?: Record<string, string>;
  /** It is the STEP file saved beside a script that has not been built here yet. */
  readonly saved?: boolean;
  readonly version: string;
  /** Each different part's mesh as the service sends it (XBM2), in base64. */
  readonly parts: readonly string[];
  /** The service's own name for each of `parts`. */
  readonly keys: readonly string[];
  /** Where each one stands: a column-major matrix, and its colour from 0 to 1. */
  readonly bodies: readonly {
    readonly part: number;
    readonly matrix: readonly number[];
    readonly color?: readonly number[];
  }[];
}

/** One answer of the CAD service's, by its URL and the byte it starts at. */
export type ReadService = (
  url: string,
  from: number,
) => Promise<{ bytes: Uint8Array; total: number } | null>;

interface Structure {
  version?: unknown;
  tessellation?: unknown;
  prototypes?: { key?: unknown; color?: number[] | null }[];
  instances?: { prototype?: number; matrix?: number[]; color?: number[] | null }[];
}

/** Past this a mesh takes longer to hand over than it saves. */
const MAX_BYTES = 48 * 1024 * 1024;

async function whole(read: ReadService, url: string, room: number) {
  const first = await read(url, 0);
  if (!first || first.total > room) return null;
  const all = new Uint8Array(first.total);
  all.set(first.bytes);
  for (let at = first.bytes.length; at < first.total;) {
    const next = await read(url, at);
    if (!next?.bytes.length || next.total !== first.total) return null;
    all.set(next.bytes, at);
    at += next.bytes.length;
  }
  return all;
}

function base64(bytes: Uint8Array) {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

/** The colour SolidCraft gives the finished design, which keeps eight bits of it. */
const shade = (color: number[] | null | undefined) =>
  color && color.length >= 3
    ? color.slice(0, 3).map((c) => Math.round(255 * Math.min(1, Math.max(0, c))) / 255)
    : undefined;

/** Null when the service has no such document yet, or one built at `after`, or it is see-through. */
export async function readPartMesh(
  read: ReadService,
  document: { readonly kind: string; readonly id: string },
  after?: string,
): Promise<PartMesh | null> {
  const url = documentApi(document);
  const answer = await whole(read, `${url}/structure`, MAX_BYTES);
  if (!answer) return null;
  const { version, tessellation, prototypes, instances } = JSON.parse(
    new TextDecoder().decode(answer),
  ) as Structure;
  if (typeof version !== "string" || version === after || !prototypes || !instances?.length)
    return null;
  const bodies = [];
  for (const { prototype, matrix, color } of instances) {
    const part = prototype === undefined ? undefined : prototypes[prototype];
    if (!part || matrix?.length !== 16) return null;
    const painted = color ?? part.color;
    if (painted && painted.length > 3 && painted[3]! < 1) return null;
    const shaded = shade(painted);
    bodies.push({ part: prototype!, matrix, ...(shaded ? { color: shaded } : {}) });
  }
  const query =
    tessellation == null ? "" : `?tessellation=${encodeURIComponent(String(tessellation))}`;
  let room = MAX_BYTES;
  const parts = await Promise.all(
    prototypes.map(async ({ key }) => {
      const mesh = await whole(
        read,
        `${url}/parts/${encodeURIComponent(String(key))}${query}`,
        room,
      );
      if (!mesh || (room -= mesh.length) < 0) return null;
      return base64(mesh);
    }),
  );
  if (!parts.every((part) => part !== null)) return null;
  return { version, parts, keys: prototypes.map(({ key }) => String(key)), bodies };
}

/** The exact sizes of a face or an edge of a part `readPartMesh` read, from the CAD service. */
export async function readElementFacts(
  read: ReadService,
  document: { readonly kind: string; readonly id: string },
  { key, kind, ordinal }: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  if (typeof key !== "string" || (kind !== "face" && kind !== "edge")) return null;
  if (!Number.isSafeInteger(ordinal) || Number(ordinal) < 1) return null;
  const answer = await whole(
    read,
    `${documentApi(document)}/parts/${encodeURIComponent(key)}/${kind}s/${Number(ordinal)}`,
    MAX_BYTES,
  );
  return answer && (JSON.parse(new TextDecoder().decode(answer)) as Record<string, unknown>);
}
