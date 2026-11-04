export const NAVIGATION_MODES = ["board", "tui", "none"];

export const DEFAULT_CONFIG = {
  navigation: "board",
  nodeIsolation: { verify: "subagent", review: "subagent", parallel: true },
};

function pickNavigation(value) {
  return NAVIGATION_MODES.includes(value) ? value : "board";
}

function pickIsolation(value) {
  return value === "inline" ? "inline" : "subagent";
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
  };
}

export function resolveConfig(ctx) {
  return normalizeConfig(ctx?.options ?? {});
}
