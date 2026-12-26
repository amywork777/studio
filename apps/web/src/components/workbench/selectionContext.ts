import { viewContextOf, viewMessageOf } from "./viewMessage";

/** The pinned viewer sends portable references, not measured dimensions or revision IDs. */
export function selectionContext(text: string) {
  const view = viewMessageOf(text);
  if (view === null) return null;
  const context = viewContextOf(view.about);
  if (
    context.picks.length === 0 ||
    context.file === null ||
    !/\.(?:step|stp|xbf)"?$|^[0-9a-f-]{8,}$/i.test(context.file)
  )
    return null;
  const selections = context.picks.map((reference) => {
    const selector = reference.includes("#")
      ? reference.slice(reference.indexOf("#") + 1)
      : reference;
    const element = /(?:^|\/)([fev]):/.exec(selector)?.[1];
    const ordinal = /(?:^|\/)(face|edge|vertex) \d+$/.exec(selector)?.[1];
    const type = selector.includes(",")
      ? "selection-set"
      : element === "f"
        ? "face"
        : element === "e"
          ? "edge"
          : element === "v"
            ? "vertex"
            : (ordinal ?? (/:\d+:\d+-\d+:\d+$/.test(reference) ? "feature" : "body"));
    return { reference, id: selector, type, dimensions: null };
  });
  return {
    words: view.words,
    name: `CAD selection (${selections.length}).json`,
    payload: {
      schemaVersion: 1,
      kind: "studio-cad-selection",
      model: context.file,
      revision: null,
      selections,
      measurementStatus: "not supplied by viewer",
      instruction:
        "Resolve these references against the current model before editing; do not assume they still exist. Measure dimensions when needed.",
      viewerContext: view.about,
    },
  };
}
