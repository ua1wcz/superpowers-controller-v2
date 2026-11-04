import test from "node:test";
import assert from "node:assert/strict";
import { dispatchNode, extractAssistantText, spDispatch } from "../lib/dispatch.js";

function mockSessionCtx({ contextResult, contextThrows = false } = {}) {
  const calls = [];
  const session = {
    create: async (input) => {
      calls.push(["create", input]);
      return { id: "child-1", location: { directory: input?.location?.directory } };
    },
    prompt: async (input) => {
      calls.push(["prompt", input]);
      return { id: "m1", sessionID: input.sessionID, type: "user", payload: { text: input.text } };
    },
    wait: async (input) => {
      calls.push(["wait", input]);
    },
    context: async (input) => {
      calls.push(["context", input]);
      if (contextThrows) throw new Error("boom");
      return (
        contextResult ?? [
          { type: "user", text: "the task" },
          {
            type: "assistant",
            content: [
              { type: "reasoning", text: "thinking…" },
              { type: "text", text: "done-result" },
            ],
          },
        ]
      );
    },
    remove: async (input) => {
      calls.push(["remove", input]);
    },
  };
  return { session, calls };
}

test("extractAssistantText returns the last assistant text, skipping reasoning", () => {
  const messages = [
    { type: "user", text: "hi" },
    { type: "assistant", content: [{ type: "reasoning", text: "r" }, { type: "text", text: "first" }] },
    { type: "assistant", content: [{ type: "text", text: "second" }] },
  ];
  assert.equal(extractAssistantText(messages), "second");
});

test("extractAssistantText handles { data: [...] } wrapper and empty", () => {
  assert.equal(extractAssistantText({ data: [{ type: "assistant", content: [{ type: "text", text: "x" }] }] }), "x");
  assert.equal(extractAssistantText([]), "");
  assert.equal(extractAssistantText([{ type: "user", text: "no assistant" }]), "");
});

test("dispatchNode: create→prompt→wait→context→remove with explicit directory", async () => {
  const { session, calls } = mockSessionCtx();
  const result = await dispatchNode({ session }, "/proj", "do the thing");

  assert.equal(result, "done-result");
  assert.deepEqual(calls.map((c) => c[0]), ["create", "prompt", "wait", "context", "remove"]);

  const [, createInput] = calls[0];
  assert.equal(createInput.location.directory, "/proj");

  const [, promptInput] = calls[1];
  assert.equal(promptInput.sessionID, "child-1");
  assert.equal(promptInput.text, "do the thing");

  assert.equal(calls[2][1].sessionID, "child-1");
  assert.equal(calls[3][1].sessionID, "child-1");
  assert.equal(calls[4][1].sessionID, "child-1");
});

test("dispatchNode: remove runs even when context throws, then rethrows", async () => {
  const { session, calls } = mockSessionCtx({ contextThrows: true });
  await assert.rejects(() => dispatchNode({ session }, "/proj", "x"));
  assert.equal(calls[calls.length - 1][0], "remove");
});

test("spDispatch is a tool that dispatches via context.directory", async () => {
  const { session, calls } = mockSessionCtx();
  const tool = spDispatch({ session });
  assert.equal(tool.name, "sp_dispatch");

  const out = await tool.execute({ task: "review the diff" }, { directory: "/proj" });
  assert.equal(out.content, "done-result");
  assert.equal(calls[0][1].location.directory, "/proj");
  assert.equal(calls[1][1].text, "review the diff");
});
