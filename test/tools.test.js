import test from "node:test";
import assert from "node:assert/strict";
import { spStart, spReport, spStatus, spCancel, spBoard, registerTools } from "../lib/tools.js";

function mockCtx() {
  const store = new Map();
  return {
    storage: {
      get: async (k) => store.get(k),
      set: async (k, v) => store.set(k, v),
      remove: async (k) => store.delete(k),
    },
  };
}

const dir = { directory: "/proj" };

test("spStart then spReport then spStatus", async () => {
  const ctx = mockCtx();
  const start = spStart(ctx);
  assert.equal((await start.execute({ workflow: "bugfix" }, dir)).content.includes("reproduce"), true);

  const report = spReport(ctx);
  const r = await report.execute({ node: "reproduce", evidence: { test: "t.test.js" } }, dir);
  assert.equal(r.content.includes("fix"), true);

  const status = spStatus(ctx);
  assert.equal((await status.execute({}, dir)).content.includes("fix"), true);
});
test("spReport rejects skip", async () => {
  const ctx2 = mockCtx();
  await spStart(ctx2).execute({ workflow: "bugfix" }, dir);
  await assert.rejects(() => spReport(ctx2).execute({ node: "verify", evidence: {} }, dir));
});
test("spCancel clears state", async () => {
  const ctx3 = mockCtx();
  await spStart(ctx3).execute({ workflow: "bugfix" }, dir);
  await spCancel(ctx3).execute({}, dir);
  assert.equal((await spStatus(ctx3).execute({}, dir)).content.includes("no active workflow"), true);
});

test("registerTools adds sp_start/status/report/cancel/dispatch/board", async () => {
  const added = [];
  const ctx = {
    storage: { get: async () => null, set: async () => {}, remove: async () => {} },
    session: { create: async () => ({ id: "c" }), prompt: async () => {}, wait: async () => {}, context: async () => [], remove: async () => {} },
    tool: { transform: async (fn) => fn({ add: (t) => added.push(t) }) },
  };
  await registerTools(ctx);
  const names = added.map((t) => t.name).sort();
  assert.deepEqual(names, ["sp_board", "sp_cancel", "sp_dispatch", "sp_report", "sp_start", "sp_status"]);
});

test("spStatus renders board by default, JSON when navigation is none", async () => {
  const ctxBoard = mockCtx();
  await spStart(ctxBoard).execute({ workflow: "bugfix" }, dir);
  const boardOut = await spStatus(ctxBoard).execute({}, dir);
  assert.ok(boardOut.content.includes("superpowers board"), "default board rendering");
  assert.ok(boardOut.content.includes("current"), "board marks current node");

  const ctxNone = mockCtx();
  ctxNone.options = { navigation: "none" };
  await spStart(ctxNone).execute({ workflow: "bugfix" }, dir);
  const jsonOut = await spStatus(ctxNone).execute({}, dir);
  assert.ok(jsonOut.content.includes('"workflow"'), "none mode returns JSON summary");
  assert.ok(jsonOut.content.includes('"reproduce"'), "none mode includes node");
});

test("spBoard always renders the board, and shows no-workflow when empty", async () => {
  const ctx = mockCtx();
  assert.equal((await spBoard(ctx).execute({}, dir)).content, "no active workflow");
  await spStart(ctx).execute({ workflow: "feature" }, dir);
  const out = await spBoard(ctx).execute({}, dir);
  assert.ok(out.content.includes("superpowers board"));
  assert.ok(out.content.includes("feature"));
});
