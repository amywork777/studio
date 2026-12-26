import { expect, it } from "vite-plus/test";
import { failureReason } from "./failureReason";

it("says why in one line, a traceback by its last place and its last line", () => {
  expect(failureReason("runtime:Error: SolidCraft is\n not installed.")).toBe(
    "SolidCraft is not installed.",
  );
  expect(
    failureReason(
      'document:Traceback (most recent call last):\n  File "/app/tracer.py", line 2188, in trace\n    run()\n  File "C:\\demo\\arm.py", line 64\n    not python(\nSyntaxError: invalid syntax\n',
    ),
  ).toBe("arm.py, line 64: invalid syntax");
});
