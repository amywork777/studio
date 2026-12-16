import type { NativeBindings } from "./projection";

/** Canonical source intent is retained in bindings even if a prior native reconciliation was skipped. */
export function sourceParameters(
  params: readonly { id: string; value: number }[],
  bindings: NativeBindings,
) {
  const literals = new Map(params.map((param) => [param.id, param.value]));
  const parameters: { name: string; expression: string }[] = [];
  for (const [name, binding] of Object.entries(bindings.parameters)) {
    if (binding.expression !== undefined) {
      parameters.push({ name, expression: binding.expression });
    } else if (binding.literal && !binding.row && !binding.input) {
      const value = literals.get(binding.literal);
      if (value !== undefined && Number.isFinite(value))
        parameters.push({ name, expression: String(value) });
    }
  }
  return parameters;
}
