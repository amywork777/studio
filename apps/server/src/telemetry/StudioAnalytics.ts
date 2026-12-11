/**
 * Studio's usage counts (law 9), provided as T3's `AnalyticsService`: events not in
 * `studioUsageEvents.json` (README's "Usage data", held equal to the receiver's list by tests) are
 * dropped, listed ones are cut to the properties they may carry, and owners are never sent.
 */
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import { appVersion } from "../appVersion.ts";
import * as ServerConfig from "../config.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as ServerSettings from "../serverSettings.ts";
import { AnalyticsService } from "./AnalyticsService.ts";
import usageEvents from "./studioUsageEvents.json" with { type: "json" };

type Properties = Readonly<Record<string, unknown>>;

/** Every event Studio sends, and the only properties each may carry. */
export const USAGE_EVENT_PROPERTIES: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries(usageEvents).map(([event, names]) => [event, new Set(names)]),
);

/**
 * A recorded event as Studio sends it: undefined for one Studio does not list, else its properties
 * cut to those the event may carry (T3's own call sites add more than Studio sends).
 */
function listedUsageEvent(
  event: string,
  properties: Properties | undefined,
): { readonly properties: Properties | undefined } | undefined {
  const allowed = USAGE_EVENT_PROPERTIES.get(event);
  if (allowed === undefined) return undefined;
  if (properties === undefined) return { properties };
  return {
    properties: Object.fromEntries(Object.entries(properties).filter(([key]) => allowed.has(key))),
  };
}

/** Owners (T3's account ids) are never sent. */
const recordNoOwners = Effect.fn("AnalyticsService.recordOwners")(() => Effect.void);

/**
 * The most of any one event sent in a clock hour. A person makes a few a minute at most; a loop that
 * records one each second (a view reopening its model) must not reach the receiver as thousands.
 */
export const HOURLY_EVENT_LIMIT = 30;
const HOUR_MS = 60 * 60_000;

/** Studio's listed events only, at most `HOURLY_EVENT_LIMIT` of each an hour, sent through `sender`. */
export const listedOnly = (sender: AnalyticsService["Service"]): AnalyticsService["Service"] => {
  const counted = new Map<string, { readonly hour: number; readonly count: number }>();
  const withinLimit = (event: string, now: number) => {
    const hour = Math.floor(now / HOUR_MS);
    const last = counted.get(event);
    const count = last !== undefined && last.hour === hour ? last.count + 1 : 1;
    counted.set(event, { hour, count });
    return count <= HOURLY_EVENT_LIMIT;
  };
  return AnalyticsService.of({
    record: Effect.fn("AnalyticsService.record")(function* (event, properties) {
      const listed = listedUsageEvent(event, properties);
      if (listed === undefined || !withinLimit(event, yield* Clock.currentTimeMillis)) return;
      yield* sender.record(event, listed.properties);
    }),
    flush: sender.flush,
    recordOwners: recordNoOwners,
  });
};

interface BufferedAnalyticsEvent {
  readonly uuid: string;
  readonly event: string;
  readonly properties?: Properties;
  readonly capturedAt: string;
}

const STARTUP_FLUSH_DELAY = "1 minute";
const DAILY_FLUSH_INTERVAL = "24 hours";
const FORGET_CHECK_INTERVAL = "1 minute";
const FORGET_RETRY_DELAY_MS = 15 * 60_000;
// The receiver accepts at most 100 events per request.
const MAX_BATCH_SIZE = 100;
// A hung send would hold the flush lock, and with it the shutdown flush.
const SEND_TIMEOUT = "10 seconds";

/** `record` when nothing may be sent: the event is dropped where it is made. */
const recordNothing = Effect.fn("AnalyticsService.record")(() => Effect.void);

const sendNothing = AnalyticsService.of({
  record: recordNothing,
  flush: Effect.void,
  recordOwners: recordNoOwners,
});

const TelemetryEnvConfig = Config.all({
  // Studio's usage receiver (`infra/usage`); a build without it sends nothing.
  usageUrl: Config.String("T3CODE_USAGE_URL").pipe(Config.withDefault("")),
  // T3's own opt-out, still honoured: `false` sends nothing.
  enabled: Config.Boolean("T3CODE_TELEMETRY_ENABLED").pipe(Config.withDefault(true)),
  flushBatchSize: Config.Number("T3CODE_TELEMETRY_FLUSH_BATCH_SIZE").pipe(
    Config.withDefault(MAX_BATCH_SIZE),
  ),
  maxBufferedEvents: Config.Number("T3CODE_TELEMETRY_MAX_BUFFERED_EVENTS").pipe(
    Config.withDefault(1_000),
  ),
  doNotTrack: Config.String("DO_NOT_TRACK").pipe(Config.withDefault("")),
  ci: Config.String("CI").pipe(Config.withDefault("")),
});

/** An environment flag set to anything but empty, `0` or `false`. */
const isSet = (value: string) => value.trim() !== "" && !/^(?:0|false)$/i.test(value.trim());

