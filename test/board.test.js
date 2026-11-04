import test from "node:test";
import assert from "node:assert/strict";
import { nodeStatus, renderBoard } from "../lib/board.js";
import { initialState, applyReport } from "../lib/state.js";

test("nodeStatus labels done/current/pending", () => {
  const s = initialState("bugfix"); // reproduce
  assert.equal(nodeStatus(s, "reproduce"), "current");
  assert.equal(nodeStatus(s, "fix"), "pending");
  assert.equal(nodeStatus(s, "review"), "pending");

  const fixing = applyReport(s, { node: "reproduce", evidence: { test: "t.test.js" } });
  assert.equal(nodeStatus(fixing, "reproduce"), "done");
  assert.equal(nodeStatus(fixing, "fix"), "current");
  assert.equal(nodeStatus(fixing, "verify"), "pending");
});

test("renderBoard renders no-workflow message when state is null", () => {
  assert.equal(renderBoard(null), "no active workflow");
});

test("renderBoard lists nodes with status and progress for bugfix", () => {
  const s = initialState("bugfix");
  const fixing = applyReport(s, { node: "reproduce", evidence: { test: "t.test.js" } }); // fix current
  const out = renderBoard(fixing);

  assert.ok(out.includes("bugfix"), "mentions workflow");
  assert.ok(out.includes("reproduce"), "lists reproduce");
  assert.ok(out.includes("fix"), "lists fix");
  assert.ok(out.includes("review"), "lists review");
  assert.ok(out.includes("done"), "has a done marker");
  assert.ok(out.includes("current"), "has a current marker");
  assert.ok(out.includes("pending"), "has pending markers");
  assert.ok(out.includes("2/5"), "shows progress count 2/5");
});

test("renderBoard includes completed evidence behind a details block", () => {
  const s = initialState("bugfix");
  const fixing = applyReport(s, { node: "reproduce", evidence: { test: "t.test.js", verdict: "fails" } }); // fix current
  const out = renderBoard(fixing);
  assert.ok(out.includes("<details"), "uses a details block");
  assert.ok(out.includes("reproduce"), "details references the completed node");
});

test("renderBoard covers all workflows", () => {
  for (const wf of ["bugfix", "feature", "qa-slice"]) {
    const out = renderBoard(initialState(wf));
    assert.ok(out.includes(wf), `board for ${wf}`);
    assert.ok(out.includes("current"), `board ${wf} marks current`);
  }
});
