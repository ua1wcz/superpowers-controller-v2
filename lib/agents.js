// Node agents for the controller's three workflows. OpenCode does NOT load the
// `agents/` directory at the repo root (see spike S3.2), so node agents must be
// registered from the plugin via `ctx.agent.transform` (editor.update is an
// upsert: creates or patches). The model's reasoning effort is carried by the
// `variant` (`#low`/`#high`), so no context hook is needed (see spike S2.4).

export const NODE_AGENT_DEFS = {
  "sp-review": {
    providerID: "deepseek",
    id: "deepseek-v4-pro",
    variant: "high",
    description: "Node verify/review: independent, unbiased verification — Pro, high reasoning.",
  },
  "sp-impl": {
    providerID: "deepseek",
    id: "deepseek-v4-pro",
    variant: "high",
    description: "Node fix/implement/spec/plan: implementation work — Pro, high reasoning.",
  },
  "sp-repro": {
    providerID: "deepseek",
    id: "deepseek-v4-pro",
    variant: "low",
    description: "Node reproduce: reproduce and isolate a bug — Pro, low reasoning.",
  },
  "sp-mech": {
    providerID: "deepseek",
    id: "deepseek-flash",
    variant: "low",
    description: "Node test/evidence/deliver/finish: mechanical execution — Flash, low reasoning.",
  },
};

// Idempotent: editor.update is an upsert, so re-running setup patches rather
// than duplicates. Registers every node agent as a subagent on its model/variant.
export async function registerNodeAgents(ctx) {
  await ctx.agent.transform((editor) => {
    for (const [id, def] of Object.entries(NODE_AGENT_DEFS)) {
      editor.update(id, (a) => {
        a.mode = "subagent";
        a.model = { providerID: def.providerID, id: def.id, variant: def.variant };
        a.description = def.description;
      });
    }
    // The orchestrator (`superpowers-agent`) is the default_agent and lives in
    // ~/.config/opencode/agent/, NOT in this repo's `agents/` dir — OpenCode
    // does not read `agents/` (spike S3.2), so patching that file does nothing.
    // Patch its model in place to lower reasoning to #low, touching ONLY the
    // model; mode/system/description come from the global agent copy untouched.
    //
    // editor.update is an upsert, so patching an absent id would CREATE a bare
    // superpowers-agent with only a model and no workflow instructions. Check it
    // exists first and skip when the global orchestrator is not installed.
    if (editor.get("superpowers-agent")) {
      editor.update("superpowers-agent", (a) => {
        a.model = { providerID: "deepseek", id: "deepseek-v4-pro", variant: "low" };
      });
    }
  });
}
