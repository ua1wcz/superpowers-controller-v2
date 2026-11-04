import test from "node:test";
import assert from "node:assert/strict";
import { stateKey, initialState, isState, applyReport, transitionAllowed, sessionDirectory } from "../lib/state.js";

test("stateKey encodes directory", () => {
  assert.equal(stateKey("/a/b c"), "state/%2Fa%2Fb%20c");
});
test("initialState starts at reproduce with empty evidence", () => {
  const s = initialState("bugfix");
  assert.equal(s.workflow, "bugfix");
  assert.equal(s.node, "reproduce");
  assert.deepEqual(s.evidence, {});
});
test("transitionAllowed only for the current node being completed", () => {
  const s = initialState("bugfix");
  assert.equal(transitionAllowed(s, "reproduce"), true);  // completing current node
  assert.equal(transitionAllowed(s, "fix"), false);       // not current
  assert.equal(transitionAllowed(s, "verify"), false);    // not current
});
test("applyReport advances node and stores evidence", () => {
  const s = applyReport(initialState("bugfix"), { node: "reproduce", evidence: { test: "x.test.js" } });
  assert.equal(s.node, "fix");
  assert.equal(s.evidence.reproduce.test, "x.test.js");
});
test("applyReport rejects non-adjacent node", () => {
  assert.throws(() => applyReport(initialState("bugfix"), { node: "verify", evidence: {} }));
});
test("isState validates shape", () => {
  assert.equal(isState(initialState("bugfix")), true);
  assert.equal(isState({ workflow: "nope", node: "fix", evidence: {} }), false);
});
test("sessionDirectory prefers nested location.directory", () => {
  assert.equal(sessionDirectory({ id: "s1", location: { directory: "/proj" } }), "/proj");
  assert.equal(sessionDirectory({ id: "s2", directory: "/top" }), "/top");
  assert.equal(sessionDirectory({ id: "s3", worktree: "/wt" }), "/wt");
  assert.equal(sessionDirectory(null), undefined);
});
