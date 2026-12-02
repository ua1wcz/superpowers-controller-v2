import { registerNodeAgents } from "./lib/agents.js";
import { registerTools } from "./lib/tools.js";
import { registerSkill } from "./lib/skill.js";
import { getState } from "./lib/storage.js";
import { computeGate } from "./lib/gates.js";
import { sessionDirectory } from "./lib/state.js";

async function resolveDirectory(ctx, sessionID) {
  const session = await ctx.session.get({ sessionID });
  return sessionDirectory(session);
}

export default {
  id: "superpowers-controller",
  async setup(ctx) {
    await registerNodeAgents(ctx);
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
