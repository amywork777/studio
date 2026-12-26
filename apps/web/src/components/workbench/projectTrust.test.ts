import { ProjectId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { trustOf } from "./projectTrust";

const [a, b] = [ProjectId.make("a"), ProjectId.make("b")];

it("trusts a project only when every folder in it is trusted", () => {
  expect(trustOf([a, b], { a: "trusted", b: "trusted" })).toBe("trusted");
  expect(trustOf([a, b], { a: "trusted" })).toBe("ask");
  expect(trustOf([a, b], { a: "trusted", b: "restricted" })).toBe("restricted");
  expect(trustOf([a, b], { b: "restricted" })).toBe("restricted");
  // A folder with no record can't be answered for.
  expect(trustOf([a, null], { a: "trusted" })).toBe("unknown");
  expect(trustOf([], {})).toBe("unknown");
});
