# superpowers-controller-v2

A minimal OpenCode V2 plugin that brings back the stateful `superpowers-controller` workflow — hard permission gates, per-worktree state persistence, and node isolation — using OpenCode's native V2 primitives (`ctx.storage`, `ctx.permission.hook`, `ctx.session`).

## Workflows

| Workflow | Nodes |
|---|---|
| `bugfix` | reproduce → fix → verify → review → finish |
| `feature` | spec → plan → implement → verify → review → finish |
| `qa-slice` | test → verify → evidence → review → deliver → finish |

Each node has a gate: it defines which file kinds may be edited (`any` / `test` / `doc` / none) and whether `git commit`/`push` is blocked. The plugin **physically blocks** edits or commands that don't match the current node.

## How it works

- **State** — `ctx.storage` keyed by project directory, so a workflow resumes where you stopped and parallel worktrees stay isolated.
- **Hard gates** — `ctx.permission.hook("evaluate")` → `effect: "deny"` at the action level (not tool level), so the model can't work around an edit block by switching tools.
- **Node isolation** — each node's work runs in a fresh `subagent` (child session).
- **Tools** — `sp_start` / `sp_status` / `sp_report` / `sp_cancel` drive the workflow; the plugin enforces transitions and gates.

## Install

Add the plugin to `~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "plugins": [
    "/path/to/superpowers-controller-v2"
  ]
}
```

Config changes apply without a restart (OpenCode watches config files).

## Usage

Ask for a bugfix / feature / QA slice, and the controller drives the workflow. The `superpowers-controller` skill documents the nodes.

Drive it explicitly:

- `sp_start` — begin or resume a workflow (`bugfix` | `feature` | `qa-slice`)
- `sp_status` — show the current node and evidence
- `sp_report` — complete the current node with evidence and advance
- `sp_cancel` — cancel and clear state

### Auto-invoke (optional orchestrator agent)

By default the controller is opt-in (you call `sp_start` explicitly). To get the "say 'fix this' and it runs the workflow automatically" behavior, install the orchestrator agent:

1. Copy `agents/superpowers-agent.md` to `~/.config/opencode/agent/`.
2. Set `"default_agent": "superpowers-agent"` in `~/.config/opencode/opencode.jsonc`.

The agent classifies the request (bugfix / feature / qa-slice) and starts the workflow automatically.

## Development

```bash
node --test
```

Pure logic (`workflows`, `state`, `gates`, `storage`, `tools`, `skill`) is unit-tested; plugin wiring is covered by integration smoke tests against a real OpenCode server.
