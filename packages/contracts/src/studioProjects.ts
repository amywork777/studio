import * as Schema from "effect/Schema";

import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { DraftingStandard, ProjectUnits } from "./studioDrawing.ts";

/**
 * What a hardware project is for, as its engineer sets it: every field is
 * free text but units, and an empty string is "not said yet".
 */
export const StudioProjectBrief = Schema.Struct({
  purpose: Schema.String,
  requirements: Schema.String,
  units: ProjectUnits,
  /** Whose rules its drawings follow; a project made before the setting reads as ISO. */
  standard: Schema.optionalKey(DraftingStandard),
  /** The tolerance its drawings state for every size without its own; unset is the standard's usual. */
  generalTolerance: Schema.optionalKey(Schema.String),
  material: Schema.String,
  process: Schema.String,
  quantity: Schema.String,
  links: Schema.String,
  notes: Schema.String,
});
export type StudioProjectBrief = typeof StudioProjectBrief.Type;

/**
 * A Studio project: named folders (each an ordinary project's workspace root) with one brief. A
 * thread in any of its folders works in all of them and reads the brief first; each project is a
 * folder of its own in Studio's projects folder.
 */
export const StudioProject = Schema.Struct({
  name: TrimmedNonEmptyString,
  /** The kind it started as (`part`, `product`, `board`, `robot`); null for none. */
  template: Schema.NullOr(Schema.String),
  brief: StudioProjectBrief,
  /** Absolute folder paths, in the order shown; new threads start in the first. */
  folders: Schema.Array(Schema.String),
  /** Each folder's git remote by path, where it has one: how a teammate gets a folder they lack. */
  remotes: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  createdAt: Schema.String,
});
export type StudioProject = typeof StudioProject.Type;

/** A project in Trash: kept whole until it is restored or deleted forever, with when it went. */
export const StudioTrashedProject = Schema.Struct({
  ...StudioProject.fields,
  trashedAt: Schema.String,
});
export type StudioTrashedProject = typeof StudioTrashedProject.Type;

/**
 * Where Studio keeps its projects: one folder per project (`<root>/<id>/`)
 * holding its `project.json` and a README, and each folder its own git
 * repository, so every change to a project is a commit and pushing that one
 * repository shares that one project.
 */
export const StudioProjectsListInput = Schema.Struct({});
export type StudioProjectsListInput = typeof StudioProjectsListInput.Type;

export const StudioProjectsListResult = Schema.Struct({
  /** The folder that holds the project folders, on the server's machine. */
  folder: Schema.String,
  /** Whether git is available, so each project is its own repository that Studio commits to. */
  git: Schema.Boolean,
  projects: Schema.Record(TrimmedNonEmptyString, StudioProject),
  /**
   * The projects in Trash (`<root>/.trash/<id>/`) by id: out of every list until restored. Absent
   * from a server older than Trash, which has none.
   */
  trashed: Schema.optionalKey(Schema.Record(TrimmedNonEmptyString, StudioTrashedProject)),
});
export type StudioProjectsListResult = typeof StudioProjectsListResult.Type;

export const StudioProjectsSaveInput = Schema.Struct({
  /** The project's id (its file name); null for a new project, which gets one from its name. */
  id: Schema.NullOr(TrimmedNonEmptyString),
  /** The project whole. A project is taken out through Trash (`StudioProjectsTrashInput`). */
  project: StudioProject,
  /**
   * How a new project came to be, for its usage count alone (never kept): made in New, folders
   * imported, a backup restored, a copy of an example, or a copy of a project. Unsaid is `new`.
   */
  origin: Schema.optional(Schema.Literals(["new", "imported", "restored", "sample", "copy"])),
});
export type StudioProjectOrigin = NonNullable<StudioProjectsSaveInput["origin"]>;
export type StudioProjectsSaveInput = typeof StudioProjectsSaveInput.Type;

export const StudioProjectsSaveResult = Schema.Struct({
  ...StudioProjectsListResult.fields,
  /** The id saved, or moved to or from Trash. */
  id: TrimmedNonEmptyString,
});
export type StudioProjectsSaveResult = typeof StudioProjectsSaveResult.Type;

