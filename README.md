# wireflow (`wf`)

**Local-first AI wireframing & brand-guideline preface tool with a portable `wf/` brain.**

Built to replace SaaS/Figma MCP quota limits and manual JSON copy-paste:
- **Pre-code HTML + brand-token wireframes** — fast and token-cheap for AI agents to edit.
- **Click-to-comment browser board (`wf serve`)** — drop `(x%, y%)` pins directly on sandboxed screen frames; saves straight to `wf/comments.json`.
- **Agent-agnostic CLI (`wf`)** — works with Antigravity, Claude, Cursor, or any terminal/IDE agent.
- **Atomic Changelog (`wf resolve`)** — marks comments resolved and updates `wf/CHANGELOG.md` in one step.

---

## Quickstart

```bash
# 1. Build locally (or install globally via npm link)
npm install
npm run build

# 2. Initialize a wf/ brain in any project
# (On Windows, use `wflow` or `wireflow` to avoid colliding with Windows Firewall `WF.msc`)
wflow init --name "MyApp"

# 3. Open the local wireframe board
wflow serve
```

### Typical AI Loop
1. Run `wf serve` and switch to **Comment Mode** in the browser to drop pins on any screen.
2. Tell your AI agent to check `wf comments --open` (or `wf status`).
3. The agent edits `wf/screens/*.html` using CSS variables from `wf/brand.json` (`--wf-color-primary`, etc.)—your browser live-reloads via SSE.
4. The agent runs `wf resolve c-001 --summary "Made CTA full-width"`, atomically updating `wf/comments.json` and `wf/CHANGELOG.md`.

---

## CLI Commands

| Command | Description |
| :--- | :--- |
| `wf init [--name <name>] [--template <name>] [--force]` | Scaffolds `<project>/wf/` and registers the project in `~/.wf/registry.json`. |
| `wf serve [--port 4321] [--no-open]` | Starts the local `127.0.0.1` HTTP + SSE server and opens the board UI. |
| `wf status [--json]` | Prints a compact summary (screens, open comments, last changelog entry). |
| `wf comments [--open \| --all] [--screen <file>] [--json]` | Lists comments (defaults to `--open` to keep AI context small). |
| `wf resolve <id> --summary "<note>"` | Atomically resolves a comment and appends an entry to `wf/CHANGELOG.md`. |
| `wf list [--json]` | Lists registered projects from `~/.wf/registry.json`. |

---

## Brain Layout

```text
<project>/
└── wf/
    ├── AGENTS.md         # Agent instructions (<30 lines)
    ├── index.md          # Entry point (<50 lines)
    ├── CHANGELOG.md      # Append-only decision & change log
    ├── brand.json        # Colors, typography, radius tokens -> injected as --wf-* CSS vars
    ├── flows.json        # Frame positions & screen-to-screen edges
    ├── comments.json     # Open & resolved pin comments
    └── screens/          # Compact semantic HTML screens
```

Optional global brain at `~/.wf/` stores `registry.json` (project list) and `templates/` (`wf init --template <name>`).

---

## Development & Binary Build

```bash
npm run typecheck   # tsc --noEmit
npm run build       # builds single-file dist/ui/index.html + dist/cli/index.js
npm test            # vitest run
npm run build:binary # compiles standalone binary via Bun (dist/wf)
```
