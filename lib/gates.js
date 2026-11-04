export function isTestPath(path) {
  if (typeof path !== "string") return false;
  return /(^|\/)(tests?|spec|__tests__)(\/|$)/.test(path) || /(\.|_)(test|spec)\./.test(path);
}

export function isCommitPush(command) {
  if (typeof command !== "string") return false;
  return /\bgit\s+(commit|push)\b/.test(command);
}

export function isFileWrite(command) {
  if (typeof command !== "string") return false;
  return />+\s*(?!&|\/dev\/null\b)[^&\s>]/.test(command);
}

const EDIT_BLOCKED_NODES = new Set(["verify", "review"]);
const SHELL_GATED_NODES = new Set(["verify", "review"]);

function normalizeResources(resources) {
  if (Array.isArray(resources)) return resources;
  if (typeof resources === "string") return [resources];
  return [];
}

export function computeGate(state, action, resources) {
  if (!state) return { deny: false, message: "" };
  const res = normalizeResources(resources);

  if (action === "edit") {
    if (state.node === "reproduce") {
      if (res.some((p) => !isTestPath(p))) {
        return { deny: true, message: "[superpowers-controller] reproduce: only test files may be edited" };
      }
      return { deny: false, message: "" };
    }
    if (EDIT_BLOCKED_NODES.has(state.node)) {
      return { deny: true, message: `[superpowers-controller] editing disabled in node "${state.node}"` };
    }
    return { deny: false, message: "" };
  }

  if (action === "shell") {
    if (state.node === "reproduce") {
      if (res.some(isFileWrite)) {
        return { deny: true, message: "[superpowers-controller] reproduce: shell file writes are disabled (only test files may be edited)" };
      }
      return { deny: false, message: "" };
    }
    if (SHELL_GATED_NODES.has(state.node) && res.some(isCommitPush)) {
      return { deny: true, message: `[superpowers-controller] git commit/push disabled in node "${state.node}"` };
    }
    return { deny: false, message: "" };
  }

  return { deny: false, message: "" };
}
