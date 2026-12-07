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
  // node table is preserved
  assert.ok(out.includes("| node | status |"), "keeps the node table");
  assert.ok(out.includes("| reproduce | ✅ done |"), "table marks reproduce done");
});

test("renderBoard renders compact one-line evidence (no full JSON)", () => {
  const s = initialState("bugfix");
  const fixing = applyReport(s, { node: "reproduce", evidence: { test: "t.test.js", verdict: "fails" } });
  const out = renderBoard(fixing);

  assert.ok(!out.includes("<details"), "no details block");
  assert.ok(!out.includes("```json"), "no pretty JSON block");
  assert.ok(out.includes("- reproduce: fails"), "one line with the verdict");
});

test("renderBoard compresses long evidence to at most 160 chars per node", () => {
  const s = initialState("bugfix");
  const long = "L".repeat(500);
  const fixing = applyReport(s, { node: "reproduce", evidence: { text: long } });
  const out = renderBoard(fixing);

  const line = out.split("\n").find((l) => l.startsWith("- reproduce: "));
  assert.ok(line, "evidence line present");
  const body = line.slice("- reproduce: ".length).split(" (отчёт:")[0];
  assert.ok(body.length <= 160, `summary length ${body.length} <= 160`);
  assert.ok(!out.includes(long), "full long text is not inlined");
});

test("renderBoard shows the report path when evidence carries one", () => {
  const s = initialState("bugfix");
  const fixing = applyReport(s, {
    node: "reproduce",
    evidence: { verdict: "fails", report: ".superpowers/reports/bugfix/reproduce-1.md" },
  });
  const out = renderBoard(fixing);
  assert.ok(out.includes("(отчёт: .superpowers/reports/bugfix/reproduce-1.md)"), "shows report path");
});

test("renderBoard does not crash on empty evidence", () => {
  const s = initialState("bugfix");
  const fixing = applyReport(s, { node: "reproduce", evidence: {} });
  const out = renderBoard(fixing);
  assert.ok(out.includes("- reproduce: {}"), "empty evidence renders as {}");
});

test("renderBoard covers all workflows", () => {
  for (const wf of ["bugfix", "feature", "qa-slice"]) {
    const out = renderBoard(initialState(wf));
    assert.ok(out.includes(wf), `board for ${wf}`);
    assert.ok(out.includes("current"), `board ${wf} marks current`);
  }
});

test("renderBoard collapses multi-line verdict into one compact line", () => {
  const s = initialState("bugfix");
  const fixing = applyReport(s, {
    node: "reproduce",
    evidence: { verdict: "line one\nline two\nline three" },
  });
  const out = renderBoard(fixing);

  const line = out.split("\n").find((l) => l.startsWith("- reproduce: "));
  assert.ok(line, "evidence line present");
  assert.ok(!line.includes("\n"), "no raw newline remains in the summary");
  assert.ok(line.includes("line one line two line three"), "newlines collapsed to spaces");
});

test("renderBoard does not treat the output field as a report path", () => {
  const s = initialState("bugfix");
  const fixing = applyReport(s, {
    node: "reproduce",
    evidence: { verdict: "fails", output: "some stdout result text\nhere" },
  });
  const out = renderBoard(fixing);

  assert.ok(!out.includes("отчёт:"), "output text is not shown as a report link");
});

test("renderBoard collapses newlines in a report path too", () => {
  const s = initialState("bugfix");
  const fixing = applyReport(s, {
    node: "reproduce",
    evidence: { verdict: "fails", report: ".superpowers/reports/bugfix/reproduce-1\n.md" },
  });
  const out = renderBoard(fixing);

  const line = out.split("\n").find((l) => l.startsWith("- reproduce: "));
  assert.ok(line, "evidence line present");
  assert.ok(!out.includes("reproduce-1\n.md"), "report path newline collapsed");
  assert.ok(out.includes("reproduce-1 .md"), "report path stays on one line");
});