/**
 * Trash, by id: `trash` moves a project there, `restore` brings it back under the same id, and
 * `purge` deletes its record there forever. None of them touches the project's work folders.
 */
export const StudioProjectsTrashInput = Schema.Struct({
  id: TrimmedNonEmptyString,
  action: Schema.Literals(["trash", "restore", "purge"]),
});
export type StudioProjectsTrashInput = typeof StudioProjectsTrashInput.Type;

/** Reading the projects folder, or writing or removing a project, failed. */
export class StudioProjectsError extends Schema.TaggedError<StudioProjectsError>()(
  "StudioProjectsError",
  {
    /**
     * `invalid-id`: the id is not one folder name, or a trash or purge named no project there (a
     * restore: none in Trash, or one already under that id). `in-trash`: a save named a project
     * in Trash. `remove`: Trash's record could not be deleted.
     */
    failure: Schema.Literals(["read", "write", "remove", "invalid-id", "in-trash"]),
    /** The projects folder. */
    folder: Schema.String,
    id: Schema.optional(Schema.String),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    switch (this.failure) {
      case "read":
        return `Could not read the projects in ${this.folder}.`;
      case "write":
        return `Could not save the project "${this.id ?? ""}" in ${this.folder}.`;
      case "remove":
        return `Could not delete the project "${this.id ?? ""}" from Trash in ${this.folder}.`;
      case "invalid-id":
        return "That project id is not a folder name Studio can use.";
      case "in-trash":
        return `The project "${this.id ?? ""}" is in Trash. Restore it to change it.`;
    }
  }
}

/**
 * Sends one work folder to its private online copy, every Version with it. `repository` is the
 * `owner/name` of that copy: made when the folder has none, and refused when the folder already
 * goes somewhere else.
 */
export const StudioSyncSendInput = Schema.Struct({
  cwd: TrimmedNonEmptyString,
  repository: TrimmedNonEmptyString,
});
export type StudioSyncSendInput = typeof StudioSyncSendInput.Type;

export const StudioSyncSendResult = Schema.Struct({
  repository: TrimmedNonEmptyString,
  /** False when the online copy already had everything, so nothing went. */
  sent: Schema.Boolean,
});
export type StudioSyncSendResult = typeof StudioSyncSendResult.Type;

/**
 * Brings a backup back as a new folder in the projects folder: `repository` is the `owner/name` of
 * an online copy, and `folder` the folder a backup went into, or a folder above it. `name` names
 * the new folder.
 */
export const StudioSyncRestoreInput = Schema.Struct({
  name: TrimmedNonEmptyString,
  source: Schema.Union([
    Schema.Struct({ kind: Schema.Literal("github"), repository: TrimmedNonEmptyString }),
    Schema.Struct({ kind: Schema.Literal("folder"), folder: TrimmedNonEmptyString }),
  ]),
});
export type StudioSyncRestoreInput = typeof StudioSyncRestoreInput.Type;

/** Where a backup keeps the project's brief, with forward slashes: Back up writes it, Restore reads it. */
export const STUDIO_BACKUP_BRIEF_FILE = ".studio/brief.json";

export const StudioSyncRestoreResult = Schema.Struct({
  folder: TrimmedNonEmptyString,
  /** The brief the backup kept; null for a backup made before briefs came along. */
  brief: Schema.NullOr(StudioProjectBrief),
});
export type StudioSyncRestoreResult = typeof StudioSyncRestoreResult.Type;

export const StudioSyncStatusInput = Schema.Struct({ cwd: TrimmedNonEmptyString });
export type StudioSyncStatusInput = typeof StudioSyncStatusInput.Type;

export const StudioSyncStatusResult = Schema.Struct({
  /** The online copy Studio made for this folder, if it made one. */
  repository: Schema.NullOr(TrimmedNonEmptyString),
  /** Whether the online copy holds everything here. Out of reach counts as not. */
  synced: Schema.Boolean,
});
export type StudioSyncStatusResult = typeof StudioSyncStatusResult.Type;

/** The code a person enters at GitHub, and how often and how long to check for it. */
export const StudioGitHubSignInStartResult = Schema.Struct({
  /** GitHub's handle on this sign-in, passed back with each check. */
  deviceCode: TrimmedNonEmptyString,
  userCode: TrimmedNonEmptyString,
  verificationUri: TrimmedNonEmptyString,
  intervalSeconds: Schema.Number,
  expiresInSeconds: Schema.Number,
});
export type StudioGitHubSignInStartResult = typeof StudioGitHubSignInStartResult.Type;

