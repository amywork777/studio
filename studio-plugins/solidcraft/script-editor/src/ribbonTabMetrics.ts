export interface RibbonHandle {
  readonly name: string;
  readonly x: number;
  readonly y: number;
}

const DEFAULT_TABS = [
  ["MODEL", "Model", 36.8125],
  ["SURFACE", "Surface", 46.46875],
  ["ASSEMBLE", "Assemble", 59.28125],
  ["INSERT", "Insert", 36.90625],
  ["INSPECT", "Inspect", 46.21875],
  ["ANNOTATE", "Annotate", 55.4375],
  ["MANAGE", "Manage", 47.0625],
  ["VIEW", "View", 29.71875],
] as const;

const CARD_INSET = 4;
const TAB_GAP = 2;
const LABEL_PADDING = 24;

/**
 * Match the native compact ribbon's default English tab row. The handles are
 * the native hit targets, which remain authoritative. A different width
 * signature means the labels or their layout have changed.
 */
export function fittedRibbonTabs(handles: readonly RibbonHandle[], viewportWidth: number) {
  const byName = new Map(handles.map((handle) => [handle.name, handle]));
  const workspace = byName.get("ribbon:workspace");
  const search = byName.get("ribbon:search");
  if (!workspace || !search || search.y !== 15) return [];
  // The workspace switcher begins at x=0. Search is right-aligned with the
  // same inset, and the tab strip clips 6 points short of its left edge.
  let left = 2 * workspace.x + CARD_INSET;
  const clip = 2 * search.x - (viewportWidth - CARD_INSET) - 6;
  const tabs = [];
  for (const [id, label, originalWidth] of DEFAULT_TABS) {
    const handle = byName.get(`tab:${id}`);
    if (!handle) break;
    const width = 2 * (handle.x - left) - LABEL_PADDING;
    if (Math.abs(width - originalWidth) > 0.125 || handle.y !== search.y) return [];
    const right = left + width + LABEL_PADDING;
    if (right > clip) break;
    tabs.push({ id, label, width, left, right, x: handle.x, y: handle.y });
    left = right + TAB_GAP;
  }
  return tabs;
}

export function fittedTextScale(originalWidth: number, measuredWidth: number) {
  return measuredWidth > 0 ? originalWidth / measuredWidth : 1;
}