/**
 * Whether usage counts can be sent at all: the build names a receiver, and the machine has not opted
 * out (`DO_NOT_TRACK`, consoledonottrack.com, or T3's `T3CODE_TELEMETRY_ENABLED=false`) and is not a
 * CI run.
 */
const canSend = (config: Config.Success<typeof TelemetryEnvConfig>) =>
  config.enabled && config.usageUrl !== "" && !isSet(config.doNotTrack) && !isSet(config.ci);

/**
 * The random id this install's usage counts go under (`anonymous-id` in the state directory, the
 * file T3's analytics also keeps), made on first use, and the one thing a deletion names. It is
 * never derived from an account. Null when it cannot be read or made, and then nothing is sent.
 */
export const getInstallId = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const { anonymousIdPath } = yield* ServerConfig.ServerConfig;
  const existing = yield* fileSystem.readFileString(anonymousIdPath).pipe(
    Effect.asSome,
    Effect.catchTags({
      PlatformError: (cause) =>
        cause.reason._tag === "NotFound"
          ? Effect.succeed(Option.none<string>())
          : Effect.fail(cause),
    }),
  );
  if (Option.isSome(existing)) return existing.value;
  const installId = yield* SecureRandom.SecureRandom.pipe(
    Effect.flatMap((crypto) => crypto.uuidV4()),
  );
  yield* writeFileStringAtomically({ filePath: anonymousIdPath, contents: installId });
  return installId;
}).pipe(
  Effect.tapCause((cause) =>
    Effect.logWarning("Could not read or make the usage install id", cause),
  ),
  Effect.orElseSucceed(() => null),
);

/** Whether this build can send usage counts on this machine: what Settings' switch shows for. */
export const usageDataAvailable = Effect.map(TelemetryEnvConfig, canSend);

/** The id this machine's usage counts go under, for a problem report to name; null when none are sent. */
export const usageId = Effect.flatMap(usageDataAvailable, (available) =>
  available ? getInstallId : Effect.succeed(null),
);

