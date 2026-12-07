import test from "node:test";
import assert from "node:assert/strict";
import { registerNodeAgents, NODE_AGENT_DEFS } from "../lib/agents.js";

test("NODE_AGENT_DEFS maps each node agent to its model + reasoning variant", () => {
  assert.deepEqual(Object.keys(NODE_AGENT_DEFS).sort(), ["sp-impl", "sp-mech", "sp-repro", "sp-review"]);

  assert.equal(NODE_AGENT_DEFS["sp-review"].providerID, "deepseek");
  assert.equal(NODE_AGENT_DEFS["sp-review"].id, "deepseek-v4-pro");
  assert.equal(NODE_AGENT_DEFS["sp-review"].variant, "high");

  assert.equal(NODE_AGENT_DEFS["sp-impl"].variant, "high");

  assert.equal(NODE_AGENT_DEFS["sp-repro"].id, "deepseek-v4-pro");
  assert.equal(NODE_AGENT_DEFS["sp-repro"].variant, "low");

  assert.equal(NODE_AGENT_DEFS["sp-mech"].id, "deepseek-flash");
  assert.equal(NODE_AGENT_DEFS["sp-mech"].variant, "low");
});

test("registerNodeAgents upserts each node agent via ctx.agent.transform", async () => {
  const updated = new Map();
  const ctx = {
    agent: {
      transform: async (fn) => {
        fn({
          get: (id) => updated.get(id),
          update: (id, edit) => {
            const agent = updated.get(id) ?? {};
            edit(agent);
            updated.set(id, agent);
          },
        });
      },
    },
  };

  await registerNodeAgents(ctx);

  // The orchestrator patch is skipped when superpowers-agent is absent (see the
  // dedicated test), so only the four node agents are created here.
  assert.deepEqual([...updated.keys()].sort(), ["sp-impl", "sp-mech", "sp-repro", "sp-review"]);
  for (const [id, def] of Object.entries(NODE_AGENT_DEFS)) {
    assert.equal(updated.get(id).mode, "subagent", `${id} mode`);
    assert.deepEqual(updated.get(id).model, {
      providerID: def.providerID,
      id: def.id,
      variant: def.variant,
    }, `${id} model`);
    assert.equal(updated.get(id).description, def.description, `${id} description`);
  }
});

test("registerNodeAgents does not create superpowers-agent when it is absent", async () => {
  const updated = new Map();
  const ctx = {
    agent: {
      transform: async (fn) => {
        fn({
          get: (id) => updated.get(id),
          update: (id, edit) => {
            const agent = updated.get(id) ?? {};
            edit(agent);
            updated.set(id, agent);
          },
        });
      },
    },
  };

  await registerNodeAgents(ctx);

  assert.equal(updated.has("superpowers-agent"), false, "no bare orchestrator is upserted when absent");
});

test("registerNodeAgents patches superpowers-agent model to Pro#low without touching mode/system/description", async () => {
  const updated = new Map([
    ["superpowers-agent", {
      mode: "primary",
      system: "# Superpowers Agent (global copy)",
      description: "orchestrator",
    }],
  ]);
  const ctx = {
    agent: {
      transform: async (fn) => {
        fn({
          get: (id) => updated.get(id),
          update: (id, edit) => {
            const agent = updated.get(id) ?? {};
            edit(agent);
            updated.set(id, agent);
          },
        });
      },
    },
  };

  await registerNodeAgents(ctx);

  const orchestrator = updated.get("superpowers-agent");
  assert.deepEqual(orchestrator.model, {
    providerID: "deepseek",
    id: "deepseek-v4-pro",
    variant: "low",
  }, "model patched to Pro#low");
  assert.equal(orchestrator.mode, "primary", "mode untouched");
  assert.equal(orchestrator.system, "# Superpowers Agent (global copy)", "system untouched");
  assert.equal(orchestrator.description, "orchestrator", "description untouched");
});
