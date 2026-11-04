import { nodesOf } from "./workflows.js";

const STATUS = {
  done: "✅ done",
  current: "▶ current",
  pending: "⬜ pending",
};

const TIMELINE = {
  done: "✓",
  current: "▶",
  pending: "·",
};

export function nodeStatus(state, node) {
  const nodes = nodesOf(state.workflow);
  if (!nodes) return "pending";
  const i = nodes.indexOf(node);
  const cur = nodes.indexOf(state.node);
  if (i < cur) return "done";
  if (i === cur) return "current";
  return "pending";
}

function prettyEvidence(evidence) {
  try {
    return JSON.stringify(evidence, null, 2);
  } catch {
    return String(evidence);
  }
}

export function renderBoard(state) {
  if (!state) return "no active workflow";
  const nodes = nodesOf(state.workflow) ?? [];
  const currentIdx = nodes.indexOf(state.node);

  const lines = [];
  lines.push(`## superpowers board — ${state.workflow}`);
  lines.push("");
  lines.push("| node | status |");
  lines.push("|------|--------|");
  for (const node of nodes) {
    lines.push(`| ${node} | ${STATUS[nodeStatus(state, node)]} |`);
  }
  lines.push("");
  lines.push(`**Progress:** ${currentIdx + 1}/${nodes.length}`);
  lines.push("");
  lines.push("`" + nodes.map((n) => TIMELINE[nodeStatus(state, n)]).join("  ") + "`");
  lines.push("");

  for (const node of nodes) {
    const evidence = state.evidence?.[node];
    if (evidence !== undefined) {
      lines.push(`<details>`);
      lines.push(`<summary>evidence — ${node}</summary>`);
      lines.push("");
      lines.push("```json");
      lines.push(prettyEvidence(evidence));
      lines.push("```");
      lines.push("</details>");
      lines.push("");
    }
  }

  return lines.join("\n").trim();
}
