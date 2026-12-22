import { EnvironmentId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

type Read = AsyncResult.AsyncResult<unknown, unknown>;

const { listings, files } = await vi.hoisted(async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const family = () =>
    Atom.family((_key: string) => Atom.make<Read>(AsyncResult.initial(true)).pipe(Atom.keepAlive));
  return { listings: family(), files: family() };
});

vi.mock("~/state/projects", () => ({
  projectEnvironment: {
    listEntries: (target: { input: { cwd: string } }) => listings(target.input.cwd),
    readFile: (target: { input: { cwd: string; relativePath: string } }) =>
      files(`${target.input.cwd}/${target.input.relativePath}`),
  },
}));

const { checksFamily } = await import("./useProjectChecks");

const STUDIES = ["studies/a/result.json", "studies/b/result.json", "studies/c/result.json"];
const answer = (summary: string) =>
  AsyncResult.success({
    contents: JSON.stringify({
      path: "/work/bracket.step",
      measurements: {},
      findings: [{ severity: "warning", summary }],
    }),
    truncated: false,
  });

/** A project's checks on screen, with how many times they changed. Each test has its own folder. */
function shown(root: string) {
  const registry = AtomRegistry.make();
  const atom = checksFamily(
    JSON.stringify({ environmentId: EnvironmentId.make("env"), folders: [root] }),
  );
  let changes = 0;
  registry.subscribe(atom, () => (changes += 1), { immediate: false });
  registry.get(atom);
  const list = () =>
    registry.set(
      listings(root),
      AsyncResult.success({ entries: STUDIES.map((path) => ({ path, kind: "file" })) }),
    );
  const file = (path: string) => files(`${root}/${path}`);
  return {
    registry,
    list,
    file,
    changes: () => changes,
    summaries: () =>
      registry.get(atom)[0]!.results.flatMap((result) => result.issues.map((each) => each.summary)),
  };
}

describe("checksFamily", () => {
  it("changes once for a folder's results, however many files they are in", () => {
    const view = shown("/first");
    view.list();
    const listed = view.changes();
    for (const path of STUDIES.slice(0, 2)) view.registry.set(view.file(path), answer(path));
    expect(view.changes()).toBe(listed);
    view.registry.set(view.file(STUDIES[2]!), answer(STUDIES[2]!));
    expect(view.changes()).toBe(listed + 1);
    expect(view.summaries()).toEqual(STUDIES);
  });

  it("keeps the results shown while they are read again, and changes only for a new answer", () => {
    const view = shown("/again");
    view.list();
    for (const path of STUDIES) view.registry.set(view.file(path), answer(path));
    const before = view.changes();
    const readAgain = (path: string, summary: string) => {
      view.registry.set(view.file(path), AsyncResult.waiting(view.registry.get(view.file(path))));
      expect(view.summaries()).toEqual(STUDIES);
      view.registry.set(view.file(path), answer(summary));
    };
    for (const path of STUDIES) readAgain(path, path);
    expect(view.changes()).toBe(before);
    readAgain(STUDIES[0]!, "thinner");
    expect(view.changes()).toBe(before + 1);
    expect(view.summaries()).toEqual(["thinner", ...STUDIES.slice(1)]);
  });

  it("shows the other results when one cannot be read", () => {
    const view = shown("/failed");
    view.list();
    view.registry.set(view.file(STUDIES[0]!), AsyncResult.failure(Cause.fail("gone")));
    for (const path of STUDIES.slice(1)) view.registry.set(view.file(path), answer(path));
    expect(view.summaries()).toEqual(STUDIES.slice(1));
  });
});
