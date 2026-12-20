# `wireflow` (`wf`) — Technical Specification (v1)

> **Status:** Ready to Scaffold (Tech Lead Architecture & Spec)  
> **Package / Repo:** `wireflow` (`wf` CLI binary)  
> **Stack:** TypeScript (Node 20+ / Bun), Vite + React (`vite-plugin-singlefile`), `npx` + optional `bun build --compile` single binary  
> **Scope:** Local-first pre-code wireframing + brand-token preface + click-to-comment loop + portable `wf/` brain

---

## 1. Context & Constraints

- **Product Goal:** Replace Figma's free-tier MCP quota cap (20 calls/month) and eliminate manual JSON copy-paste between browser previews and AI agents.
- **Agent-Agnostic:** Must work out-of-the-box with Antigravity, Claude, Cursor, or any terminal/IDE agent via standard CLI commands (and optional `wf mcp` in v1.1).
- **Token-Cheap:** Agents must never ingest full history or raw canvas dumps. Progressive disclosure via `wf/index.md` (<50 lines) and filtered CLI outputs (`wf comments --open`).
- **Decoupled Core:** Separate the **Brain/Comment/Changelog core** from the **HTML Wireframe viewer** so the core can power future tools (e.g., Markdown/novel revision workflows).
- **No Heavy Runtime Assumptions:** Zero database; plain JSON + Markdown + HTML on disk, Git-friendly, and Obsidian-compatible.

---

## 2. Recommended Architecture

```text
┌─────────────────────────────────────────────────────────────────┐
│                         Engine (npm / binary)                   │
│                                                                 │
│  ┌──────────────┐   ┌───────────────────┐   ┌────────────────┐  │
│  │  CLI (`wf`)  │──▶│  Brain Core       │◀──│ Local Server   │  │
│  │  init/status │   │  (fs + schemas +  │   │ HTTP + SSE     │  │
│  │  comments/   │   │   atomic resolve) │   │ (/api/* + UI)  │  │
│  │  resolve     │   └─────────┬─────────┘   └───────┬────────┘  │
│  └──────────────┘             │                     │           │
└───────────────────────────────┼─────────────────────┼───────────┘
                                │ reads/writes        │ serves
                                ▼                     ▼
                    ┌───────────────────────┐   ┌───────────────┐
                    │   <project>/wf/       │   │  Browser UI   │
                    │   (Git-tracked brain) │   │  Multi-frame  │
                    └───────────────────────┘   │  canvas +     │
                                ▲               │  pin comments │
                    ┌───────────┴───────────┐   └───────────────┘
                    │   ~/.wf/ (Optional)   │
                    │   registry / templates│
                    └───────────────────────┘
```

### Engine Package Structure (Monorepo / Single Package)

```text
wireflow/
├── package.json               # "name": "wireflow", "bin": { "wf": "./dist/cli/index.js" }
├── tsconfig.json
├── vite.config.ts             # Vite + React + vite-plugin-singlefile -> dist/ui/index.html
├── src/
│   ├── core/                  # Reusable Brain/Comment/Changelog engine (viewer-agnostic)
│   │   ├── paths.ts           # Resolves <project>/wf/ and ~/.wf/
│   │   ├── schemas.ts         # Zod schemas & TypeScript types
│   │   ├── brain.ts           # init, status, atomic resolve -> CHANGELOG.md
│   │   └── registry.ts        # ~/.wf/registry.json & templates
│   ├── cli/                   # CLI entrypoint (`wf`)
│   │   └── index.ts           # init, serve, status, comments, resolve, list
│   ├── server/                # Local HTTP + SSE server
│   │   ├── http.ts            # REST API (/api/state, /api/comments, /api/screens/:id) + serves dist/ui/index.html
│   │   └── watcher.ts         # fs.watch on wf/ -> pushes SSE reload events to UI
│   └── ui/                    # Vite + React (TypeScript) Web UI (devDependencies only)
│       ├── index.html
│       ├── main.tsx
│       ├── App.tsx            # Pan/zoom frame board, brand preview, sandboxed <iframe> screens + pin overlay
│       └── styles.css
└── tests/
    └── brain.test.ts          # Unit tests for init, schemas, atomic resolve
```

---

## 3. Data Schemas (`<project>/wf/` & `~/.wf/`)

### 3.1 Repo-Local Brain (`<project>/wf/`)

