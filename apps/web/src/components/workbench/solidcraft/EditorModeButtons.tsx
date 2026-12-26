import { Button } from "../../ui/button";
import { useEditorMode, type EditorMode } from "./editorMode";

/** The end of the top row over every view of a part: how much of the window it takes. */
export function EditorModeButtons({
  presentation,
  auto = true,
}: {
  presentation: Exclude<EditorMode, "auto">;
  /** Whether the size can follow the panel's width, which Studio's viewers alone don't. */
  auto?: boolean;
}) {
  const { mode, choose } = useEditorMode();
  return (
    <>
      {auto && (
        <Button
          size="xs"
          variant="ghost-muted"
          aria-pressed={mode === "auto"}
          onClick={() => choose("auto")}
        >
          Auto
        </Button>
      )}
      <Button
        size="xs"
        variant="secondary"
        data-return-to-studio=""
        aria-label={presentation === "full" ? "Show Studio chat" : "Expand editor"}
        onClick={() => choose(presentation === "full" ? "narrow" : "full")}
      >
        {presentation === "full" ? (
          "Show Studio chat"
        ) : (
          <span>
            Expand<span className="hidden @min-[500px]:inline"> editor</span>
          </span>
        )}
      </Button>
    </>
  );
}
