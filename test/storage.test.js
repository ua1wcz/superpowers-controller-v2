import test from "node:test";
import assert from "node:assert/strict";
import { getState, setState, clearState } from "../lib/storage.js";
import { initialState } from "../lib/state.js";

function mockCtx() {
  const store = new Map();
  return {
    storage: {
      get: async (k) => store.get(k),
      set: async (k, v) => store.set(k, v),
      remove: async (k) => store.delete(k),
    },
  };
}

test("set then get round-trips by directory", async () => {
  const ctx = mockCtx();
  const s = initialState("bugfix");
  await setState(ctx, "/proj", s);
  assert.deepEqual(await getState(ctx, "/proj"), s);
  assert.equal(await getState(ctx, "/other"), null);
});
test("clear removes state", async () => {
  const ctx = mockCtx();
  await setState(ctx, "/proj", initialState("bugfix"));
  await clearState(ctx, "/proj");
  assert.equal(await getState(ctx, "/proj"), null);
});
test("getState returns null for invalid persisted state", async () => {
  const ctx = mockCtx();
  await ctx.storage.set("state/" + encodeURIComponent("/proj"), { garbage: true });
  assert.equal(await getState(ctx, "/proj"), null);
});