```text
<project>/
└── wf/
    ├── AGENTS.md         # Short agent instructions (<30 lines): how to read & use `wf`
    ├── index.md          # <50 lines: project goal, active screens, routing table
    ├── CHANGELOG.md      # Append-only log of resolved changes & decisions
    ├── brand.json        # Brand guideline tokens (colors, fonts, spacing, radius)
    ├── flows.json        # Screen-to-screen connections & user flow notes
    ├── comments.json     # Open & resolved pin comments
    └── screens/          # Compact semantic HTML wireframe screens
        ├── 01-login.html
        └── 02-dashboard.html
```

#### `brand.json`
```json
{
  "name": "Project Name",
  "colors": {
    "bg": "#ffffff",
    "surface": "#f8fafc",
    "text": "#0f172a",
    "primary": "#2563eb",
    "border": "#cbd5e1"
  },
  "typography": {
    "fontFamily": "Inter, system-ui, sans-serif",
    "scale": { "sm": "0.875rem", "base": "1rem", "lg": "1.25rem", "xl": "1.5rem" }
  },
  "radius": { "sm": "4px", "md": "8px", "lg": "12px" },
  "notes": "Clean, high-contrast wireframe style."
}
```
*Server injects `brand.json` as CSS custom properties (`--wf-color-primary`, etc.) into every screen iframe/container automatically.*

#### `comments.json`
```json
{
  "version": 1,
  "comments": [
    {
      "id": "c-001",
      "screen": "01-login.html",
      "x": 42.5,
      "y": 68.0,
      "selector": "button.submit-btn",
      "body": "Make CTA full-width and add Google SSO button below.",
      "status": "open",
      "createdAt": "2026-12-20T15:00:00Z",
      "resolvedAt": null,
      "resolutionNote": null
    }
  ]
}
```
*Coordinates `x`, `y` are percentages (`0–100`) relative to the screen frame so pins stay accurate across zoom levels.*

#### `flows.json`
```json
{
  "version": 1,
  "screens": [
    { "id": "01-login.html", "title": "Login", "x": 0, "y": 0, "width": 390, "height": 844 },
    { "id": "02-dashboard.html", "title": "Dashboard", "x": 480, "y": 0, "width": 1280, "height": 800 }
  ],
  "edges": [
    { "from": "01-login.html", "to": "02-dashboard.html", "label": "On valid sign-in" }
  ]
}
```

### 3.2 Global Brain (`~/.wf/` — Optional)
- `registry.json`: `{ "projects": [{ "name": "my-app", "path": "C:/.../my-app", "lastOpened": "..." }] }`
- `templates/`: Reusable `brand.json` + starter `screens/` (`wf init --template <name>`).
- `config.json`: `{ "defaultPort": 4321 }`.

---

## 4. CLI & Server Contract

### CLI Commands (`wf ...`)

| Command | Behavior | Output / Side Effect |
| :--- | :--- | :--- |
| `wf init [--template <name>]` | Scaffolds `<project>/wf/` (`AGENTS.md`, `index.md`, `CHANGELOG.md`, `brand.json`, `flows.json`, `comments.json`, `screens/01-home.html`). Registers project in `~/.wf/registry.json`. | Fails safely if `wf/` already exists (unless `--force`). |
| `wf serve [--port 4321]` | Starts local HTTP + SSE server and opens browser to the wireframe board. Watches `wf/` for live reload. | Binds `127.0.0.1` only; auto-increments port if busy. |
| `wf status [--json]` | Prints project name, screen count, open comment count, and last changelog entry. | Tiny output (<15 lines) for cheap AI orientation. |
| `wf comments [--open \| --all] [--screen <file>] [--json]` | Lists comments (defaults to `--open`). | AI reads only unresolved work. |
| `wf resolve <id> --summary "<note>"` | **Atomic write-back:** marks comment `resolved` in `comments.json` and prepends/appends `- [YYYY-MM-DD] (<screen>) <summary> (#<id>)` to `CHANGELOG.md`. | Prevents `comments.json` and `CHANGELOG.md` from drifting. |
| `wf list` | Lists registered projects from `~/.wf/registry.json`. | Quick multi-project lookup. |

### Local Server Endpoints (`127.0.0.1:<port>`)
- `GET /` — Embedded Web UI.
- `GET /api/state` — Returns `brand.json`, `flows.json`, `comments.json`, `screens/` list, and `CHANGELOG.md`.
- `GET /api/screens/:name` — Returns raw HTML of a screen (with `brand.json` CSS vars injected).
- `POST /api/comments` — Creates a new pin comment (validates payload with Zod, writes `comments.json`).
- `PATCH /api/comments/:id` — Updates body, position, or status.
- `PATCH /api/flows` — Saves frame positions (`x`, `y`) when dragged on the board.
- `GET /api/events` — SSE stream notifying UI when files in `wf/` change on disk (e.g., when AI edits a screen or resolves a comment).

