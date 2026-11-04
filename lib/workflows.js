export const BUGFIX = {
  id: "bugfix",
  nodes: ["reproduce", "fix", "verify", "review", "finish"],
  // Per-node: which file kinds may be edited ("any" | "test" | "doc"; empty = none).
  editKinds: {
    reproduce: ["test"],
    fix: ["any"],
    verify: [],
    review: [],
    finish: ["any"],
  },
  commitBlocked: ["verify", "review"],
};

export const FEATURE = {
  id: "feature",
  nodes: ["spec", "plan", "implement", "verify", "review", "finish"],
  editKinds: {
    spec: ["doc"],
    plan: ["doc"],
    implement: ["any"],
    verify: [],
    review: [],
    finish: ["any"],
  },
  commitBlocked: ["verify", "review"],
};

const WORKFLOWS = { bugfix: BUGFIX, feature: FEATURE };

export function nodesOf(workflowId) {
  return WORKFLOWS[workflowId]?.nodes;
}

export function workflowOf(workflowId) {
  return WORKFLOWS[workflowId];
}
