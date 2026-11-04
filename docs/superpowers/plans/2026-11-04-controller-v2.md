# superpowers-controller-v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a minimal OpenCode V2 plugin that runs the bugfix workflow (reproduce → fix → verify → review → finish) with hard permission gates, per-worktree state persistence, and `sp_*` tools.

**Architecture:** A plain-ESM V2 plugin (`export default { id, setup(ctx) }`) using native primitives: `ctx.storage` for state (keyed by session working directory), `ctx.permission.hook("evaluate")` → `effect:"deny"` for hard gates, `ctx.tool.transform` for `sp_*` tools, `ctx.agent.transform` for the `superpowers-agent` orchestrator. Pure logic (workflows, state transitions, gate predicates) is isolated in dependency-free modules and unit-tested with `node --test`; wiring is thin and covered by an integration smoke test.

**Tech Stack:** OpenCode v2.2.0 plugin API (`@opencode/plugin` surface, no SDK dependency at runtime), plain ESM JavaScript, Node 23 (`node --test`).

**Spec:** `docs/superpowers/specs/2026-11-04-controller-v2-design.md`

## Global Constraints

- OpenCode **v2.2.0**; plugin API form `export default { id, async setup(ctx) {} }`.
- Plain ESM JavaScript, no build step, no runtime dependency on `@opencode/plugin` or the dead V1 controller.
- Node 23.11.0 (`node --test` for tests); `package.json` must set `"type": "module"`.
- State keyed by **session working directory** (NOT plugin `ctx.location.directory`, NOT projectID): in tools use `context.directory`; in the permission hook resolve the session directory from `sessionID`.
- Controller is **opt-in**: with no active state, `computeGate` returns allow (never blocks normal work).
- Coexist with `superpowers-gate` and `obra/superpowers`: do not register a `context` hook that overrides their reminders; only add `permission.hook("evaluate")` and tools/agent transforms.
- v1 ships only the `bugfix` workflow; `feature`/`qa-slice` are out of scope.

## Review Focus

The five failure modes most likely to bite a person using this plugin, in order:

1. **No active workflow must not block normal work** — a fresh project with no `sp_start` must edit/run freely.
2. **Model workaround via `shell`** — blocking `edit` alone lets the model `printf > file`; gates must also cover `shell` git commit/push.
3. **Out-of-order node skip** — `sp_report` for a non-adjacent node (or a node before the current one) must be rejected, not silently accepted.
4. **Resume after restart** — state written in one session must be read back in the next session in the same directory.
5. **Test-path heuristic misses common layouts** — `tests/`, `spec/`, `__tests__/`, `*.test.*`, `*_test.*` must all classify as test paths so the `reproduce` gate doesn't block writing a legit failing test.

Each line is pinned by a test in the owning task below.

---

### Task 1: Scaffold + workflows module

**Files:**
- Create: `package.json`
- Create: `lib/workflows.js`
- Test: `test/workflows.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `package.json` = `{ "name": "superpowers-controller-v2", "type": "module" }`
  - `lib/workflows.js`:
    - `export const BUGFIX = { id: "bugfix", nodes: ["reproduce", "fix", "verify", "review", "finish"] }`
    - `export function nodesOf(workflowId) -> string[] | undefined` — returns `BUGFIX.nodes` for `"bugfix"`, else `undefined`.

- [ ] **Step 1: Write the failing test** — `test/workflows.test.js`

```js
import test from "node:test";
import assert from "node:assert/strict";
import { BUGFIX, nodesOf } from "../lib/workflows.js";

