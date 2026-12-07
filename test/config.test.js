import test from "node:test";
import assert from "node:assert/strict";
import { normalizeConfig, resolveConfig, resolveAgentForNode, DEFAULT_CONFIG, setNodeAgentsRegistered } from "../lib/config.js";

test("normalizeConfig defaults to board + subagent isolation + nodeAgents", () => {
  assert.deepEqual(normalizeConfig({}), {
    navigation: "board",
    nodeIsolation: { verify: "subagent", review: "subagent", parallel: true },
    nodeAgents: DEFAULT_CONFIG.nodeAgents,
  });
});

test("normalizeConfig preserves valid navigation modes", () => {
  assert.equal(normalizeConfig({ navigation: "none" }).navigation, "none");
  assert.equal(normalizeConfig({ navigation: "tui" }).navigation, "tui");
  assert.equal(normalizeConfig({ navigation: "board" }).navigation, "board");
});

test("normalizeConfig coerces invalid navigation to board", () => {
  assert.equal(normalizeConfig({ navigation: "banana" }).navigation, "board");
  assert.equal(normalizeConfig({ navigation: 42 }).navigation, "board");
});

test("normalizeConfig reads nodeIsolation overrides", () => {
  assert.deepEqual(
    normalizeConfig({ nodeIsolation: { verify: "inline", review: "subagent", parallel: false } }).nodeIsolation,
    { verify: "inline", review: "subagent", parallel: false },
  );
  // unknown verify/review values fall back to subagent
  assert.deepEqual(normalizeConfig({ nodeIsolation: { verify: "wat" } }).nodeIsolation, {
    verify: "subagent",
    review: "subagent",
    parallel: true,
  });
});

test("resolveConfig reads ctx.options and tolerates missing ctx", () => {
  assert.equal(resolveConfig({ options: { navigation: "none" } }).navigation, "none");
  assert.equal(resolveConfig({}).navigation, "board");
  assert.equal(resolveConfig(undefined).navigation, "board");
});

test("nodeAgents defaults resolve each node to its agent", () => {
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "bugfix", "reproduce"), "sp-repro");
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "bugfix", "fix"), "sp-impl");
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "bugfix", "verify"), "sp-review");
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "bugfix", "review"), "sp-review");
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "bugfix", "finish"), "sp-mech");
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "feature", "spec"), "sp-impl");
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "feature", "plan"), "sp-impl");
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "feature", "implement"), "sp-impl");
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "qa-slice", "test"), "sp-mech");
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "qa-slice", "evidence"), "sp-mech");
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "qa-slice", "deliver"), "sp-mech");
});

test("normalizeConfig merges partial nodeAgents overrides onto defaults", () => {
  const config = normalizeConfig({ nodeAgents: { fix: "sp-other" } });
  assert.equal(config.nodeAgents.fix, "sp-other");
  assert.equal(config.nodeAgents.reproduce, "sp-repro", "untouched node keeps its default");
});

test("normalizeConfig drops non-string nodeAgents values", () => {
  const config = normalizeConfig({
    nodeAgents: { fix: 42, verify: null, review: "sp-review", evidence: undefined },
  });
  assert.equal(config.nodeAgents.review, "sp-review", "string value kept");
  assert.equal(config.nodeAgents.fix, "sp-impl", "number dropped -> default");
  assert.equal(config.nodeAgents.verify, "sp-review", "null dropped -> default");
});

test("resolveAgentForNode returns undefined for an unknown node", () => {
  assert.equal(resolveAgentForNode(DEFAULT_CONFIG, "bugfix", "bogus"), undefined);
  assert.equal(resolveAgentForNode(normalizeConfig({}), "bugfix", "bogus"), undefined);
});

test("resolveConfig disables node routing when registration failed", () => {
  setNodeAgentsRegistered(false);
  const config = resolveConfig({});
  assert.deepEqual(config.nodeAgents, {}, "nodeAgents emptied when registration failed");
  assert.equal(resolveAgentForNode(config, "bugfix", "verify"), undefined, "no sp-* agent selected");
  setNodeAgentsRegistered(true); // reset for other tests
});