export const StudioGitHubSignInCheckInput = Schema.Struct({ deviceCode: TrimmedNonEmptyString });
export type StudioGitHubSignInCheckInput = typeof StudioGitHubSignInCheckInput.Type;

/** `slow-down` is GitHub asking for longer between checks. The token never reaches a client. */
export const StudioGitHubSignInCheckResult = Schema.Struct({
  state: Schema.Literals(["waiting", "slow-down", "signed-in", "expired", "denied"]),
});
export type StudioGitHubSignInCheckResult = typeof StudioGitHubSignInCheckResult.Type;

/** A sign-in stopped. The message is shown to the person as it is. */
export class StudioGitHubSignInError extends Schema.TaggedError<StudioGitHubSignInError>()(
  "StudioGitHubSignInError",
  { message: Schema.String },
) {}

/** A send or a receive stopped. The message is shown to the person as it is. */
export class StudioSyncError extends Schema.TaggedError<StudioSyncError>()("StudioSyncError", {
  /**
   * `no-history`: no Versions. `other-copy`: it goes elsewhere. `too-large`, `too-large-version`: a
   * file in the project or a Version is over the limit. `make-copy`: no online copy made. `sign-in`:
   * no or refused credential. `changed-elsewhere`: the online copy moved. `prepare`: local git failed.
   * `send`, `receive`: transfer failed. `no-copy`: no `owner/name`. `no-backup`: no project with Versions.
   */
  failure: Schema.Literals([
    "no-history",
    "other-copy",
    "too-large",
    "too-large-version",
    "make-copy",
    "sign-in",
    "changed-elsewhere",
    "prepare",
    "send",
    "receive",
    "no-copy",
    "no-backup",
  ]),
  /** The work folder. */
  cwd: Schema.String,
  /** The file over the limit, as a path in the project. */
  file: Schema.optional(Schema.String),
  bytes: Schema.optional(Schema.Number),
  limitBytes: Schema.optional(Schema.Number),
  exitCode: Schema.optional(Schema.Number),
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    const size = (bytes: number | undefined) => `${((bytes ?? 0) / (1024 * 1024)).toFixed(1)} MB`;
    switch (this.failure) {
      case "no-history":
        return "This folder has no Versions to send yet.";
      case "other-copy":
        return "This folder already syncs somewhere else, so Studio leaves it alone.";
      case "too-large":
        return `${this.file ?? "A file"} is ${size(this.bytes)}. One file can be at most ${size(this.limitBytes)}, so nothing was sent.`;
      case "too-large-version":
        return `An earlier Version holds ${this.file ?? "a file"} at ${size(this.bytes)}. One file can be at most ${size(this.limitBytes)}, so nothing was sent.`;
      case "make-copy":
        return "The private copy could not be made.";
      case "sign-in":
        return "Sign in with GitHub first.";
      case "changed-elsewhere":
        return "The online copy has changes from somewhere else, so this project is Not synced. Nothing here was lost.";
      case "prepare":
        return "Studio could not get this project ready to send.";
      case "send":
        return "The project could not be sent, so it is Not synced. Nothing here was lost.";
      case "receive":
        return "Studio could not bring this project back. Check its name on GitHub.";
      case "no-copy":
        return "Enter the project as it reads on GitHub: account/name.";
      case "no-backup":
        return "Studio found no project there. Choose the project's own folder, inside the one the backup went into. For plain files, use Import.";
    }
  }
}

