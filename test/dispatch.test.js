import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, writeFileSync, rmSync, statSync, symlinkSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { dispatchNode, extractAssistantText, applyCap, spDispatch, DEFAULT_DISPATCH_MODEL, resolveMaxChars } from "../lib/dispatch.js";

function mockSessionCtx({
  contextResult,
  contextThrows = false,
  createThrows = false,
  switchModelThrows = false,
  parentModel = { providerID: "deepseek", id: "deepseek-v4-pro" },
} = {}) {
  const calls = [];
  const session = {
    create: async (input) => {
      calls.push(["create", input]);
      if (createThrows) throw new Error("create boom");
      return { id: "child-1", location: { directory: input?.location?.directory } };
    },
    switchAgent: async (input) => {
      calls.push(["switchAgent", input]);
    },
    switchModel: async (input) => {
      calls.push(["switchModel", input]);
      if (switchModelThrows) throw new Error("switch boom");
    },
    get: async (input) => {
      calls.push(["get", input]);
      return { model: parentModel };
    },
    prompt: async (input) => {
      calls.push(["prompt", input]);
      return { id: "m1", sessionID: input.sessionID, type: "user", payload: { text: input.text } };
    },
    wait: async (input) => {
      calls.push(["wait", input]);
    },
    context: async (input) => {
      calls.push(["context", input]);
      if (contextThrows) throw new Error("boom");
      return (
        contextResult ?? [
          { type: "user", text: "the task" },
          {
            type: "assistant",
            content: [
              { type: "reasoning", text: "thinking…" },
              { type: "text", text: "done-result" },
            ],
          },
        ]
      );
    },
    remove: async (input) => {
      calls.push(["remove", input]);
    },
  };
  const storage = {
    get: async () => null,
    set: async () => {},
    remove: async () => {},
  };
  return { session, storage, calls };
}

// chdir into a throwaway directory for the duration of the test, then restore.
function withTempDir(t, fn) {
  const dir = mkdtempSync(path.join(tmpdir(), "dispatch-cap-"));
  const prev = process.cwd();
  process.chdir(dir);
  t.after(() => {
    process.chdir(prev);
    rmSync(dir, { recursive: true, force: true });
  });
  return fn(dir);
}

test("extractAssistantText returns the last assistant text, skipping reasoning", () => {
  const messages = [
    { type: "user", text: "hi" },
    { type: "assistant", content: [{ type: "reasoning", text: "r" }, { type: "text", text: "first" }] },
    { type: "assistant", content: [{ type: "text", text: "second" }] },
  ];
  assert.equal(extractAssistantText(messages), "second");
});

test("extractAssistantText handles { data: [...] } wrapper and empty", () => {
  assert.equal(extractAssistantText({ data: [{ type: "assistant", content: [{ type: "text", text: "x" }] }] }), "x");
  assert.equal(extractAssistantText([]), "");
  assert.equal(extractAssistantText([{ type: "user", text: "no assistant" }]), "");
});

test("dispatchNode: create→switchModel(fallback)→prompt→wait→context→remove with explicit directory", async () => {
  const { session, calls } = mockSessionCtx();
  const result = await dispatchNode({ session }, "/proj", "do the thing");

  assert.equal(result, "done-result");
  assert.deepEqual(calls.map((c) => c[0]), ["create", "switchModel", "prompt", "wait", "context", "remove"]);

  const [, createInput] = calls[0];
  assert.equal(createInput.location.directory, "/proj");
  assert.deepEqual(calls[1], ["switchModel", { sessionID: "child-1", model: DEFAULT_DISPATCH_MODEL }]);

  const [, promptInput] = calls[2];
  assert.equal(promptInput.sessionID, "child-1");
  assert.equal(promptInput.text, "do the thing");

  assert.equal(calls[3][1].sessionID, "child-1");
  assert.equal(calls[4][1].sessionID, "child-1");
  assert.equal(calls[5][1].sessionID, "child-1");
});

test("dispatchNode: remove runs even when context throws, then rethrows", async () => {
  const { session, calls } = mockSessionCtx({ contextThrows: true });
  await assert.rejects(() => dispatchNode({ session }, "/proj", "x"));
  assert.equal(calls[calls.length - 1][0], "remove");
});

test("dispatchNode: with agent, switchAgent is called and switchModel is NOT", async () => {
  const { session, calls } = mockSessionCtx();
  const result = await dispatchNode({ session }, "/proj", "task", { agent: "sp-review" });

  assert.equal(result, "done-result");
  assert.deepEqual(calls.map((c) => c[0]), [
    "create", "switchAgent", "prompt", "wait", "context", "remove",
  ]);
  assert.deepEqual(calls[1], ["switchAgent", { sessionID: "child-1", agent: "sp-review" }]);
  assert.ok(!calls.some((c) => c[0] === "switchModel"), "switchModel must not run when an agent is set");
});

