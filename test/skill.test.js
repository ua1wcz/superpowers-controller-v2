import test from "node:test";
import assert from "node:assert/strict";
import { registerSkill, controllerSkill, CONTROLLER_SKILL_ID } from "../lib/skill.js";

test("skill has id and mentions nodes/tools/isolation", () => {
  const skill = controllerSkill();
  assert.equal(skill.id, CONTROLLER_SKILL_ID);
  for (const node of ["reproduce", "fix", "verify", "review", "finish", "spec", "plan", "implement", "test", "evidence", "deliver"]) {
    assert.ok(skill.content.includes(node), `mentions node ${node}`);
  }
  for (const tool of ["sp_status", "sp_start", "sp_report", "sp_cancel", "sp_dispatch", "sp_board"]) {
    assert.ok(skill.content.includes(tool), `mentions tool ${tool}`);
  }
  assert.ok(skill.content.includes("subagent"), "mentions subagent isolation");
  assert.ok(skill.content.includes("fresh subagent"), "mandates fresh subagent for verify/review");
  assert.ok(skill.content.includes("PARALLEL"), "mandates parallel subagents for independent nodes");
  assert.ok(skill.content.includes("LEAN"), "mandates lean orchestrator context");
});

test("registerSkill adds via skill.transform", async () => {
  const added = [];
  const ctx = {
    skill: {
      transform: async (fn) => {
        fn({ add: (s) => added.push(s) });
      },
    },
  };
  await registerSkill(ctx);
  assert.equal(added.length, 1);
  assert.equal(added[0].id, CONTROLLER_SKILL_ID);
});
