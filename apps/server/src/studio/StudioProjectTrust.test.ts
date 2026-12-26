import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as StudioProjectTrust from "./StudioProjectTrust.ts";

const own = ProjectId.make("own");
const shared = ProjectId.make("shared");
const other = ProjectId.make("other");

/** A server started on `baseDir`: each call is a restart with what the last one kept. */
const started = (baseDir: string) =>
  StudioProjectTrust.layer.pipe(Layer.provideMerge(ServerConfig.layerTest(baseDir, baseDir)));

it.effect("keeps each project's answer across a restart, and says nothing for the rest", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-trust-" });
    yield* Effect.gen(function* () {
      const trust = yield* StudioProjectTrust.StudioProjectTrust;
      assert.deepEqual(yield* trust.answers([own, shared]), {});
      yield* Effect.all([trust.trustMadeHere(own), trust.answer([shared], "restricted")], {
        concurrency: "unbounded",
      });
    }).pipe(Effect.provide(started(baseDir)));
    yield* Effect.gen(function* () {
      const trust = yield* StudioProjectTrust.StudioProjectTrust;
      assert.deepEqual(yield* trust.answers([own, shared, other]), {
        [own]: "trusted",
        [shared]: "restricted",
      });
      yield* trust.answer([own], "restricted");
      assert.deepEqual(yield* trust.answers([own]), { [own]: "restricted" });
    }).pipe(Effect.provide(started(baseDir)));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("trusts nothing when its file can't be understood, and takes answers again", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-trust-" });
    yield* Effect.gen(function* () {
      const { stateDir } = yield* ServerConfig.ServerConfig;
      yield* fileSystem.makeDirectory(stateDir, { recursive: true });
      yield* fileSystem.writeFileString(
        path.join(stateDir, "studio-project-trust.json"),
        '{"version":1,"projects":{"own":"yes"}}',
      );
      const trust = yield* StudioProjectTrust.StudioProjectTrust;
      assert.deepEqual(yield* trust.answers([own]), {});
      yield* trust.answer([own], "trusted");
      assert.deepEqual(yield* trust.answers([own]), { [own]: "trusted" });
    }).pipe(Effect.provide(started(baseDir)));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