test("dispatchNode: with agent AND explicit model, both switchAgent and switchModel run", async () => {
  const { session, calls } = mockSessionCtx();
  const result = await dispatchNode({ session }, "/proj", "task", {
    agent: "sp-review",
    model: { providerID: "deepseek", id: "deepseek-v4-pro" },
  });

  assert.equal(result, "done-result");
  assert.deepEqual(calls.map((c) => c[0]), [
    "create", "switchAgent", "switchModel", "prompt", "wait", "context", "remove",
  ]);
  assert.deepEqual(calls[1], ["switchAgent", { sessionID: "child-1", agent: "sp-review" }]);
  assert.deepEqual(calls[2], ["switchModel", {
    sessionID: "child-1",
    model: { providerID: "deepseek", id: "deepseek-v4-pro" },
  }]);
});

test("dispatchNode: without agent/model inherits the parent session model", async () => {
  const { session, calls } = mockSessionCtx();
  const result = await dispatchNode({ session }, "/proj", "task", { parentSessionID: "parent-1" });

  assert.equal(result, "done-result");
  assert.deepEqual(calls.map((c) => c[0]), [
    "create", "get", "switchModel", "prompt", "wait", "context", "remove",
  ]);
  assert.deepEqual(calls[1], ["get", { sessionID: "parent-1" }]);
  assert.deepEqual(calls[2], ["switchModel", {
    sessionID: "child-1",
    model: { providerID: "deepseek", id: "deepseek-v4-pro" },
  }]);
});

test("dispatchNode: a parent-model read failure does not throw", async () => {
  const { session } = mockSessionCtx();
  const badGet = {
    ...session,
    get: async () => {
      throw new Error("no parent");
    },
  };
  const result = await dispatchNode({ session: badGet }, "/proj", "task", { parentSessionID: "parent-1" });
  assert.equal(result, "done-result");
});

test("dispatchNode: parent with no model (null / missing id) falls back to DEFAULT_DISPATCH_MODEL", async () => {
  for (const parentModel of [null, {}, { providerID: "deepseek" }]) {
    const { session, calls } = mockSessionCtx({ parentModel });
    const result = await dispatchNode({ session }, "/proj", "task", { parentSessionID: "parent-1" });

    assert.equal(result, "done-result", `parentModel=${JSON.stringify(parentModel)}`);
    assert.deepEqual(calls.map((c) => c[0]), [
      "create", "get", "switchModel", "prompt", "wait", "context", "remove",
    ], `parentModel=${JSON.stringify(parentModel)}`);
    const switchModel = calls.find((c) => c[0] === "switchModel");
    assert.deepEqual(switchModel[1], { sessionID: "child-1", model: DEFAULT_DISPATCH_MODEL });
  }
});

test("dispatchNode: create failure propagates (no session to remove)", async () => {
  const { session, calls } = mockSessionCtx({ createThrows: true });
  await assert.rejects(() => dispatchNode({ session }, "/proj", "x"), /create boom/);
  assert.ok(!calls.some((c) => c[0] === "remove"), "remove not called without a session");
});

test("dispatchNode: an errored child (finish:\"error\") throws the child's error message", async () => {
  const { session } = mockSessionCtx({
    contextResult: [
      { type: "user", text: "the task" },
      {
        type: "assistant",
        content: [],
        finish: "error",
        error: { type: "provider.invalid-request", message: "privacy-blocked", status: 400 },
      },
    ],
  });
  await assert.rejects(
    () => dispatchNode({ session }, "/proj", "task", { parentSessionID: "parent-1" }),
    /sp_dispatch: child failed: privacy-blocked/,
  );
});

test("dispatchNode: an empty child result throws a clear 'no text' error", async () => {
  const { session } = mockSessionCtx({ contextResult: [{ type: "user", text: "the task" }] });
  await assert.rejects(
    () => dispatchNode({ session }, "/proj", "task"),
    /sp_dispatch: child produced no text \(empty result\)/,
  );
});

test("dispatchNode: a post-create switch failure still removes the session", async () => {
  const { session, calls } = mockSessionCtx({ switchModelThrows: true });
  await assert.rejects(
    () => dispatchNode({ session }, "/proj", "x", { model: { providerID: "deepseek", id: "deepseek-v4-pro" } }),
    /switch boom/,
  );
  assert.equal(calls[calls.length - 1][0], "remove");
  assert.equal(calls[calls.length - 1][1].sessionID, "child-1");
});

