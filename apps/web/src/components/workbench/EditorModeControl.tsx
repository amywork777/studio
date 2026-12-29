import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  RICH_TOOLTIP_DELAY,
  Tooltip,
  TooltipPopup,
  TooltipRich,
  TooltipTrigger,
} from "../ui/tooltip";
import { EDITOR_MODES, setEditorMode, useEditorMode, type EditorMode } from "./editorMode";

const WORDS: Record<EditorMode, { readonly title: string; readonly description: string }> = {
  auto: {
    title: "Auto",
    description: "The toolbar that fits: folded beside the chat, whole when the panel is wide.",
  },
  narrow: {
    title: "Narrow",
    description:
      "The commands used most in one row, the rest under More, and the model with the room.",
  },
  full: {
    title: "Full",
    description:
      "The whole toolbar and the design tree across the window. Auto or Narrow brings the chat back.",
  },
};

/** How much room the CAD tools take (`editorMode.ts`), beside the button that hides them. */
export function EditorModeControl() {
  const mode = useEditorMode();
  return (
    <ToggleGroup
      aria-label="Editor size"
      data-studio-editor-mode=""
      value={[mode]}
      onValueChange={(next) => {
        const picked = EDITOR_MODES.find((each) => each === next[0]);
        if (picked !== undefined) setEditorMode(picked);
      }}
    >
      {EDITOR_MODES.map((each) => (
        <Tooltip key={each}>
          <TooltipTrigger delay={RICH_TOOLTIP_DELAY} render={<Toggle value={each} />}>
            {WORDS[each].title}
          </TooltipTrigger>
          <TooltipPopup side="bottom">
            <TooltipRich title={WORDS[each].title} description={WORDS[each].description} />
          </TooltipPopup>
        </Tooltip>
      ))}
    </ToggleGroup>
  );
}
