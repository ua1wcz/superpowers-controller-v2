import { nodesOf } from "./workflows.js";

export function stateKey(directory) {
  return "state/" + encodeURIComponent(directory);
}

export function initialState(workflowId) {
  const nodes = nodesOf(workflowId);
  if (!nodes) throw new Error(`unknown workflow: ${workflowId}`);
  return {
    workflow: workflowId,
    node: nodes[0],
    startedAt: new Date().toISOString(),
    evidence: {},
  };
}

export function isState(x) {
  if (!x || typeof x !== "object") return false;
  const nodes = x.workflow ? nodesOf(x.workflow) : undefined;
  if (!nodes) return false;
  if (!nodes.includes(x.node)) return false;
  return typeof x.evidence === "object" && x.evidence !== null;
}

export function sessionDirectory(session) {
  return session?.location?.directory ?? session?.directory ?? session?.worktree;
}

export function transitionAllowed(state, nodeToComplete) {
  const nodes = nodesOf(state.workflow);
  if (!nodes) return false;
  return state.node === nodeToComplete && nodes.includes(nodeToComplete);
}

export function applyReport(state, report) {
  if (!transitionAllowed(state, report.node)) {
    throw new Error(`invalid report: expected to complete "${state.node}", got "${report.node}"`);
  }
  const nodes = nodesOf(state.workflow);
  const i = nodes.indexOf(state.node);
  const next = nodes[Math.min(i + 1, nodes.length - 1)];
  return {
    ...state,
    node: next,
    evidence: { ...state.evidence, [report.node]: report.evidence },
  };
}