/** A project folder that keeps no history yet, to start one in as a new project's folder has. */
export const ProjectStartHistoryInput = Schema.Struct({
  cwd: TrimmedNonEmptyString,
  /** In a folder that has a history, keep what is in it now as a version with this message. */
  keep: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ProjectStartHistoryInput = typeof ProjectStartHistoryInput.Type;

export const ProjectStartHistoryResult = Schema.Struct({
  /** Why the first commit failed. The folder keeps a history either way. */
  commitError: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ProjectStartHistoryResult = typeof ProjectStartHistoryResult.Type;

/** A part's files the CAD tools write into a deliverables package, from its model as it is now. */
export const StudioDeliverablesExport = Schema.Struct({
  /** The part's file or its model's document id, in `cwd`, as a tab's Export names it. */
  source: TrimmedNonEmptyString,
  /** What it is called in the package: `servo_bracket`. */
  stem: TrimmedNonEmptyString,
  formats: Schema.Array(Schema.Literals(["step", "stl"])),
});
export type StudioDeliverablesExport = typeof StudioDeliverablesExport.Type;

/**
 * One action's package of what a project hands on (Overview, Export): a folder under `cwd`'s
 * `exports/`, and a zip of it beside it. Copies are files already in the project's
 * folders; the receipt is the checks as their runs saved them, and the server adds what it wrote.
 */
export const StudioDeliverablesInput = Schema.Struct({
  cwd: TrimmedNonEmptyString,
  /** The package's folder name, made safe by the server. */
  name: TrimmedNonEmptyString,
  exports: Schema.Array(StudioDeliverablesExport),
  copies: Schema.Array(
    Schema.Struct({
      /** One of the project's folders. */
      root: TrimmedNonEmptyString,
      /** The file, relative to `root`. */
      path: TrimmedNonEmptyString,
      /** Where it goes in the package: `drawings/servo_bracket_drawing.pdf`. */
      to: TrimmedNonEmptyString,
    }),
  ),
  /** The receipt's checks, in Markdown, ending before its list of files; null for no receipt. */
  receipt: Schema.NullOr(Schema.String),
  /** What the package has none of, each a line: "Build guide: none made yet". */
  missing: Schema.Array(Schema.String),
});
export type StudioDeliverablesInput = typeof StudioDeliverablesInput.Type;

export const StudioDeliverablesResult = Schema.Struct({
  /** The package's folder and its zip, as absolute paths. */
  folder: TrimmedNonEmptyString,
  zip: TrimmedNonEmptyString,
  /** The files in it, relative to the folder, the receipt among them. */
  files: Schema.Array(Schema.String),
  /** What could not go in, and why. */
  failed: Schema.Array(Schema.Struct({ file: Schema.String, reason: Schema.String })),
});
export type StudioDeliverablesResult = typeof StudioDeliverablesResult.Type;

export class StudioDeliverablesError extends Schema.TaggedError<StudioDeliverablesError>()(
  "StudioDeliverablesError",
  { message: Schema.String },
) {}

/**
 * Whether Studio may run a project's part scripts before the person opens them. One answer per
 * project on this server; none yet is restricted, and asks.
 */
export const StudioProjectTrustAnswer = Schema.Literals(["trusted", "restricted"]);
export type StudioProjectTrustAnswer = typeof StudioProjectTrustAnswer.Type;

export const StudioProjectTrustReadInput = Schema.Struct({
  projectIds: Schema.Array(ProjectId),
});
export type StudioProjectTrustReadInput = typeof StudioProjectTrustReadInput.Type;

export const StudioProjectTrustAnswerInput = Schema.Struct({
  projectIds: Schema.NonEmptyArray(ProjectId),
  answer: StudioProjectTrustAnswer,
});
export type StudioProjectTrustAnswerInput = typeof StudioProjectTrustAnswerInput.Type;

export const StudioProjectTrustResult = Schema.Struct({
  /** Only projects someone answered for. */
  answers: Schema.Record(ProjectId, StudioProjectTrustAnswer),
});
export type StudioProjectTrustResult = typeof StudioProjectTrustResult.Type;

/** Why getting parts ready early waits: on battery or saving power, or the computer is at work. */
export const StudioAheadPause = Schema.Literals(["battery", "busy"]);
export type StudioAheadPause = typeof StudioAheadPause.Type;

export const StudioAheadPauseResult = Schema.Struct({ pause: Schema.NullOr(StudioAheadPause) });
export type StudioAheadPauseResult = typeof StudioAheadPauseResult.Type;

export class StudioProjectTrustError extends Schema.TaggedError<StudioProjectTrustError>()(
  "StudioProjectTrustError",
  { cause: Schema.optional(Schema.Defect()) },
) {
  override get message(): string {
    return "Studio could not read or save which projects you trust.";
  }
}
