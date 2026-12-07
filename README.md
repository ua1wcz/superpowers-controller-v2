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
- **Node isolation** — each node's work runs in a fresh sub-session (`sp_dispatch`) that shares the working directory, so the directory-keyed gates still apply. `verify`/`review` always use a fresh subagent; independent nodes run in parallel.
- **Navigation** — `sp_status` renders a board (node list + status + progress + compact one-line evidence) or plain text, switched by config.
- **Tools** — `sp_start` / `sp_status` / `sp_report` / `sp_cancel` / `sp_dispatch` / `sp_board` drive the workflow; the plugin enforces transitions and gates.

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

## Configuration

Pass plugin options to select the navigation mode and node-isolation policy:

```jsonc
{
  "plugins": [
    {
      "package": "/path/to/superpowers-controller-v2",
      "options": {
        "navigation": "board",           // "board" | "tui" | "none" (default "board")
        "nodeIsolation": {
          "verify": "subagent",          // "subagent" | "inline"
          "review": "subagent",
          "parallel": true
        }
      }
    }
  ]
}
```

- `navigation: "board"` (default) — `sp_status` renders a board: node list with
  status (done / current / pending), a progress timeline, and each completed
  node's evidence as a compact one-line summary (the node's `verdict`/`summary`,
  up to ~160 chars). When a node's evidence carries a saved report path, that
  path is appended to the line; the full report text lives on disk under
  `.superpowers/reports/<workflow>/<node>-*.md` (written by `sp_dispatch` when a
  result exceeds `maxChars`). `sp_board` always renders this board regardless of
  the setting.
- `navigation: "none"` — `sp_status` prints a compact text/JSON summary.
- `navigation: "tui"` — reserved for a full interactive TUI (hotkeys/arrows);
  it currently renders the same board. Full TUI is a separate, deferred piece of
  work.

## Usage

Ask for a bugfix / feature / QA slice, and the controller drives the workflow. The `superpowers-controller` skill documents the nodes.

Drive it explicitly:

- `sp_start` — begin or resume a workflow (`bugfix` | `feature` | `qa-slice`)
- `sp_status` — show the current node and evidence (board or text, per config)
- `sp_report` — complete the current node with evidence and advance
- `sp_cancel` — cancel and clear state
- `sp_dispatch` — run a task in a fresh sub-session (isolated context) sharing this directory
- `sp_board` — render the workflow board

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
