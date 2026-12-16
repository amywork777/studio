export interface NativeAcknowledgment {
  document_id: string;
  revision: number;
  text: string;
}
export interface ParameterReconciliation {
  parameters: { name: string; expression: string }[];
}

/** The native host checks the revision and applies the whole batch in one control request. */
export async function reconcileNative(
  request: <T>(method: string, params: Record<string, unknown>) => Promise<T>,
  baseline: NativeAcknowledgment,
  changes: ParameterReconciliation,
): Promise<NativeAcknowledgment | null> {
  const document = JSON.parse(baseline.text) as {
    params?: { name: string; expr: string }[];
  };
  const current = new Map(document.params?.map((param) => [param.name, param.expr]));
  const parameters = changes.parameters.filter(
    (param) => current.has(param.name) && current.get(param.name) !== param.expression,
  );
  if (!parameters.length) return baseline;
  const result = await request<{ applied: boolean } & Partial<NativeAcknowledgment>>(
    "document.parameters.reconcile",
    { document_id: baseline.document_id, revision: baseline.revision, parameters },
  );
  if (!result.applied) return null;
  if (
    typeof result.text !== "string" ||
    typeof result.revision !== "number" ||
    result.document_id !== baseline.document_id
  )
    throw new Error("Native parameter acknowledgment is incomplete.");
  return { document_id: result.document_id, revision: result.revision, text: result.text };
}
