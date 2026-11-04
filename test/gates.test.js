import test from "node:test";
import assert from "node:assert/strict";
import { isTestPath, isDocPath, isCommitPush, isFileWrite, computeGate } from "../lib/gates.js";
import { initialState, applyReport } from "../lib/state.js";

const repro = initialState("bugfix");                                    // reproduce
const fixing = applyReport(repro, { node: "reproduce", evidence: {} });  // fix
const verify = applyReport(fixing, { node: "fix", evidence: {} });       // verify
const reviewing = applyReport(verify, { node: "verify", evidence: {} }); // review
const finished = applyReport(reviewing, { node: "review", evidence: {} }); // finish

test("no active state never blocks", () => {
  assert.deepEqual(computeGate(null, "edit", ["src/x.js"]), { deny: false, message: "" });
});
test("reproduce blocks non-test edit, allows test edit", () => {
  assert.equal(computeGate(repro, "edit", ["src/x.js"]).deny, true);
  assert.equal(computeGate(repro, "edit", ["tests/test_x.py"]).deny, false);
  assert.equal(computeGate(repro, "edit", ["spec/x_test.rb"]).deny, false);
  assert.equal(computeGate(repro, "edit", ["__tests__/x.test.js"]).deny, false);
});
test("fix allows edits", () => {
  assert.equal(computeGate(fixing, "edit", ["src/x.js"]).deny, false);
});
test("verify/review/finish block edits", () => {
  assert.equal(computeGate(reviewing, "edit", ["src/x.js"]).deny, true);
});
test("review blocks git commit/push via shell", () => {
  assert.equal(computeGate(reviewing, "shell", ["git commit -m x"]).deny, true);
  assert.equal(computeGate(reviewing, "shell", ["git status"]).deny, false);
  assert.equal(computeGate(fixing, "shell", ["git push"]).deny, false); // only gated in review+
});
test("isTestPath / isCommitPush", () => {
  assert.equal(isTestPath("tests/test_x.py"), true);
  assert.equal(isTestPath("src/x.test.js"), true);
  assert.equal(isTestPath("src/x.js"), false);
  assert.equal(isCommitPush("git commit -m x"), true);
  assert.equal(isCommitPush("git status"), false);
});

test("computeGate handles string resources (shell command string)", () => {
  assert.equal(computeGate(reviewing, "shell", "git commit -m x").deny, true);
  assert.equal(computeGate(reviewing, "shell", "git status").deny, false);
  assert.equal(computeGate(repro, "edit", "src/x.js").deny, true);
});

test("finish node allows edits and commit/push", () => {
  assert.equal(computeGate(finished, "edit", ["src/x.js"]).deny, false);
  assert.equal(computeGate(finished, "shell", ["git commit -m x"]).deny, false);
});

test("reproduce blocks shell file-write redirect, allows test run", () => {
  assert.equal(computeGate(repro, "shell", ["printf 'x' > src/foo.js"]).deny, true);
  assert.equal(computeGate(repro, "shell", ["pytest tests/test_x.py"]).deny, false);
});

test("isFileWrite excludes stderr redirect and /dev/null", () => {
  assert.equal(isFileWrite("cmd 2>&1"), false);
  assert.equal(isFileWrite("cmd 2>/dev/null"), false);
  assert.equal(isFileWrite("printf 'x' > src/foo.js"), true);
  assert.equal(isFileWrite("echo 'x' >> log.txt"), true);
});

const fsSpec = initialState("feature");                                            // spec
const fsPlan = applyReport(fsSpec, { node: "spec", evidence: {} });               // plan
const fsImplement = applyReport(fsPlan, { node: "plan", evidence: {} });          // implement

test("feature spec allows doc edit, blocks code edit", () => {
  assert.equal(computeGate(fsSpec, "edit", ["spec.md"]).deny, false);
  assert.equal(computeGate(fsSpec, "edit", ["src/x.js"]).deny, true);
});
test("feature implement allows code edit", () => {
  assert.equal(computeGate(fsImplement, "edit", ["src/x.js"]).deny, false);
});
test("isDocPath", () => {
  assert.equal(isDocPath("spec.md"), true);
  assert.equal(isDocPath("docs/plan.md"), true);
  assert.equal(isDocPath("src/x.js"), false);
});

const qaTest = initialState("qa-slice");                                              // test
const qaVerify = applyReport(qaTest, { node: "test", evidence: {} });                // verify
const qaEvidence = applyReport(qaVerify, { node: "verify", evidence: {} });          // evidence

test("qa-slice test node allows test edit, blocks code edit", () => {
  assert.equal(computeGate(qaTest, "edit", ["tests/test_x.py"]).deny, false);
  assert.equal(computeGate(qaTest, "edit", ["src/x.js"]).deny, true);
});
test("qa-slice evidence node allows doc edit, blocks code edit", () => {
  assert.equal(computeGate(qaEvidence, "edit", ["evidence.md"]).deny, false);
  assert.equal(computeGate(qaEvidence, "edit", ["src/x.js"]).deny, true);
});
