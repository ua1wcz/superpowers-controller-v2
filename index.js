import { registerNodeAgents } from "./lib/agents.js";
import { registerTools } from "./lib/tools.js";
import { registerSkill } from "./lib/skill.js";
import { getState } from "./lib/storage.js";
import { computeGate } from "./lib/gates.js";
import { sessionDirectory } from "./lib/state.js";
import { setNodeAgentsRegistered } from "./lib/config.js";

async function resolveDirectory(ctx, sessionID) {
  const session = await ctx.session.get({ sessionID });
  return sessionDirectory(session);
}

export default {
  id: "superpowers-controller",
  async setup(ctx) {
    // Node-agent routing is non-critical: if registration fails (e.g.
    // ctx.agent.transform rejects), the controller's tools and — crucially —
    // its permission gate must still come up, otherwise the workflow gates are
    // left unenforced. Isolate the failure and surface it to the operator, and
    // disable node routing so dispatch falls back to parent-model inheritance
    // rather than selecting unregistered sp-* agents.
    try {
      await registerNodeAgents(ctx);
    } catch (err) {
      setNodeAgentsRegistered(false);
      console.error("[superpowers-controller] node-agent registration failed:", err);
    }
    await registerTools(ctx);
    await registerSkill(ctx);

    await ctx.permission.hook("evaluate", async (event) => {
      let state = null;
      try {
        const dir = await resolveDirectory(ctx, event.sessionID);
        state = await getState(ctx, dir);
      } catch {
        // if directory/state resolution fails, do not block (fail-open)
        return;
      }
      const g = computeGate(state, event.action, event.resources);
      if (g.deny) {
        event.effect = "deny";
        event.message = g.message;
      }
    });
  },
};
