import { initialState, applyReport } from "./state.js";
import { getState, setState, clearState } from "./storage.js";
import { spDispatch } from "./dispatch.js";

const dirOf = (ctx, context) => context.directory ?? context.worktree ?? ctx.location?.directory;

export function spStatus(ctx) {
  return {
    name: "sp_status",
    description: "Show the active superpowers workflow: current node and evidence.",
    input: { type: "object", properties: {}, required: [] },
    execute: async (_input, context) => {
      const state = await getState(ctx, dirOf(ctx, context));
      if (!state) return { content: "no active workflow" };
      return { content: JSON.stringify({ workflow: state.workflow, node: state.node, evidence: state.evidence }) };
    },
  };
}

export function spStart(ctx) {
  return {
    name: "sp_start",
    description: "Start or resume a superpowers workflow (bugfix) in this project.",
    input: {
      type: "object",
      properties: { workflow: { type: "string", enum: ["bugfix", "feature", "qa-slice"] } },
      required: ["workflow"],
    },
    execute: async (input, context) => {
      const dir = dirOf(ctx, context);
      const existing = await getState(ctx, dir);
      const state = existing ?? initialState(input.workflow);
      await setState(ctx, dir, state);
      return { content: `workflow ${state.workflow} active at node "${state.node}"` };
    },
  };
}

export function spReport(ctx) {
  return {
    name: "sp_report",
    description: "Complete the current node with evidence and advance to the next node.",
    input: {
      type: "object",
      properties: { node: { type: "string" }, evidence: { type: "object" } },
      required: ["node", "evidence"],
    },
    execute: async (input, context) => {
      const dir = dirOf(ctx, context);
      const state = await getState(ctx, dir);
      if (!state) throw new Error("no active workflow; run sp_start first");
      const next = applyReport(state, { node: input.node, evidence: input.evidence ?? {} });
      await setState(ctx, dir, next);
      return { content: `node "${input.node}" complete; now at "${next.node}"` };
    },
  };
}

export function spCancel(ctx) {
  return {
    name: "sp_cancel",
    description: "Cancel the active workflow and clear its state.",
    input: { type: "object", properties: {}, required: [] },
    execute: async (_input, context) => {
      await clearState(ctx, dirOf(ctx, context));
      return { content: "workflow cancelled" };
    },
  };
}

export function registerTools(ctx) {
  return ctx.tool.transform((editor) => {
    editor.add(spStatus(ctx));
    editor.add(spStart(ctx));
    editor.add(spReport(ctx));
    editor.add(spCancel(ctx));
    editor.add(spDispatch(ctx));
  });
}
