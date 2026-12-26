import { useSyncExternalStore } from "react";
import { Check, ListVideo, Pause, Play, Settings } from "lucide-react";
import { useI18n } from "./annotation.js";
import { Opener } from "./Opener.jsx";
import {
  formatSeconds,
  PLAYBACK_SPEEDS,
  playbarWords,
} from "../../../../text-to-cad/packages/ui/src/renderers/kit/tools/playbar/AnimationTimeControl.js";
import { useAnimationClockValue } from "./playback.js";

/** One choice of a menu, ticked when it is the one in hand. */
function Choice({ role = "menuitemradio", on, pick, children, aside }) {
  return (
    <button type="button" role={role} aria-checked={on} data-stays="" onClick={pick}>
      <span>{children}</span>
      {aside && <kbd>{aside}</kbd>}
      {on && <Check aria-hidden="true" />}
    </button>
  );
}

function Scrubber({ clock, duration, scrub, t }) {
  const at = Math.min(useAnimationClockValue(clock), duration);
  return (
    <input
      type="range"
      min={0}
      max={duration}
      step={0.01}
      value={at}
      style={{ "--at": at / duration }}
      aria-label={t("playbar.time")}
      aria-valuetext={t("playbar.timeOf", {
        elapsed: formatSeconds(at),
        duration: formatSeconds(duration),
      })}
      onChange={(event) => scrub(Number(event.target.value))}
    />
  );
}

/** The Studio viewer's play bar (`playbar/PreviewPlaybar.jsx`) working SolidCraft. */
export function PlayBar({ player, raised }) {
  const { t } = useI18n();
  const words = playbarWords({ noun: "Motion" }, t);
  const { motions, motion, playing, speed, loop } = useSyncExternalStore(
    player.subscribe,
    player.state,
  );
  if (!motion) return null;
  const opener = (label, children) => ({
    className: "strip-tool",
    "aria-label": label,
    "data-tip": label,
    children,
  });
  return (
    <div
      className="tool-strip play-bar"
      role="toolbar"
      aria-label={words.playback}
      data-raised={raised || undefined}
    >
      {motions.length > 1 && (
        <Opener
          role="menu"
          className="view-menu play-menu"
          label={words.list}
          trigger={opener(words.list, <ListVideo aria-hidden="true" />)}
        >
          {motions.map((each) => (
            <Choice
              key={each.name}
              on={each === motion}
              aside={formatSeconds(each.duration)}
              pick={() => player.choose(each)}
            >
              {each.name.replaceAll("_", " ")}
            </Choice>
          ))}
        </Opener>
      )}
      <button
        type="button"
        {...opener(
          playing ? words.pause : words.play,
          playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />,
        )}
        onClick={() => (playing ? player.pause() : player.play())}
      />
      <Scrubber
        clock={player.clock}
        duration={motion.duration}
        t={t}
        scrub={(elapsed) => player.scrub(elapsed)}
      />
      <Opener
        role="menu"
        className="view-menu play-menu play-settings"
        label={words.playback}
        trigger={opener(words.playback, <Settings aria-hidden="true" />)}
      >
        <small>{t("playback.speed")}</small>
        {PLAYBACK_SPEEDS.map((each) => (
          <Choice key={each} on={each === speed} pick={() => player.speed(each)}>
            {each}×
          </Choice>
        ))}
        <hr />
        <Choice role="menuitemcheckbox" on={loop} pick={() => player.loop(!loop)}>
          {t("playback.loop")}
        </Choice>
      </Opener>
    </div>
  );
}