test("nodesOf returns bugfix nodes in order", () => {
  assert.deepEqual(nodesOf("bugfix"), ["reproduce", "fix", "verify", "review", "finish"]);
});
test("nodesOf returns undefined for unknown workflow", () => {
  assert.equal(nodesOf("feature"), undefined);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test`
Expected: FAIL — `Cannot find module '../lib/workflows.js'`

- [ ] **Step 3: Implement `lib/workflows.js`** — export `BUGFIX` and `nodesOf` as in the Interfaces block.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add package.json lib/workflows.js test/workflows.test.js
git commit -m "feat: scaffold and bugfix workflow definition"
```

---

### Task 2: State machine (pure)

**Files:**
- Create: `lib/state.js`
- Test: `test/state.test.js`

**Interfaces:**
- Consumes: `nodesOf` from Task 1.
- Produces (all pure, no I/O):
  - `export function stateKey(directory) -> string` — returns `"state/" + encodeURIComponent(directory)`.
  - `export function initialState(workflowId) -> State` — `{ workflow: "bugfix", node: "reproduce", startedAt: <ISO string>, evidence: {} }`.
  - `export function isState(x) -> boolean` — checks `workflow` is a known id, `node` is one of its nodes, `evidence` is an object.
  - `export function applyReport(state, report) -> State` — `report = { node, evidence }`; only valid when `transitionAllowed(state, report.node)`; returns a new state with `node` advanced and `evidence[report.node]` set. Throws `Error` otherwise.
  - `export function transitionAllowed(state, nextNode) -> boolean` — true only when `nextNode` is the immediate successor of `state.node` in the workflow's node list (last node → `finish` → `finish` idempotent).

- [ ] **Step 1: Write the failing tests** — `test/state.test.js` (covers Review Focus #3, #4)

```js
import test from "node:test";
import assert from "node:assert/strict";
import { stateKey, initialState, isState, applyReport, transitionAllowed } from "../lib/state.js";

test("stateKey encodes directory", () => {
  assert.equal(stateKey("/a/b c"), "state/%2Fa%2Fb%20c");
});
test("initialState starts at reproduce with empty evidence", () => {
  const s = initialState("bugfix");
  assert.equal(s.workflow, "bugfix");
  assert.equal(s.node, "reproduce");
  assert.deepEqual(s.evidence, {});
});
test("transitionAllowed only for immediate successor", () => {
  const s = initialState("bugfix");
  assert.equal(transitionAllowed(s, "fix"), true);
  assert.equal(transitionAllowed(s, "verify"), false);   // skip not allowed
  assert.equal(transitionAllowed(s, "reproduce"), false); // backward not allowed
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test`
Expected: FAIL — `Cannot find module '../lib/state.js'`

- [ ] **Step 3: Implement `lib/state.js`** — as in Interfaces. `transitionAllowed` uses `nodesOf(state.workflow)`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/state.js test/state.test.js
git commit -m "feat: state machine with transition validation"
```

---

### Task 3: Gate predicates (pure)

**Files:**
- Create: `lib/gates.js`
- Test: `test/gates.test.js`

**Interfaces:**
- Consumes: nothing (takes a state object as input).
- Produces:
  - `export function isTestPath(path) -> boolean` — true when path matches `/(^|\/)(tests?|spec|__tests__)(\/|$)/` or `/(\.|_)(test|spec)\./`.
  - `export function isCommitPush(command) -> boolean` — true when `command` matches `/\bgit\s+(commit|push)\b/`.
  - `export function computeGate(state, action, resources) -> { deny: boolean, message: string }`
    - `state == null` → `{ deny: false, message: "" }`.
    - `action === "edit"`: node `"reproduce"` denies only non-test paths (`resources.some(p => !isTestPath(p))`); nodes `"verify" | "review" | "finish"` deny all edits; `"fix"` allows.
    - `action === "shell"`: node `"review" | "verify" | "finish"` denies when `resources.some(isCommitPush)`; otherwise allows.
    - other actions → allow.

- [ ] **Step 1: Write the failing tests** — `test/gates.test.js` (covers Review Focus #1, #2, #5)

```js
import test from "node:test";
import assert from "node:assert/strict";
import { isTestPath, isCommitPush, computeGate } from "../lib/gates.js";
import { initialState, applyReport } from "../lib/state.js";

const repro = initialState("bugfix");                                    // reproduce
const fixing = applyReport(repro, { node: "reproduce", evidence: {} });  // fix
const verify = applyReport(fixing, { node: "fix", evidence: {} });       // verify
const reviewing = applyReport(verify, { node: "verify", evidence: {} }); // review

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test`
Expected: FAIL — `Cannot find module '../lib/gates.js'`

- [ ] **Step 3: Implement `lib/gates.js`** — as in Interfaces. `computeGate` must not mutate its `state` argument.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/gates.js test/gates.test.js
git commit -m "feat: permission gate predicates"
```

---

### Task 4: Storage adapter

**Files:**
- Create: `lib/storage.js`
- Test: `test/storage.test.js`

**Interfaces:**
- Consumes: `stateKey` from Task 2.
- Produces:
  - `export async function getState(ctx, directory) -> State | null` — `ctx.storage.get(stateKey(directory))`; returns `null` when absent.
  - `export async function setState(ctx, directory, state) -> void`
  - `export async function clearState(ctx, directory) -> void` — `ctx.storage.remove(stateKey(directory))`.

- [ ] **Step 1: Write the failing tests** — `test/storage.test.js` (covers Review Focus #4). Uses an in-memory mock `ctx`:

```js
import test from "node:test";
import assert from "node:assert/strict";
import { getState, setState, clearState } from "../lib/storage.js";
import { initialState } from "../lib/state.js";

function mockCtx() {
  const store = new Map();
  return { storage: { get: async (k) => store.get(k), set: async (k, v) => store.set(k, v), remove: async (k) => store.delete(k) } };
}
test("set then get round-trips by directory", async () => {
  const ctx = mockCtx();
  const s = initialState("bugfix");
  await setState(ctx, "/proj", s);
  assert.deepEqual(await getState(ctx, "/proj"), s);
  assert.equal(await getState(ctx, "/other"), null);
});
test("clear removes state", async () => {
  const ctx = mockCtx();
  await setState(ctx, "/proj", initialState("bugfix"));
  await clearState(ctx, "/proj");
  assert.equal(await getState(ctx, "/proj"), null);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test`
Expected: FAIL — `Cannot find module '../lib/storage.js'`

- [ ] **Step 3: Implement `lib/storage.js`** — as in Interfaces.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/storage.js test/storage.test.js
git commit -m "feat: storage adapter keyed by directory"
```

---

### Task 5: Tools (sp_*)

**Files:**
- Create: `lib/tools.js`
- Test: `test/tools.test.js`

**Interfaces:**
- Consumes: `initialState`, `applyReport`, `transitionAllowed` (Task 2), `getState`/`setState`/`clearState` (Task 4).
- Produces (each returns a tool definition `{ name, description, input, execute }` closing over `ctx`):
  - `export function spStatus(ctx)` — `execute` reads state for `context.directory`, returns `{ content }`: `"no active workflow"` or JSON summary.
  - `export function spStart(ctx)` — `input: { workflow: { type: "string", enum: ["bugfix"] } }`; `execute` writes `initialState(workflow)` for `context.directory` (resume: keeps existing state if present).
  - `export function spReport(ctx)` — `input: { node: { type: "string" }, evidence: { type: "object" } }`; `execute` calls `applyReport` (throws on invalid transition), persists, returns next-node summary.
  - `export function spCancel(ctx)` — `execute` calls `clearState`.
  - `export function registerTools(ctx)` — registers all four via `ctx.tool.transform(editor => editor.add(...))`.

- [ ] **Step 1: Write the failing tests** — `test/tools.test.js`. Uses the mock `ctx` from Task 4 extended with a `tool.transform` that captures added defs, and a mock tool `context = { directory: "/proj" }`.

```js
import test from "node:test";
import assert from "node:assert/strict";
import { spStart, spReport, spStatus, spCancel } from "../lib/tools.js";
import { initialState } from "../lib/state.js";

function mockCtx() {
  const store = new Map();
  return {
    storage: { get: async (k) => store.get(k), set: async (k, v) => store.set(k, v), remove: async (k) => store.delete(k) },
  };
}
const ctx = mockCtx();
const dir = { directory: "/proj" };

test("spStart then spStatus then spReport", async () => {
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test`
Expected: FAIL — `Cannot find module '../lib/tools.js'`

- [ ] **Step 3: Implement `lib/tools.js`** — as in Interfaces. `spStart` must not clobber an existing state (resume); `spReport` returns `applyReport`'s new node name in `content`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/tools.js test/tools.test.js
git commit -m "feat: sp_* controller tools"
```

---

### Task 6: Plugin wiring + integration smoke test

**Files:**
- Create: `index.js`
- Test: `test/integration.test.js` (smoke; marked skip-by-default, run manually)

**Interfaces:**
- Consumes: `registerTools` (Task 5), `getState` (Task 4), `computeGate` (Task 3).
- Produces: `export default { id: "superpowers-controller", async setup(ctx) }` that:
  1. `await registerTools(ctx)`
  2. `await ctx.permission.hook("evaluate", async (event) => { const dir = await resolveDirectory(ctx, event.sessionID); const state = await getState(ctx, dir); const g = computeGate(state, event.action, event.resources); if (g.deny) { event.effect = "deny"; event.message = g.message; } })`
  - `resolveDirectory(ctx, sessionID)` is a local helper in `index.js`: `(await ctx.session.get({ sessionID })).directory`, falling back to `.worktree`; the exact `Session.Info` field name is confirmed at impl (see Review Focus).

- [ ] **Step 1: Write `index.js`** (wiring only; no pure logic). The integration smoke test is manual (spike-style): load the plugin into a scratch project, run `opencode run -m deepseek/deepseek-v4-pro`, confirm `edit` is denied in `reproduce` node. Steps recorded in `test/integration.test.js` as a documented, skip-gated script — not run by `node --test`.

- [ ] **Step 2: Manual integration check (spike-style)**

Run: create scratch dir with `sp_start`, then ask agent to edit a non-test file in `reproduce` node.
Expected: `write`/`edit` fails with the deny message; test-file edit allowed.

- [ ] **Step 3: Run unit suite to verify nothing regressed**

Run: `node --test`
Expected: PASS (all Tasks 1–5 tests)

- [ ] **Step 4: Commit**

```bash
git add index.js test/integration.test.js
git commit -m "feat: plugin wiring and permission gate hook"
```

---

### Task 7: Node isolation (sp_dispatch)

**Files:**
- Create: `lib/dispatch.js`
- Modify: `lib/tools.js` (register `sp_dispatch` as a fifth tool)
- Test: `test/dispatch.test.js`

**Interfaces:**
- Consumes: nothing (uses `ctx.session`).
- Produces:
  - `export async function dispatchNode(ctx, directory, task) -> string` — `ctx.session.create({ title })` → `ctx.session.prompt({ sessionID, text: task })` → `ctx.session.wait({ sessionID })` → `ctx.session.context({ sessionID })` (extract last assistant text) → `ctx.session.remove({ sessionID })` → return result text.
  - `export function spDispatch(ctx)` — tool `{ name: "sp_dispatch", input: { task: { type: "string" } }, execute: async (input, context) => ({ content: await dispatchNode(ctx, context.directory, input.task) }) }`.

**Verify-first (de-risks the one unverified primitive):** confirm on v2.2.0 that `ctx.session.create` makes a child session in the same worktree (so directory-keyed state + gates apply to the child) and that `wait`/`context` return the completed result. Record findings like the Task 6 spike; if `create` does not inherit the directory, resolve the directory explicitly before building the rest.

- [ ] **Step 1: Write the failing test** — `test/dispatch.test.js`: mock `ctx.session` (`create`→`{id:"child-1"}`, `prompt`/`wait`/`context`/`remove` record calls, `context` returns one assistant text part); assert the call order create→prompt→wait→context→remove with `sessionID "child-1"`, prompt `text` equals the task, and the returned result is the assistant text.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test`
Expected: FAIL — `Cannot find module '../lib/dispatch.js'`

- [ ] **Step 3: Implement `lib/dispatch.js`** and add `editor.add(spDispatch(ctx))` to `registerTools` in `lib/tools.js`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test`
Expected: PASS

- [ ] **Step 5: Verify-first spike** (manual, spike-style): confirm child session shares the worktree and `wait`/`context` return the completed result.

- [ ] **Step 6: Commit**

```bash
git add lib/dispatch.js lib/tools.js test/dispatch.test.js
git commit -m "feat: node isolation via sp_dispatch"
```

---

### Task 8: Orchestrator agent

**Files:**
- Create: `lib/agent.js`
- Test: `test/agent.test.js`

**Interfaces:**
- Consumes: `BUGFIX` (Task 1).
- Produces:
  - `export const SUPERPOWERS_AGENT = { id: "superpowers-agent", description: "…", prompt: "…" }` — the prompt describes the bugfix workflow and instructs driving it via `sp_status`/`sp_start`/`sp_report`/`sp_cancel`.
  - `export async function registerAgent(ctx)` — `ctx.agent.transform(editor => editor.add(SUPERPOWERS_AGENT))`.

- [ ] **Step 1: Write the failing test** — `test/agent.test.js`: a mock `ctx.agent.transform` captures the added agent; assert `id === "superpowers-agent"` and the prompt mentions each of the five `sp_*` tools (sp_status, sp_start, sp_report, sp_cancel, sp_dispatch) and the five bugfix node names.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test`
Expected: FAIL — `Cannot find module '../lib/agent.js'`

- [ ] **Step 3: Implement `lib/agent.js`** and call `registerAgent(ctx)` from `index.js` `setup`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/agent.js test/agent.test.js index.js
git commit -m "feat: superpowers-agent orchestrator"
```

---

## Execution Handoff

After Task 8, run `node --test` (all green) and the Task 6 + Task 7 manual integration/verify-first checks, then report results before any install into `~/.config/opencode/plugins/`.
