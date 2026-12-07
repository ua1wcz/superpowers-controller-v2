export const NAVIGATION_MODES = ["board", "tui", "none"];

export const DEFAULT_CONFIG = {
  navigation: "board",
  nodeIsolation: { verify: "subagent", review: "subagent", parallel: true },
  nodeAgents: {
    // bugfix
    reproduce: "sp-repro",
    fix: "sp-impl",
    verify: "sp-review",
    review: "sp-review",
    finish: "sp-mech",
    // feature
    spec: "sp-impl",
    plan: "sp-impl",
    implement: "sp-impl",
    // qa-slice
    test: "sp-mech",
    evidence: "sp-mech",
    deliver: "sp-mech",
  },
};

function pickNavigation(value) {
  return NAVIGATION_MODES.includes(value) ? value : "board";
}

function pickIsolation(value) {
  return value === "inline" ? "inline" : "subagent";
}

// Keep only string-valued nodeAgents overrides; everything else is dropped.
function pickNodeAgents(value) {
  const out = {};
  if (value && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      if (typeof v === "string") out[key] = v;
    }
  }
  return out;
}

export function normalizeConfig(options = {}) {
  const ni = options.nodeIsolation ?? {};
  return {
    navigation: pickNavigation(options.navigation),
    nodeIsolation: {
      verify: pickIsolation(ni.verify),
      review: pickIsolation(ni.review),
      parallel: ni.parallel !== false,
    },
    nodeAgents: { ...DEFAULT_CONFIG.nodeAgents, ...pickNodeAgents(options.nodeAgents) },
  };
}

// Resolve the agent for a node; `workflow` is accepted for call-site clarity
// (the mapping is keyed by node name only). Returns a string or undefined.
export function resolveAgentForNode(config, workflow, node) {
  return config?.nodeAgents?.[node];
}

// Whether node-agent registration succeeded during setup. When it fails, default
// node routing must be disabled: resolveAgentForNode would otherwise select
// unregistered sp-* agents and break dispatch at switchAgent.
let nodeAgentsRegistered = true;

export function setNodeAgentsRegistered(value) {
  nodeAgentsRegistered = value;
}

export function resolveConfig(ctx) {
  const config = normalizeConfig(ctx?.options ?? {});
  if (!nodeAgentsRegistered) config.nodeAgents = {};
  return config;
}
