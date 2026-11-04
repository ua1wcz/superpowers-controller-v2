export const BUGFIX = {
  id: "bugfix",
  nodes: ["reproduce", "fix", "verify", "review", "finish"],
};

const WORKFLOWS = { bugfix: BUGFIX };

export function nodesOf(workflowId) {
  const wf = WORKFLOWS[workflowId];
  return wf ? wf.nodes : undefined;
}
