export const CONTROLLER_SKILL_ID = "superpowers-controller";

export const CONTROLLER_SKILL_CONTENT = `# Superpowers Controller — Bugfix Workflow

Drive a bugfix workflow with hard gates. Tools:

- \`sp_start\` — begin or resume the bugfix workflow in this project.
- \`sp_status\` — show the current node and evidence.
- \`sp_report\` — complete the current node with evidence and advance to the next.
- \`sp_cancel\` — cancel the workflow and clear its state.

Nodes, in order:

1. \`reproduce\` — reproduce the bug as a failing test. Only test files may be edited.
2. \`fix\` — fix the code. Edits are allowed.
3. \`verify\` — run the tests and confirm green. No editing, no git commit/push.
4. \`review\` — review the changes. No editing, no git commit/push.
5. \`finish\` — done.

Isolation: for each node's actual work, dispatch a subagent (using the \`subagent\` tool) so the node runs in a fresh, isolated context. Collect the subagent's result, then call \`sp_report\` for that node with the evidence.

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
