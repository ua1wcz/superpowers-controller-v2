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

const EVIDENCE_LINE_LIMIT = 160;

const REPORT_KEYS = ["report", "reportPath", "path", "file", "filePath"];

export function nodeStatus(state, node) {
  const nodes = nodesOf(state.workflow);
  if (!nodes) return "pending";
  const i = nodes.indexOf(node);
  const cur = nodes.indexOf(state.node);
  if (i < cur) return "done";
  if (i === cur) return "current";
  return "pending";
}

function safeStringify(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// Compact one-line summary of a node's evidence: prefer a verdict/summary
// string when present, otherwise serialize the object; cap at 160 chars.
function summarizeEvidence(evidence) {
  let text;
  if (evidence && typeof evidence === "object" && !Array.isArray(evidence)) {
    const key = evidence.verdict ?? evidence.summary;
    text = typeof key === "string" && key.length > 0 ? key : safeStringify(evidence);
  } else {
    text = safeStringify(evidence);
  }
  if (typeof text !== "string") text = String(text);
  // Collapse line breaks and runs of whitespace so a multi-line verdict/summary
  // still renders as one compact line per node.
  text = text.replace(/\s+/g, " ").trim();
  if (text.length <= EVIDENCE_LINE_LIMIT) return text;
  return text.slice(0, EVIDENCE_LINE_LIMIT - 3) + "...";
}

// Best-effort path to a saved full report, if the evidence carries one.
function reportPathOf(evidence) {
  if (!evidence || typeof evidence !== "object") return undefined;
  for (const key of REPORT_KEYS) {
    const v = evidence[key];
    if (typeof v === "string" && v.length > 0) return v;
  }
  return undefined;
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
    if (evidence === undefined) continue;
    const report = reportPathOf(evidence);
    const suffix = report ? ` (отчёт: ${report.replace(/\s+/g, " ").trim()})` : "";
    lines.push(`- ${node}: ${summarizeEvidence(evidence)}${suffix}`);
  }

  return lines.join("\n").trim();
}
