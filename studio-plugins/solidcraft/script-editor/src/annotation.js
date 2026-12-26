// The Studio viewer's own drawing tools (Draw's row, its session and its gestures), for `Markup.jsx`.
export { useAnnotationSession } from "../../../../text-to-cad/packages/ui/src/annotation/session.js";
export {
  ANNOTATION_PLACEMENTS,
  ANNOTATION_STROKE_WIDTHS,
  DRAWING_ROW_ENTRIES,
  annotationColors,
  drawStripTool,
  drawingToolLabel,
} from "../../../../text-to-cad/packages/ui/src/annotation/toolbar.jsx";
export { toolFamily } from "../../../../text-to-cad/packages/ui/src/annotation/tools.js";
export { default as AnnotationOverlay } from "../../../../text-to-cad/packages/ui/src/renderers/kit/tools/annotate/AnnotationOverlay.jsx";
export {
  DRAWING_SHORTCUTS,
  shortcutOfEvent,
  undoShortcuts,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/tools/toolShortcuts.js";
export { useI18n } from "../../../../text-to-cad/packages/ui/src/i18n/react.js";
