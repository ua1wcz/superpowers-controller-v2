import { workflowOf } from "./workflows.js";

export function isTestPath(path) {
  if (typeof path !== "string") return false;
  return /(^|\/)(tests?|spec|__tests__)(\/|$)/.test(path) || /(\.|_)(test|spec)\./.test(path);
}

export function isDocPath(path) {
  if (typeof path !== "string") return false;
  return /\.(md|markdown|mdx|txt|rst)$/.test(path);
}

export function isCommitPush(command) {
  if (typeof command !== "string") return false;
  return /\bgit\s+(commit|push)\b/.test(command);
}

export function isFileWrite(command) {
  if (typeof command !== "string") return false;
  return />+\s*(?!&|\/dev\/null\b)[^&\s>]/.test(command);
}

function normalizeResources(resources) {
  if (Array.isArray(resources)) return resources;
  if (typeof resources === "string") return [resources];
  return [];
}

function editAllowed(kinds, path) {
  if (kinds.includes("any")) return true;
  if (kinds.includes("test") && isTestPath(path)) return true;
  if (kinds.includes("doc") && isDocPath(path)) return true;
  return false;
}

export function computeGate(state, action, resources) {
  if (!state) return { deny: false, message: "" };
  const wf = workflowOf(state.workflow);
  if (!wf) return { deny: false, message: "" }; // unknown workflow → fail-open
  const res = normalizeResources(resources);
  const kinds = wf.editKinds[state.node] ?? ["any"];

  if (action === "edit") {
    if (res.some((p) => !editAllowed(kinds, p))) {
      return { deny: true, message: `[superpowers-controller] ${state.node}: this file kind may not be edited here` };
    }
    return { deny: false, message: "" };
  }

  if (action === "shell") {
    // When editing is restricted in this node, block shell file writes too.
    if (!kinds.includes("any") && res.some(isFileWrite)) {
      return { deny: true, message: `[superpowers-controller] ${state.node}: shell file writes are disabled` };
    }
    if (wf.commitBlocked?.includes(state.node) && res.some(isCommitPush)) {
      return { deny: true, message: `[superpowers-controller] ${state.node}: git commit/push is disabled` };
    }
    return { deny: false, message: "" };
  }

  return { deny: false, message: "" };
}
