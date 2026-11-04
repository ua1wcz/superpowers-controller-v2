import test from "node:test";
import assert from "node:assert/strict";
import { BUGFIX, nodesOf } from "../lib/workflows.js";

test("nodesOf returns bugfix nodes in order", () => {
  assert.deepEqual(nodesOf("bugfix"), ["reproduce", "fix", "verify", "review", "finish"]);
});
test("nodesOf returns undefined for unknown workflow", () => {
  assert.equal(nodesOf("nope"), undefined);
});
test("nodesOf returns feature nodes in order", () => {
  assert.deepEqual(nodesOf("feature"), ["spec", "plan", "implement", "verify", "review", "finish"]);
});
test("nodesOf returns qa-slice nodes in order", () => {
  assert.deepEqual(nodesOf("qa-slice"), ["test", "verify", "evidence", "review", "deliver", "finish"]);
});
