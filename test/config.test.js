import test from "node:test";
import assert from "node:assert/strict";
import { normalizeConfig, resolveConfig } from "../lib/config.js";

test("normalizeConfig defaults to board + subagent isolation", () => {
  assert.deepEqual(normalizeConfig({}), {
    navigation: "board",
    nodeIsolation: { verify: "subagent", review: "subagent", parallel: true },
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
