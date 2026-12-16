// Compare SolidCraft's own normalized exports. A revision also advances for structural
// edits, so a changed parameter alone is insufficient proof that the edit is safe.
interface Design {
  params?: { name: string; expr: string }[];
}

export function changedSize(before: string, after: string) {
  const original: Design = JSON.parse(before);
  const current: Design = JSON.parse(after);
  let change: { index: number; expression: string } | undefined;
  for (const [index, param] of (current.params ?? []).entries()) {
    const previous = original.params?.[index];
    if (!previous || previous.name !== param.name) return null;
    if (previous.expr === param.expr) continue;
    if (change) return null;
    const key = /^size_(\d+)$/.exec(param.name);
    if (!key) return null;
    change = { index: Number(key[1]), expression: param.expr };
    param.expr = previous.expr;
  }
  if (JSON.stringify(original) !== JSON.stringify(current)) return null;
  return change;
}
