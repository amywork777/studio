/**
 * Whether Studio may run a project's part scripts before the person opens them: one answer per
 * project, kept with this server's own state and never in the project, so a project that came from
 * someone else can't bring its own. A project made here is trusted from the start.
 */
import { ProjectId, StudioProjectTrustAnswer, StudioProjectTrustError } from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { fromJsonStringPretty, fromLenientJson } from "@t3tools/shared/schemaJson";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as ServerConfig from "../config.ts";

const Answers = Schema.Record(ProjectId, StudioProjectTrustAnswer);
type Answers = typeof Answers.Type;
const TrustFile = Schema.Struct({ version: Schema.Literal(1), projects: Answers });
const decodeFile = Schema.decodeUnknownEffect(fromLenientJson(TrustFile));
const encodeFile = Schema.encodeEffect(fromJsonStringPretty(TrustFile));

export class StudioProjectTrust extends Context.Service<
  StudioProjectTrust,
  {
    /** The answers given for these projects; one nobody answered for is left out. */
    readonly answers: (
      projectIds: ReadonlyArray<ProjectId>,
    ) => Effect.Effect<Answers, StudioProjectTrustError>;
    readonly answer: (
      projectIds: ReadonlyArray<ProjectId>,
      answer: StudioProjectTrustAnswer,
    ) => Effect.Effect<Answers, StudioProjectTrustError>;
    /** Trusts a project Studio just made. A failure leaves it restricted, which its page asks about. */
    readonly trustMadeHere: (projectId: ProjectId) => Effect.Effect<void>;
  }
>()("t3/studio/StudioProjectTrust") {}

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const filePath = path.join(stateDir, "studio-project-trust.json");
  const lock = yield* Semaphore.make(1);

  const failed = (cause: unknown) => new StudioProjectTrustError({ cause });

  // A file that can't be understood trusts nothing: every project asks again.
  const read = Effect.gen(function* () {
    if (!(yield* fileSystem.exists(filePath))) return {} as Answers;
    const text = yield* fileSystem.readFileString(filePath);
    return yield* decodeFile(text).pipe(
      Effect.map((file) => file.projects),
      Effect.catch((cause) =>
        Effect.logWarning("Studio's project trust file could not be read", { cause }).pipe(
          Effect.as({} as Answers),
        ),
      ),
    );
  }).pipe(Effect.mapError(failed));

  const answers: StudioProjectTrust["Service"]["answers"] = Effect.fn("StudioProjectTrust.answers")(
    function* (projectIds) {
      const all = yield* read;
      return Object.fromEntries(
        projectIds.flatMap((id) => (Object.hasOwn(all, id) ? [[id, all[id]!]] : [])),
      ) as Answers;
    },
  );

  const answer: StudioProjectTrust["Service"]["answer"] = Effect.fn("StudioProjectTrust.answer")(
    function* (projectIds, given) {
      const added = Object.fromEntries(projectIds.map((id) => [id, given])) as Answers;
      yield* Effect.gen(function* () {
        const contents = yield* encodeFile({
          version: 1,
          projects: { ...(yield* read), ...added },
        }).pipe(Effect.mapError(failed));
        yield* writeFileStringAtomically({ filePath, contents }).pipe(
          Effect.provideService(FileSystem.FileSystem, fileSystem),
          Effect.provideService(Path.Path, path),
          Effect.mapError(failed),
        );
      }).pipe(lock.withPermit);
      return added;
    },
  );

  const trustMadeHere = Effect.fn("StudioProjectTrust.trustMadeHere")(
    function* (projectId: ProjectId) {
      yield* answer([projectId], "trusted");
    },
    Effect.ignore({ log: true }),
  );

  return StudioProjectTrust.of({ answers, answer, trustMadeHere });
});

export const layer = Layer.effect(StudioProjectTrust, make);
