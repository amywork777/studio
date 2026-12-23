// @effect-diagnostics globalTimers:off - The standalone plugin runs in a browser without an Effect runtime.
import { useState } from "react";
import { ArrowUp, Check, Copy, ListPlus, X } from "lucide-react";
import { changeMessage, type Chip } from "./overlay";
import type { Bridge } from "../../editor/src/bridge";
import { captureCanvas } from "./capture";

/** Studio's "Describe a change" box, over the model it is about. */
export function ChangeBar({
  beside,
  path,
  chips,
  bridge,
  canQueue,
  unsaved,
  held,
  owns,
  drop,
  clear,
  undo,
  covered,
  inked,
  ink,
  dropInk,
}: {
  /** The feature tree takes the left of the view. */
  beside: boolean;
  /** A SolidCraft panel needs this space; the note stays typed for when it closes. */
  covered: boolean;
  path: string;
  chips: readonly Chip[];
  bridge: Bridge;
  canQueue: boolean;
  /** The last edit made here could not be written into the script. */
  unsaved: boolean;
  /** This part, still open because an edit here is unfinished though Studio asked for another. */
  held: string | undefined;
  owns: () => boolean;
  drop: (chip: Chip) => void;
  clear: () => void;
  /** There is a drawing on the view, made with the strip's Draw. */
  inked: boolean;
  ink: () => HTMLCanvasElement | undefined;
  dropInk: () => void;
  undo: () => void;
}) {
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  async function run(deliver: () => Promise<unknown>, keep = false) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await deliver();
      if (!keep && owns()) {
        setNote("");
        dropInk();
        clear();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  }
  const text = () => changeMessage(note, path, chips);
  const send = () => run(() => bridge.sendMessage(text()));
  const queue = () =>
    run(async () => {
      const content: unknown[] = [
        { type: "text", text: text(), _meta: { "openai/title": "CAD selection" } },
      ];
      if (inked)
        content.push({
          type: "image",
          mimeType: "image/png",
          data: await captureCanvas(ink()),
          _meta: { "openai/title": "CAD annotation" },
        });
      await bridge.addContext(content);
    });
  const copy = () =>
    run(async () => {
      await navigator.clipboard.writeText(text());
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }, true);
  // A message is words only, so a drawing goes through the chat's own box.
  const canSend = Boolean(note.trim()) && !inked;
  const canAdd = canQueue && (Boolean(note.trim()) || chips.length > 0 || inked);
  return (
    <div
      className="change-bar"
      hidden={covered}
      data-beside={beside || undefined}
      role="group"
      aria-label="Describe a change"
    >
      {(unsaved || held) && (
        <div className="change-line" role="status">
          <span>
            {held
              ? unsaved
                ? `Still in ${held}: your last edit isn’t in its script yet`
                : `Still in ${held}: finish the open edit first`
              : "Your last edit isn’t in the script yet"}
          </span>
          {unsaved && (
            <button type="button" onClick={undo}>
              Undo
            </button>
          )}
        </div>
      )}
      {error && (
        <div className="change-line" role="alert">
          {error}
        </div>
      )}
      {(chips.length > 0 || inked) && (
        <div className="change-chips">
          {inked && (
            <span className="change-chip">
              Drawing
              <button type="button" aria-label="Remove drawing" onClick={dropInk}>
                <X />
              </button>
            </span>
          )}
          {chips.map((chip) => (
            <span className="change-chip" key={chip.reference}>
              {chip.label}
              <button type="button" aria-label={`Remove ${chip.label}`} onClick={() => drop(chip)}>
                <X />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="change-row">
        <textarea
          rows={1}
          value={note}
          placeholder="Describe a change, sent to this chat…"
          aria-label="Describe a change"
          onChange={(event) => setNote(event.currentTarget.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") {
              if (note) event.currentTarget.blur();
              else clear();
            }
            if (event.key !== "Enter" || event.shiftKey) return;
            event.preventDefault();
            if (canSend) void send();
            else if (canAdd) void queue();
          }}
        />
        <button
          type="button"
          aria-label="Copy"
          data-tip="Copy as a message"
          onClick={() => void copy()}
        >
          {copied ? <Check /> : <Copy />}
        </button>
        {canQueue && (
          <button
            type="button"
            aria-label="Add to chat"
            data-tip="Add to your next message"
            disabled={!canAdd || pending}
            onClick={() => void queue()}
          >
            <ListPlus />
          </button>
        )}
        <button
          type="button"
          className="change-send"
          aria-label="Send"
          data-tip={inked ? "Add the drawing to your next message first" : "Send to this chat"}
          disabled={!canSend || pending}
          onClick={() => void send()}
        >
          <ArrowUp />
        </button>
      </div>
    </div>
  );
}