test("applyCap writes a long result to a report file and truncates with a marker", (t) => {
  withTempDir(t, (dir) => {
    const long = "x".repeat(500);
    const out = applyCap(long, { directory: dir, workflow: "bugfix", node: "reproduce", maxChars: 200 });

    assert.ok(out.length <= 200, "returned string is within maxChars (marker included in the cap)");
    assert.ok(out.startsWith("x"), "inline output retains the result prefix");
    assert.ok(out.indexOf("[truncated; full report:") > 0, "the marker follows an inline prefix");
    const m = out.match(/\[truncated; full report: (.+)\]$/);
    assert.ok(m, "marker carries the report path");

    const rel = m[1];
    assert.ok(rel.startsWith(".superpowers/reports/bugfix/reproduce-"), "path is repo-relative under workflow/node");
    assert.ok(rel.endsWith(".md"));
    assert.equal(readFileSync(path.join(dir, rel), "utf8"), long, "full text is on disk");
  });
});

test("applyCap returns short results unchanged and writes no file", (t) => {
  withTempDir(t, (dir) => {
    const short = "ok";
    assert.equal(applyCap(short, { directory: dir, workflow: "bugfix", node: "reproduce", maxChars: 100 }), short);
    assert.equal(applyCap("", { directory: dir, workflow: "bugfix", node: "reproduce", maxChars: 100 }), "");
    assert.ok(!existsSync(path.join(dir, ".superpowers")), "no report dir created for short results");
  });
});

test("applyCap returns the full result with a warning if the write fails (never lose data)", (t) => {
  withTempDir(t, (dir) => {
    const long = "y".repeat(200);
    // Make ".superpowers" a plain file so mkdirSync of ".superpowers/reports/..." throws.
    writeFileSync(path.join(dir, ".superpowers"), "block");
    const out = applyCap(long, { directory: dir, workflow: "bugfix", node: "reproduce", maxChars: 100 });
    assert.ok(out.endsWith(long), "full result preserved inline");
    assert.ok(out.startsWith("[report write failed"), "write failure is surfaced to the caller");
  });
});

test("applyCap writes under the given directory, not the server CWD", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "dispatch-cap-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const long = "w".repeat(200);
  const cwd = process.cwd();

  const out = applyCap(long, { directory: dir, workflow: "feature", node: "finish", maxChars: 100 });
  const m = out.match(/\[truncated; full report: (.+)\]$/);
  assert.ok(m, "marker carries the report path");

  const rel = m[1];
  assert.ok(rel.startsWith(".superpowers/reports/feature/finish-"), "marker is repo-relative");
  assert.equal(readFileSync(path.join(dir, rel), "utf8"), long, "full text is under the given directory");
  assert.ok(!existsSync(path.join(cwd, rel)), "no report file written under the server CWD");
});

test("spDispatch is a tool that dispatches via context.directory", async () => {
  const { session, storage, calls } = mockSessionCtx();
  const tool = spDispatch({ session, storage });
  assert.equal(tool.name, "sp_dispatch");

  const out = await tool.execute({ task: "review the diff" }, { directory: "/proj" });
  assert.equal(out.content, "done-result");
  assert.equal(calls[0][1].location.directory, "/proj");
  const prompt = calls.find((c) => c[0] === "prompt");
  assert.equal(prompt[1].text, "review the diff");
});

