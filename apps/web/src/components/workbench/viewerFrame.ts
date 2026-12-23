/**
 * The frame every view of a part shares with SolidCraft (`script-editor/src/styles.css`): one
 * 32px bar across the top with the tools on it, the view under it, one icon and accent colour,
 * and the same change box. The viewer is the text-to-cad plugin's, so this restyles its marked
 * regions from outside; Preview has no tools and so keeps the whole view.
 */
const viewerFrameCss = `
:root {
  --brand-icon: var(--ring) !important;
  --brand-text: var(--ring) !important;
  --brand-subtle: color-mix(in oklab, var(--ring) 14%, transparent) !important;
}
[data-viewer-layout="desktop"] [data-slot="cad-file-view"]:has([data-view-top-layer]:not([hidden]) [data-cad-toolbar="tools"]) {
  height: calc(100% - 32px);
  margin-top: 32px;
  overflow: visible;
}
[data-viewer-layout="desktop"] [data-cad-toolbar="tools"] {
  position: fixed;
  inset: 0 0 auto;
  align-items: stretch;
  max-width: none;
}
[data-viewer-layout="desktop"] [data-cad-toolbar="tools"] > [role="group"]:first-child {
  height: 32px;
  align-items: center;
  padding: 0 6px;
  background: var(--card);
  border: 0;
  border-radius: 0;
  box-shadow: inset 0 -1px var(--border);
}
[data-viewer-layout="desktop"] [data-cad-toolbar="tools"] > [role="group"]:first-child button {
  height: 24px;
  color: var(--ring);
}
@media (min-width: 812px) {
  [data-slot="cad-file-view"]:has([data-panel-overlay="docked"][data-open]) [data-quick-edit-row] {
    left: 50% !important;
    width: clamp(380px, calc(100% - 456px), 560px) !important;
    transform: translateX(-50%);
  }
  [data-slot="cad-file-view"]:has([data-panel-overlay="docked"][data-open]) [data-cad-tool-groups] {
    left: 224px !important;
  }
}
/* A strength check's colour scale sits on the change box's line: it steps up above the box. */
[data-slot="cad-file-view"][style*="--cad-quick-edit-reserve"] div:has(> [role="group"] > [data-fea-field]) {
  bottom: var(--cad-quick-edit-reserve) !important;
}
[data-quick-edit-actions] {
  --primary: var(--ring);
}
`;

export function withViewerFrame(html: string): string {
  return html.replace(
    /^\uFEFF?\s*<!doctype[^>]*>/i,
    (doctype) => `${doctype}<style>${viewerFrameCss}</style>`,
  );
}
