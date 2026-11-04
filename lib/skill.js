export const CONTROLLER_SKILL_ID = "superpowers-controller";

export const CONTROLLER_SKILL_CONTENT = `# Superpowers Controller

Drive a bugfix or feature workflow with hard gates. Tools:

- \`sp_start\` — begin or resume a workflow (\`bugfix\` | \`feature\`).
- \`sp_status\` — show the current node and evidence.
- \`sp_report\` — complete the current node with evidence and advance to the next.
- \`sp_cancel\` — cancel the workflow and clear its state.
- \`sp_dispatch\` — run a task in a fresh sub-session (isolated context) that shares this working directory, and return its final text.
- \`sp_board\` — render the workflow board (node list with status, progress timeline, expandable evidence).

## Bugfix

1. \`reproduce\` — reproduce the bug as a failing test. Only test files may be edited.
2. \`fix\` — fix the code. Edits are allowed.
3. \`verify\` — run the tests and confirm green. No editing, no git commit/push.
4. \`review\` — review the changes. No editing, no git commit/push.
5. \`finish\` — done.

## Feature

1. \`spec\` — write the spec/design. Only doc files (markdown/text) may be edited.
2. \`plan\` — write the implementation plan. Only doc files may be edited.
3. \`implement\` — implement. Edits are allowed (test-first).
4. \`verify\` — run the tests and confirm green. No editing, no git commit/push.
5. \`review\` — review the changes. No editing, no git commit/push.
6. \`finish\` — done.

## QA slice

1. \`test\` — write the scenario test(s) with assertions and negative controls. Only test files may be edited.
2. \`verify\` — run the tests and confirm green. No editing, no git commit/push.
3. \`evidence\` — record evidence (results, diffs, task reference). Only doc files may be edited.
4. \`review\` — review the slice. No editing, no git commit/push.
5. \`deliver\` — delivery expected (merge request + ticket). No editing. The controller does NOT perform git/ticket actions itself.
6. \`finish\` — done.

## Isolation (mandatory)

For each node's actual work, dispatch a subagent so the node runs in a fresh, isolated context:

- \`verify\` and \`review\` — ALWAYS a fresh subagent (via \`sp_dispatch\`). A fresh, unbiased verifier/reviewer is the whole point; never self-verify or self-review in the orchestrator context.
- Independent/heavy nodes — run 2+ of them as PARALLEL subagents (they share no state and have no ordering dependency).
- Orchestrator keeps a LEAN context: each node reports back compact \`sp_report\` evidence (what ran, verdict, links). The "walls of text" (files, test output, diffs) stay inside the subagent — do not paste them into the orchestrator session.

Collect the subagent's result, then call \`sp_report\` for that node with the evidence.

The controller enforces the gates: it physically blocks edits or commands that do not match the current node. If a gate blocks an action, you are doing something the current node disallows — do not work around it.`;

export function controllerSkill() {
  return {
    id: CONTROLLER_SKILL_ID,
    name: "Superpowers Controller",
    description: "Drive the bugfix workflow (reproduce → fix → verify → review → finish) with hard gates and node isolation.",
    path: "/superpowers-controller/SKILL.md",
    content: CONTROLLER_SKILL_CONTENT,
  };
}

export function registerSkill(ctx) {
  return ctx.skill.transform((editor) => {
    editor.add(controllerSkill());
  });
}
