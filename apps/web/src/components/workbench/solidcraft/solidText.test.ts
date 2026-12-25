import { expect, it } from "vite-plus/test";
import { geometryEdit, withScriptSolids } from "./solidText";

const script = JSON.stringify({
  features: [{ id: 1, type: "import", step: "ISO-10303-21;".repeat(1000) }],
});

it("sends the script's exact solid as a marker and puts it back on the other side", () => {
  const edited = JSON.stringify({
    features: [...JSON.parse(script).features, { id: 2, type: "fillet" }],
  });
  const sent = geometryEdit(edited, script);
  expect(sent.length).toBeLessThan(200);
  expect(withScriptSolids(sent, script)).toBe(edited);
});

it("keeps a solid the script did not make, and refuses a marker it cannot resolve", () => {
  const other = JSON.stringify({ features: [{ id: 1, step: "imported by hand" }] });
  expect(geometryEdit(other, script)).toBe(other);
  expect(() => withScriptSolids(geometryEdit(script, script), null)).toThrow(/Reload/);
});

it("leaves drawing sheets out of an edit to the model", () => {
  const edited = JSON.stringify({ features: [{ id: 1 }], drawings: [{ name: "Sheet 1" }] });
  expect(JSON.parse(geometryEdit(edited, null))).toEqual({ features: [{ id: 1 }] });
});
