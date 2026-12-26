import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { solidcraftInstalled } from "./solidcraftInstalled.ts";

it.effect("needs SolidCraft's program for this system and its whole page", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.makeTempDirectoryScoped();
    const root = path.join(home, ".local/share/studio/solidcraft-occt");
    const add = (folder: string, name: string) =>
      fs
        .makeDirectory(folder, { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(path.join(folder, name), "")));
    const on = (platform: NodeJS.Platform, web = "") =>
      solidcraftInstalled(home, web).pipe(Effect.provideService(HostProcess.Platform, platform));

    assert.isFalse(yield* on("darwin"));
    yield* add(root, "solidcraft-cli");
    yield* add(path.join(root, "web"), "solidcraft.js");
    assert.isFalse(yield* on("darwin"));
    yield* add(path.join(root, "web"), "solidcraft_bg.wasm.gz");
    assert.isTrue(yield* on("darwin"));
    assert.isFalse(yield* on("darwin", path.join(home, "elsewhere")));
    assert.isFalse(yield* on("win32"));
    yield* add(root, "solidcraft-cli.exe");
    assert.isTrue(yield* on("win32"));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