---

## 5. Failure Paths & Observability

- **Corrupt / Hand-Edited JSON:** Validate `comments.json`, `brand.json`, `flows.json` with Zod on read; return clear file + field error messages instead of crashing.
- **Concurrent Writes (UI + AI):** Write JSON files atomically (write to `<file>.tmp`, then `rename`) and debounce `fs.watch` events (100ms) so the UI doesn't flicker mid-write.
- **Missing `wf/` Directory:** Any `wf` command (except `init` and `list`) checks upward or current dir for `wf/` and exits with a clear message: `No wf/ directory found. Run "wf init" first.`
- **Security:** Server binds strictly to `127.0.0.1` (localhost only) and sanitizes `:name` screen paths against directory traversal (`..`).

---

## 6. Alternatives Considered

| Option | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- |
| **A. TypeScript (Node/Bun) + Static Web UI** | Single language across CLI, server, UI, and future MCP SDK; fast AI iteration; optional `bun build --compile` binary. | Compiled Bun binary is ~60–90 MB vs Go's ~12 MB. | **Selected** |
| **B. Go (`cobra` + `net/http` + `embed`)** | Tiny ~12 MB single binary; zero runtime deps. | Splits codebase into Go + JS/TS; Go MCP SDKs less mature. | Runner-up |
| **C. Excalidraw/Canvas JSON** | Freehand sketching feel. | Verbose JSON burns AI tokens; weak brand-token enforcement. | Rejected |

---

## 7. v1 Engineering Backlog (Dependency-Ordered)

- [x] **[T1] Project & Schema Foundation** *(Depends on: None | Complexity: Low)*
  - **Scope:** `package.json`, `tsconfig.json`, `vite.config.ts`, `src/core/paths.ts`, `src/core/schemas.ts`
  - **Done When:** `npm run build` (`build:ui && build:cli`) and `tsc --noEmit` pass; Zod schemas validate sample `brand.json`, `comments.json`, `flows.json`.

- [x] **[T2] Brain Core & Atomic Resolve** *(Depends on: T1 | Complexity: Med)*
  - **Scope:** `src/core/brain.ts`, `src/core/registry.ts`, `tests/brain.test.ts`
  - **Done When:** Unit tests pass for `init`, `status`, `comments --open`, and atomic `resolve` updating both `comments.json` and `CHANGELOG.md`.

- [x] **[T3] CLI Commands (`wf`)** *(Depends on: T2 | Complexity: Low)*
  - **Scope:** `src/cli/index.ts`
  - **Done When:** `wf init`, `wf status`, `wf comments --open`, `wf resolve <id> --summary "..."`, and `wf list` work end-to-end in terminal.

- [x] **[T4] Local HTTP + SSE Server** *(Depends on: T2 | Complexity: Med)*
  - **Scope:** `src/server/http.ts`, `src/server/watcher.ts`, `wf serve` wiring
  - **Done When:** `wf serve` starts on `127.0.0.1`, serves `/api/state` and `/api/screens/:name`, accepts `POST /api/comments`, and emits SSE on file change.

- [x] **[T5] Embedded Web UI (Vite + React + Sandboxed Frames)** *(Depends on: T4 | Complexity: Med)*
  - **Scope:** `src/ui/index.html`, `src/ui/main.tsx`, `src/ui/App.tsx`, `src/ui/styles.css`
  - **Done When:** `vite build` produces single `dist/ui/index.html`; browser renders multiple draggable sandboxed `<iframe>` screens with `brand.json` CSS vars, click-to-drop comment pins save to `comments.json`, and AI edits live-reload via SSE.

- [x] **[T6] Polish & Release Prep** *(Depends on: T3, T5 | Complexity: Low)*
  - **Scope:** `README.md`, `wf/AGENTS.md` template, optional `bun build --compile` script
  - **Done When:** Fresh project `wf init` → `wf serve` → drop pin → `wf comments --open` → `wf resolve` works in <60 seconds.

---

## 8. Finalized Decisions

1. **Repo / Package Name:** `wireflow` (`wf` CLI binary).
2. **Embedded Web UI:** Vite + React (TypeScript) + `vite-plugin-singlefile` → single `dist/ui/index.html`, rendering screens inside sandboxed `<iframe>` containers.
