// Node isolation: run a task in a fresh child session that shares the working
// directory, so directory-keyed state and permission gates apply to it.
//
// Mechanics (verified by spike, see docs/superpowers/spikes/2026-11-05-ctx-session-spike.md):
//   create({ location: { directory } }) -> prompt -> wait -> context -> remove.
// `wait` returns void (it only blocks); the result is read from `context`.

const dirOf = (ctx, context) => context?.directory ?? context?.worktree ?? ctx?.location?.directory;

export function extractAssistantText(messages) {
  const list = Array.isArray(messages) ? messages : messages?.data ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (m?.type === "assistant" && Array.isArray(m.content)) {
      const text = m.content
        .filter((c) => c?.type === "text")
        .map((c) => (typeof c.text === "string" ? c.text : ""))
        .join("")
        .trim();
      if (text) return text;
    }
  }
  return "";
}

export async function dispatchNode(ctx, directory, task, { title } = {}) {
  const created = await ctx.session.create({
    title: title ?? `superpowers: ${(task ?? "").slice(0, 48)}`,
    location: { directory },
  });
  const sessionID = created.id;
  try {
    await ctx.session.prompt({ sessionID, text: task });
    await ctx.session.wait({ sessionID });
    const messages = await ctx.session.context({ sessionID });
    return extractAssistantText(messages);
  } finally {
    try {
      await ctx.session.remove({ sessionID });
    } catch {
      // best-effort cleanup; do not mask the primary result/error
    }
  }
}

export function spDispatch(ctx) {
  return {
    name: "sp_dispatch",
    description:
      "Run a task in a fresh sub-session (isolated context) that shares this working directory, and return its final text result. Use for verify/review (fresh, unbiased) and for parallel independent nodes.",
    input: {
      type: "object",
      properties: {
        task: { type: "string", description: "The task prompt to run in the sub-session." },
        title: { type: "string", description: "Optional title for the sub-session." },
      },
      required: ["task"],
    },
    execute: async (input, context) => {
      const directory = dirOf(ctx, context);
      if (!directory) throw new Error("sp_dispatch: no working directory resolved");
      const result = await dispatchNode(ctx, directory, input.task, { title: input.title });
      return { content: result };
    },
  };
}
