// Node isolation: run a task in a fresh child session that shares the working
// directory, so directory-keyed state and permission gates apply to it.
//
// Mechanics (verified by spike, see docs/superpowers/spikes/2026-11-05-ctx-session-spike.md):
//   create({ location: { directory } }) -> prompt -> wait -> context -> remove.
// `wait` returns void (it only blocks); the result is read from `context`.
//
// The child session's model is set explicitly: OpenCode does NOT inherit the
// parent session's model by default (a child without a model falls back to the
// session default, which on some deployments is privacy-blocked). We either
// switch to the caller-specified agent/model, or copy the parent session's model.

import fs from "node:fs";
import path from "node:path";
import { getState } from "./storage.js";
import { resolveConfig, resolveAgentForNode } from "./config.js";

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

// The OpenCode v2.4.2 plugin context's `ctx.session` is a SessionContext
// namespace with no `id`/`current` field, so the reliable source of the parent
// session ID is the tool execution context (`context.sessionID`), threaded in
// by `spDispatch` as `parentSessionID`. `ctx.session.id`/`current` are checked
// defensively in case a future SDK exposes them.
function resolveParentSessionID(ctx, options) {
  return options?.parentSessionID ?? ctx?.session?.id ?? ctx?.session?.current?.id;
}

// OpenCode's account default model (beam-contributor) is blocked by the org
// privacy policy, so a child session must never fall back to it. When a
// dispatch has no agent, no caller model, and no usable parent model, pin this
// safe model so the child always runs.
export const DEFAULT_DISPATCH_MODEL = {
  providerID: "deepseek",
  id: "deepseek-v4-pro",
  variant: "low",
};

export async function dispatchNode(ctx, directory, task, { title, agent, model, parentSessionID } = {}) {
  let sessionID;
  try {
    const created = await ctx.session.create({
      title: title ?? `superpowers: ${(task ?? "").slice(0, 48)}`,
      location: { directory },
    });
    sessionID = created.id;
    if (agent) {
      // The agent owns its model (spike S1.5/S3): switching the model after
      // switchAgent would overwrite the agent's model with the parent's. So when
      // an agent is set we switch the agent ONLY — never the model, even if an
      // explicit model was also passed.
      await ctx.session.switchAgent({ sessionID, agent });
    } else {
      // No agent: use the caller's explicit model, else inherit the parent
      // session's model (never OpenCode's account default). If the parent has no
      // model either (info.model === null when the parent agent owns its model,
      // spike S1.5), fall back to DEFAULT_DISPATCH_MODEL rather than letting the
      // child silently pick the privacy-blocked default.
      let effectiveModel = model;
      if (!effectiveModel) {
        const parentID = resolveParentSessionID(ctx, { parentSessionID });
        if (parentID) {
          try {
            const info = await ctx.session.get({ sessionID: parentID });
            effectiveModel = info?.model;
          } catch {
            // continue with the fallback below
          }
        }
      }
      if (!effectiveModel?.id) {
        effectiveModel = DEFAULT_DISPATCH_MODEL;
      }
      await ctx.session.switchModel({ sessionID, model: effectiveModel });
    }
    await ctx.session.prompt({ sessionID, text: task });
    await ctx.session.wait({ sessionID });
    const messages = await ctx.session.context({ sessionID });
    const text = extractAssistantText(messages);
    if (text) return text;

    // No usable text. A failed child reports its failure as finish:"error" on
    // the last assistant message (spike S1.1: content:[], error:{type,message,
    // status}), so surface that message; otherwise the child simply produced
    // nothing and we say so clearly instead of returning an empty string.
    const list = Array.isArray(messages) ? messages : messages?.data ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (m?.type === "assistant") {
        if (m.finish === "error" && m.error?.message) {
          throw new Error(`sp_dispatch: child failed: ${m.error.message}`);
        }
        break;
      }
    }
    throw new Error("sp_dispatch: child produced no text (empty result)");
  } finally {
    if (sessionID) {
      try {
        await ctx.session.remove({ sessionID });
      } catch {
        // best-effort cleanup; do not mask the primary result/error
      }
    }
  }
}

// Cap a dispatch result: if it exceeds maxChars, write the full text to
// <directory>/.superpowers/reports/<workflow>/<node>-<timestamp>.md and return
// the first maxChars plus a marker pointing at the report (the marker is the
// repo-relative path, so it stays valid regardless of the process CWD). Never
// loses data — if the write fails (e.g. no permissions), the full result is
// returned uncut.
export function applyCap(result, { directory, workflow = "unknown", node = "unknown", maxChars = 8000 } = {}) {
  if (typeof result !== "string" || result.length <= maxChars) return result;
  const ts = new Date().toISOString().replace(/[:.]/g, "-") + "-" + Math.random().toString(36).slice(2, 8);
  const relPath = path.join(".superpowers", "reports", workflow, `${node}-${ts}.md`);
  const absPath = directory ? path.join(directory, relPath) : relPath;
  try {
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, result);
  } catch {
    return result;
  }
  return result.slice(0, maxChars) + `\n\n[truncated; full report: ${relPath}]`;
}

export function spDispatch(ctx) {
  return {
    name: "sp_dispatch",
    description:
      "Run a task in a fresh sub-session (isolated context) that shares this working directory, and return its final text result (capped to maxChars; the full text is saved to .superpowers/reports). The sub-session's agent is resolved from the current workflow node (or input.agent); without an agent it inherits this session's model. Use for verify/review (fresh, unbiased) and for parallel independent nodes.",
    input: {
      type: "object",
      properties: {
        task: { type: "string", description: "The task prompt to run in the sub-session." },
        title: { type: "string", description: "Optional title for the sub-session." },
        agent: { type: "string", description: "Optional agent to run the sub-session with." },
        model: {
          type: "object",
          description: "Optional model to run the sub-session with.",
          properties: {
            providerID: { type: "string" },
            id: { type: "string" },
            variant: { type: "string" },
          },
          required: ["providerID", "id"],
        },
        maxChars: {
          type: "number",
          description:
            "Cap the returned text at this many characters; the full text is saved to .superpowers/reports. Default 8000.",
        },
      },
      required: ["task"],
    },
    execute: async (input, context) => {
      const directory = dirOf(ctx, context);
      if (!directory) throw new Error("sp_dispatch: no working directory resolved");
      const state = await getState(ctx, directory);
      const config = resolveConfig(ctx);
      const agent = input.agent ?? resolveAgentForNode(config, state?.workflow, state?.node);
      const result = await dispatchNode(ctx, directory, input.task, {
        title: input.title,
        agent,
        model: input.model,
        parentSessionID: context?.sessionID,
      });
      const mc = Number(input.maxChars);
      const maxChars = Number.isFinite(mc) && mc > 0 ? Math.floor(mc) : 8000;
      return {
        content: applyCap(result, {
          directory,
          workflow: state?.workflow ?? "unknown",
          node: state?.node ?? "unknown",
          maxChars,
        }),
      };
    },
  };
}