test("spDispatch caps the result using state workflow/node and input maxChars", async (t) => {
  const long = "z".repeat(200);
  const { session, storage } = mockSessionCtx({
    contextResult: [{ type: "assistant", content: [{ type: "text", text: long }] }],
  });
  storage.get = async () => ({ workflow: "bugfix", node: "verify", evidence: {} });
  const tool = spDispatch({ session, storage });

  const dir = mkdtempSync(path.join(tmpdir(), "dispatch-cap-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = await tool.execute({ task: "verify", maxChars: 100 }, { directory: dir });
  const m = out.content.match(/\[truncated; full report: (.+)\]$/);
  assert.ok(m, "marker present");
  assert.ok(m[1].startsWith(".superpowers/reports/bugfix/verify-"), "uses state workflow/node");
  assert.equal(readFileSync(path.join(dir, m[1]), "utf8"), long);
});

test("spDispatch treats maxChars <= 0 as the 8000 default", async (t) => {
  const long = "a".repeat(9000);
  const { session, storage } = mockSessionCtx({
    contextResult: [{ type: "assistant", content: [{ type: "text", text: long }] }],
  });
  storage.get = async () => ({ workflow: "feature", node: "finish", evidence: {} });
  const tool = spDispatch({ session, storage });

  const dir = mkdtempSync(path.join(tmpdir(), "dispatch-cap-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  for (const maxChars of [0, -5]) {
    const out = await tool.execute({ task: "finish", maxChars }, { directory: dir });
    const m = out.content.match(/\[truncated; full report: (.+)\]$/);
    assert.ok(m, `marker present for maxChars=${maxChars}`);
    assert.equal(readFileSync(path.join(dir, m[1]), "utf8"), long, `full text saved for maxChars=${maxChars}`);
    assert.ok(out.content.length <= 8000, `capped at default 8000 for maxChars=${maxChars}`);
  }
});

test("spDispatch resolves the agent from state.node via nodeAgents", async () => {
  const { session, storage, calls } = mockSessionCtx();
  storage.get = async () => ({ workflow: "bugfix", node: "verify", evidence: {} });
  const tool = spDispatch({ session, storage });

  await tool.execute({ task: "verify the diff" }, { directory: "/proj" });

  const switchAgent = calls.find((c) => c[0] === "switchAgent");
  assert.ok(switchAgent, "switchAgent called for the resolved node agent");
  assert.deepEqual(switchAgent[1], { sessionID: "child-1", agent: "sp-review" });
});

test("spDispatch: explicit input.agent takes priority over nodeAgents", async () => {
  const { session, storage, calls } = mockSessionCtx();
  storage.get = async () => ({ workflow: "bugfix", node: "verify", evidence: {} });
  const tool = spDispatch({ session, storage });

  await tool.execute({ task: "verify", agent: "sp-custom" }, { directory: "/proj" });

  const switchAgent = calls.find((c) => c[0] === "switchAgent");
  assert.deepEqual(switchAgent[1], { sessionID: "child-1", agent: "sp-custom" });
});

test("resolveMaxChars clamps a positive fractional value to at least 1", () => {
  assert.equal(resolveMaxChars(0.5), 1, "positive < 1 floors then clamps to 1");
  assert.equal(resolveMaxChars(0.0001), 1, "tiny positive clamps to 1");
  assert.equal(resolveMaxChars(1), 1);
  assert.equal(resolveMaxChars(100.9), 100, "floors fractional values >= 1");
  assert.equal(resolveMaxChars(8000), 8000);
  assert.equal(resolveMaxChars(0), 8000, "0 falls back to default");
  assert.equal(resolveMaxChars(-5), 8000, "negative falls back to default");
  assert.equal(resolveMaxChars(undefined), 8000);
  assert.equal(resolveMaxChars(NaN), 8000);
  assert.equal(resolveMaxChars("10"), 10, "numeric strings are coerced");
});

test("applyCap writes report files with restrictive 0600 permissions", (t) => {
  withTempDir(t, (dir) => {
    const long = "m".repeat(500);
    const out = applyCap(long, { directory: dir, workflow: "bugfix", node: "reproduce", maxChars: 200 });
    const m = out.match(/\[truncated; full report: (.+)\]$/);
    assert.ok(m, "marker present");
    const mode = statSync(path.join(dir, m[1])).mode & 0o777;
    assert.equal(mode, 0o600, "report is private (0600), not world-readable");
  });
});

test("applyCap refuses to write through a symlinked .superpowers (symlink escape)", (t) => {
  withTempDir(t, (dir) => {
    const outside = mkdtempSync(path.join(tmpdir(), "symlink-target-"));
    t.after(() => rmSync(outside, { recursive: true, force: true }));
    symlinkSync(outside, path.join(dir, ".superpowers"));

    const long = "s".repeat(200);
    const out = applyCap(long, { directory: dir, workflow: "bugfix", node: "reproduce", maxChars: 100 });

    assert.ok(out.endsWith(long), "full result preserved inline (nothing written through the symlink)");
    assert.equal(readdirSync(outside).length, 0, "no directories or files created in the symlink target");
  });
});

test("applyCap never exceeds maxChars even when the marker is longer than the cap", (t) => {
  withTempDir(t, (dir) => {
    const long = "z".repeat(500);
    const out = applyCap(long, { directory: dir, workflow: "bugfix", node: "reproduce", maxChars: 10 });
    assert.ok(out.length <= 10, "returned string respects a cap smaller than the marker");
    assert.equal(out, "z".repeat(10), "returns a plain capped prefix when the marker cannot fit");
  });
});

test("applyCap gives concurrent dispatches distinct report paths", (t) => {
  withTempDir(t, (dir) => {
    const long = "c".repeat(500);
    const a = applyCap(long, { directory: dir, workflow: "bugfix", node: "reproduce", maxChars: 200 });
    const b = applyCap(long, { directory: dir, workflow: "bugfix", node: "reproduce", maxChars: 200 });

    const pa = a.match(/\[truncated; full report: (.+)\]$/)[1];
    const pb = b.match(/\[truncated; full report: (.+)\]$/)[1];
    assert.notEqual(pa, pb, "two dispatches never share a report path");
    assert.equal(readFileSync(path.join(dir, pa), "utf8"), long);
    assert.equal(readFileSync(path.join(dir, pb), "utf8"), long);
  });
});
