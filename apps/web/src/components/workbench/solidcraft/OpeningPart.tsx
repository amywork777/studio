import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { observeResize } from "~/lib/observeResize";
import { useTheme } from "~/hooks/useTheme";
import type { PluginViewTarget } from "../../plugins/PluginViewFrame";
import { Spinner } from "../../ui/spinner";
import {
  pictureKey,
  picturePlace,
  readPicture,
  recentPicture,
  type LastPicture,
} from "./lastPicture";

/** A part SolidCraft is still opening: the view as the person last left it, or a spinner the first time. */
export function OpeningPart({
  target,
  projectFolder,
}: {
  target: PluginViewTarget | undefined;
  projectFolder: string | null | undefined;
}) {
  const key = pictureKey(target, projectFolder);
  const { resolvedTheme } = useTheme();
  const [read, setRead] = useState<{ key: string | null; picture: LastPicture | null }>();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the kept picture from this browser's storage
  useEffect(() => {
    let current = true;
    if (key)
      void readPicture(key)
        .catch(() => null)
        .then((picture) => current && setRead({ key, picture }));
    return () => {
      current = false;
    };
  }, [key]);
  const picture = recentPicture(key) ?? (read?.key === key ? read.picture : undefined);
  const reading = key !== null && picture === undefined;
  const [placeless, setPlaceless] = useState<LastPicture>();
  return (
    <div
      aria-busy="true"
      aria-label="Opening SolidCraft"
      className="absolute inset-0 bg-background"
    >
      {picture?.theme === resolvedTheme && picture !== placeless ? (
        <Picture picture={picture} noPlace={setPlaceless} />
      ) : reading ? null : (
        <div className="flex size-full items-center justify-center">
          <Spinner />
        </div>
      )}
    </div>
  );
}

function Picture({
  picture,
  noPlace,
}: {
  picture: LastPicture;
  noPlace: (picture: LastPicture) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- places a stored image by its panel's measured size, before it is painted
  useLayoutEffect(() => {
    const [panel, shown] = [box.current!, image.current!];
    const url = URL.createObjectURL(picture.image);
    shown.src = url;
    const place = () => {
      const at = picturePlace(picture, { width: panel.offsetWidth, height: panel.offsetHeight });
      if (!at) return noPlace(picture);
      for (const side of ["left", "top", "width", "height"] as const)
        shown.style[side] = `${at[side]}px`;
    };
    place();
    const stop = observeResize(panel, place);
    return () => {
      stop();
      URL.revokeObjectURL(url);
    };
  }, [picture, noPlace]);
  return (
    <div ref={box} className="absolute inset-0 overflow-hidden" data-last-picture="">
      <img ref={image} alt="" draggable={false} className="absolute max-w-none object-cover" />
      <p className="absolute inset-x-0 bottom-4 flex justify-center">
        <span className="rounded-md border border-border bg-popover px-2.5 py-1 text-xs text-muted-foreground">
          Opening. This is how you last left it
        </span>
      </p>
    </div>
  );
}
