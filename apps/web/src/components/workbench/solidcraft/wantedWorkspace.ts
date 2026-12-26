/** The mode picked over another view of a part, until SolidCraft shows that part and takes it. */
let wanted: { readonly path: string; readonly workspace: string } | null = null;

/** A part opens by its script or by the model that script writes, so only the name is compared. */
const partName = (path: string) =>
  path
    .split(/[\\/]/)
    .at(-1)
    ?.replace(/\.[^.]+$/, "");

export function wantWorkspace(path: string, workspace: string) {
  wanted = { path, workspace };
}

export function takeWantedWorkspace(shown: string | undefined): string | undefined {
  if (!wanted || !shown || partName(shown) !== partName(wanted.path)) return undefined;
  const { workspace } = wanted;
  wanted = null;
  return workspace;
}
