/** Whether SolidCraft is on this computer: the program that rebuilds parts and the editor's own page. */
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

/** Where `scripts/studio_solidcraft.py` runs it from. */
const FOLDER = ".local/share/studio/solidcraft-occt";

/** `webFolder` is `STUDIO_SOLIDCRAFT_WEB_DIR`, the desktop app's other place for the page. */
export const solidcraftInstalled = Effect.fn("studio.solidcraftInstalled")(function* (
  home: string,
  webFolder: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const windows = yield* HostProcess.isWindows;
  const root = path.join(home, FOLDER);
  const web = webFolder || path.join(root, "web");
  const found = yield* Effect.forEach(
    [
      path.join(root, windows ? "solidcraft-cli.exe" : "solidcraft-cli"),
      path.join(web, "solidcraft.js"),
      path.join(web, "solidcraft_bg.wasm.gz"),
    ],
    (file) => fs.exists(file).pipe(Effect.orElseSucceed(() => false)),
  );
  return found.every(Boolean);
});
