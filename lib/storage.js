import { stateKey, isState } from "./state.js";

export async function getState(ctx, directory) {
  const v = await ctx.storage.get(stateKey(directory));
  return isState(v) ? v : null;
}

export async function setState(ctx, directory, state) {
  await ctx.storage.set(stateKey(directory), state);
}

export async function clearState(ctx, directory) {
  await ctx.storage.remove(stateKey(directory));
}