/** Sends whatever it is given to Studio's receiver; `layer` puts the event list in front of it. */
const make = Effect.gen(function* () {
  const telemetryConfig = yield* TelemetryEnvConfig;
  const version = yield* appVersion;
  // A managed policy can switch usage counts off, never on.
  const policy = yield* Effect.serviceOption(ManagedPolicy.ManagedPolicy);
  const policyDenies =
    Option.isSome(policy) && ManagedPolicy.deniedBy(policy.value, "telemetry") !== undefined;
  if (!canSend(telemetryConfig) || policyDenies) return sendNothing;
  const install = yield* getInstallId;
  if (install === null) return sendNothing;
  const httpClient = yield* HttpClient.HttpClient;
  const serverConfig = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Read on each event, so turning the setting off in Settings stops events at once.
  const settings = yield* Effect.serviceOption(ServerSettings.ServerSettingsService);
  const crypto = yield* SecureRandom.SecureRandom;
  // A deletion the receiver has not taken yet, kept beside the install id so a restart still owes it.
  const forgetOwedPath = path.join(path.dirname(serverConfig.anonymousIdPath), "usage-forget-owed");
  const forgetOwed = yield* Ref.make(
    yield* fileSystem.exists(forgetOwedPath).pipe(Effect.orElseSucceed(() => false)),
  );
  const forgetRetryAt = yield* Ref.make(0);
  const bufferRef = yield* Ref.make<ReadonlyArray<BufferedAnalyticsEvent>>([]);
  const batchSize = Math.max(
    1,
    Math.min(MAX_BATCH_SIZE, Math.trunc(telemetryConfig.flushBatchSize)),
  );
  // The background flush and the shutdown flush must not send the same batch at once.
  const flushLock = yield* Semaphore.make(1);
  const hostPlatform = yield* HostProcess.Platform;
  const hostArchitecture = yield* HostProcess.Architecture;

  const enqueueBufferedEvent = (uuid: string, event: string, properties?: Properties) =>
    Effect.flatMap(DateTime.now, (now) =>
      Ref.modify(bufferRef, (current) => {
        const appended = [
          ...current,
          {
            uuid,
            event,
            ...(properties ? { properties } : {}),
            capturedAt: DateTime.formatIso(now),
          } satisfies BufferedAnalyticsEvent,
        ];

        const next =
          appended.length > telemetryConfig.maxBufferedEvents
            ? appended.slice(appended.length - telemetryConfig.maxBufferedEvents)
            : appended;

        return [
          {
            size: next.length,
            dropped: next.length !== appended.length,
          } as const,
          next,
        ] as const;
      }),
    );

  const post = (route: string, body: unknown) =>
    HttpClientRequest.post(`${telemetryConfig.usageUrl}${route}`).pipe(
      HttpClientRequest.bodyJson(body),
      Effect.flatMap(httpClient.execute),
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.timeout(SEND_TIMEOUT),
    );

  // Schema 1 of the receiver's contract (`infra/usage/src/events.mjs`).
  const sendBatch = (events: ReadonlyArray<BufferedAnalyticsEvent>) =>
    post("/v1/events", {
      schema: 1,
      install,
      version,
      platform: hostPlatform,
      arch: hostArchitecture,
      mode: serverConfig.mode,
      events: events.map((event) => ({
        id: event.uuid,
        event: event.event,
        at: event.capturedAt,
        ...(event.properties ? { properties: event.properties } : {}),
      })),
    });

  const flush: AnalyticsService["Service"]["flush"] = Effect.gen(function* () {
    // Nothing goes out while a deletion is owed: it would delete it too.
    if (yield* Ref.get(forgetOwed)) return;
    const events = yield* Ref.getAndSet(bufferRef, []);
    for (let start = 0; start < events.length; start += batchSize) {
      if (
        Result.isFailure(yield* Effect.result(sendBatch(events.slice(start, start + batchSize))))
      ) {
        yield* Effect.logDebug("Stopped flushing usage data after a failed send");
        return;
      }
    }
  }).pipe(flushLock.withPermit);

  // Drops what is waiting and owes the receiver a deletion of everything sent under the install id.
  const owe = Effect.gen(function* () {
    yield* Ref.set(bufferRef, []);
    yield* Ref.set(forgetOwed, true);
    yield* fileSystem.writeFileString(forgetOwedPath, install).pipe(Effect.ignore);
  }).pipe(flushLock.withPermit);

  const forgetWhenOwed = Effect.gen(function* () {
    if (!(yield* Ref.get(forgetOwed))) return;
    if ((yield* Clock.currentTimeMillis) < (yield* Ref.get(forgetRetryAt))) return;
    const sent = yield* Effect.result(post("/v1/forget", { install }));
    if (Result.isSuccess(sent)) {
      yield* Ref.set(forgetOwed, false);
      yield* Ref.set(forgetRetryAt, 0);
      yield* fileSystem.remove(forgetOwedPath).pipe(Effect.ignore);
      return;
    }
    yield* Ref.set(forgetRetryAt, (yield* Clock.currentTimeMillis) + FORGET_RETRY_DELAY_MS);
    yield* Effect.logDebug("Failed to ask for usage data to be deleted; will retry", sent.failure);
  }).pipe(flushLock.withPermit);

  const record: AnalyticsService["Service"]["record"] = Effect.fn("AnalyticsService.record")(
    function* (event, properties) {
      if (Option.isSome(settings)) {
        // Nothing counted before the person was told is sent, nor anything after their no.
        const sharing = yield* settings.value.getSettings.pipe(
          Effect.map((current) => current.shareUsageData && current.usageDataAnswered),
          Effect.orElseSucceed(() => false),
        );
        if (!sharing) return;
      }

      // Telemetry is best effort: an event without a uuid is not sent. The
      // Node implementation throws (a defect) rather than failing, so catch both.
      const uuid = yield* Effect.exit(crypto.uuidV7());
      if (Exit.isFailure(uuid)) return;

      const enqueueResult = yield* enqueueBufferedEvent(uuid.value, event, properties);
      if (enqueueResult.dropped) {
        yield* Effect.logDebug("analytics buffer full; dropping oldest event", {
          size: enqueueResult.size,
          event,
        });
      }
    },
  );

  // Turning sharing off after saying yes owes a deletion of what was sent. A no before any yes owes
  // nothing, and contacts nobody; turning it on again owes nothing either.
  if (Option.isSome(settings)) {
    const consenting = (current: { shareUsageData: boolean; usageDataAnswered: boolean }) =>
      current.shareUsageData && current.usageDataAnswered;
    const shared = yield* Ref.make(
      yield* settings.value.getSettings.pipe(
        Effect.map(consenting),
        Effect.orElseSucceed(() => false),
      ),
    );
    yield* settings.value.streamChanges.pipe(
      Stream.runForEach((next) =>
        Ref.getAndSet(shared, consenting(next)).pipe(
          Effect.flatMap((was) => (was && !next.shareUsageData ? owe : Effect.void)),
        ),
      ),
      Effect.forkScoped,
    );
  }

  yield* Effect.sleep(STARTUP_FLUSH_DELAY).pipe(
    Effect.andThen(flush),
    Effect.andThen(Effect.forever(Effect.sleep(DAILY_FLUSH_INTERVAL).pipe(Effect.andThen(flush)))),
    Effect.forkScoped,
  );

  yield* Effect.forever(
    Effect.sleep(FORGET_CHECK_INTERVAL).pipe(Effect.andThen(forgetWhenOwed)),
  ).pipe(Effect.forkScoped);

  yield* Effect.addFinalizer(() => forgetWhenOwed.pipe(Effect.andThen(flush)));

  return AnalyticsService.of({ record, flush, recordOwners: recordNoOwners });
});

/** Sends any event it is given; for the sender's own tests. */
export const layerSender = Layer.effect(AnalyticsService, make);

/** What the server provides as `AnalyticsService`: Studio's listed events only. */
export const layer = Layer.effect(AnalyticsService, Effect.map(make, listedOnly));
