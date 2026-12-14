# code-graph

Symbol-level call-graph UI for `codebase-memory-mcp` (cbm), with source jump,
persistent local indexes, MDjson output, and an Agent-friendly CLI.

![Code Graph browser GUI showing a focused call graph with mode, depth, overlay and layout controls](docs/web-ui.png)

Three surfaces share one graph core:

| Surface | Start | Notes |
|---|---|---|
| Browser GUI | `bun run web` | Standalone Svelte shell; computed sample by default |
| Code GUI | `bun run code` | VS Code extension in code-server |
| TUI / Fresh | `bun run tui` | Precomputed orchgraph frame |

The browser/VS Code workbench is the main UI. The old standalone Svelte shell is
kept on `deprecated-svelteUI`; do not add features there.

## Quick start

```bash
bun install

# Browser shell + computed offline sample
bun run web                 # http://127.0.0.1:5173

# code-server with the extension installed
bun run code                # https://127.0.0.1:8080
```

For live cbm data, start the listener:

```bash
export PATH="$HOME/.bun/bin:$PATH"
bun i -g codebase-memory-mcp@0.12.1
bun run cbm --ui=true --port=9751
```

`bun run web` starts cbm when available (`CBM_AUTOSTART=0` disables it) and
proxies `/api` through Vite. The browser starts on **computed**; switch
**Setup → Source** to **cbm**, or launch with `VITE_SOURCE=cbm`.

`bun run code` starts an isolated code-server profile under `.code-server/`,
rebuilds stale bundles, and opens the current directory. Use
`WORKSPACE=/path/to/repo bun run code` for another folder. Remote/cross-origin
cbm is not supported; cbm runs on the same machine as the extension host.
See [`docs/code-server.md`](docs/code-server.md) for debugging and TLS.

## GUI

### Workspace

The graph is the full workbench. The bottom dock has two fixed rows: status and
the operation bar (brand/setup toggle, path bar, actions). Search is collapsed by
default; **🔍** adds a third row. **Setup** and **MDjson** are edge panels closed by
default and may be open together. Loading is never modal.

### View modes

The footer has one `mode` toggle button:

```text
🔒  lock    keep the lock target / loaded graph; selection does not re-root
🔓  unlock  follow the active node; no active node shows the loaded graph
```

The button shows the current mode and starts in `lock`. Locked uses the accent
background; the unlocked icon is rendered grayscale. `lock` is runtime-only and
always selectable. Entering lock takes the active node as its target when one is
selected; otherwise the whole loaded graph is the target (including a full
repository/overview). There is no pending step: selecting another node only
changes details/highlighting. Changing depth, layout, labels, granularity or
treeBy still recomputes the graph around that target; committing a new path
leaves lock for unlock. `unlock` is the old focus mode, and the root/full view
is just unlock with no active node: clear the selection or enter
`projectName//` in the path bar. There is no separate `full` mode and no
duplicated lock badge in the status text.

### Tree by

Two-state controls are buttons that show the current state; only the
multi-state `layout` and `overlay` selectors stay native select elements.
Active toggles use the theme accent background, inactive toggles use the
neutral control background.

```text
nodes:  f() | 📄          symbol leaves or file cards
treeBy: 📂 (filled) | 🗁 (outline)  folder containers or flat graph
render: 📊 D3 | orchgraph
```

Mode, granularity and tree buttons are rounded squares; the renderer keeps its
label width because it shows the renderer name.

Depth is one capsule with two shapes. Linked is the default:

```text
[ both ] [🔗]                 one input, both directions
[callers] [{] [callees]      separate inputs
```

The middle button toggles linked (`🔗`) and separate (`{`) depths. The capsule
keeps the same width in both shapes; linked gives the single input the space of
the two separate inputs. Empty fields mean ∞. Linking keeps both inputs and
limits equal; unlinking lets each direction use its own hop limit. This
replaces the old separate direction selector and the third `both` field.

Defaults are `symbol + none` (flat semantic graph). `files + folders` is the
Code Canvas-style file tree; `files + none` gives flat file cards. Folder `−/+`
collapses or expands its subtree, folded edges roll up into the folder, and
edges internal to a folded folder disappear. The labels menu hides canonical
node labels before projection; unknown labels fall into `other` and stay
visible by default. The status bar `overlay` control adds deterministic
secondary analysis (`traffic`, `fragility`, `risk`, `balance`) without changing graph
membership. The `none` option is intentionally an empty label/value. These choices and collapsed folders are remembered per host.

### Path bar

The path bar uses a global symbol path:

```text
<project-or-cwd>//<file>#<symbol>
project//
/home/me/repo//src/App.svelte#App.mount
```

`#` is escaped in URLs; `/`, `:`, `@` stay readable. A folder path with `//` can
be indexed with `+`; valid paths collapse `+ / ↶ / ↷` into `…`. Legacy cbm
qualified names and `#id` remain accepted. See
[`docs/global-symbol-path.md`](docs/global-symbol-path.md).

### Selection, search, MDjson

- Selecting a node spotlights connected nodes/edges and fades unrelated ones.
- Background click clears selection; middle-drag always pans. Left-drag pans only
  from blank canvas, so dragging text inside a card selects it instead; selected
  text stays inside that card (including when the pointer is released over the
  status bar) and a text drag does not activate the card. The containment lasts
  while the selection exists, because Firefox recomputes the range when
  `user-select` changes after pointerup. A drag beyond 4 px is panning, not a
  click.
- `/` opens search. Typing only highlights; **Enter** / **›** navigates,
  **Shift+Enter** / **‹** goes back, with wrap-around.
- Double-click a node opens its source location. Clicking an edge highlights it;
  clicking the active edge again reveals a missing endpoint without changing
  zoom. A node or background click clears the edge highlight.
- The `{MD}` button opens **MDjson**: **Preview**, **Raw**, or **JSON**. The
  selected format and pagination are remembered by the host. Selecting a node
  does not open the panel; if it is open, selection refreshes it.
- With no active node, MDjson ranks the visible nodes by the `overlay`
  selector (call traffic, instability, cycles/dead, call balance; `none` uses PageRank).
  `page` and `page size` are native number inputs at the panel bottom; an empty
  page size means ∞ rows and disables `page`.
- The copy capsule's `{MD}` option follows the MDjson mode: it copies Markdown
  for raw/preview and JSON for JSON.
- Text selection is native: `Ctrl/Cmd+C` is not intercepted while text is
  selected.

### Mouse, touch, layout

- Wheel zooms around the pointer; middle-drag pans anywhere; left-drag pans from
  blank canvas; pinch/pan uses D3 touch gestures. Middle click is not
  `preventDefault`ed, so native autoscroll and middle-paste outside the canvas
  keep working (a browser that starts autoscroll on press cannot have that
  native gesture cancelled later by page JS).
  Camera movement is bounded by the node bbox expanded 100% on each side.
- D3 supports ELK **layered**, **force** and **grid**; each depth field is any
  positive integer, or empty for the full reachable graph (bounded by the
  500-node safety budget). The unlocked root paints a grid first, then replaces it with
  the selected ELK result from a cancellable Rust/WASM Web Worker. VS Code uses the
  bundled JS fallback because its webview assets are cross-origin. See
  [`docs/layout-pipeline.md`](docs/layout-pipeline.md).
- Full repository uses cbm `/api/repository-map`. Every returned semantic node
  and edge is rendered in `symbol`; `files` replaces them with file cards and
  folder containers. `grid` is disabled while folder containers are active.
  cbm caps at 20,000 nodes / 100,000 edges; the truncation flags stay in the
  graph data. Graphs above 600 nodes use viewport culling.
  Copy/export SVG temporarily expands the full graph.
- `f` or `.` fits; `r` reloads; arrows pan; holding two orthogonal arrows
  pans diagonally; `+`/`-` zoom continuously while held. With a node active, `w`/`s` walk callers/callees
  and remember the deepest visited branch, so climbing to an ancestor and going
  back down returns to the same branch; `a`/`d` move among siblings and start a
  new branch memory. `Esc` closes panels.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `codeGraph.source` | `cbm` | `computed` or `cbm` |
| `codeGraph.cbmBaseUrl` | `http://127.0.0.1:9749` | local cbm HTTP base |

Project names and entries live in JSONC `backends.*`; the removed
`codeGraph.project` / `cbmProject` / `scipProject` / `symbolEntry` settings are
not read anymore. `codeGraph.source` and `codeGraph.cbmBaseUrl` remain host
bootstrap settings.

Computed needs no daemon. For cbm, the Node host probes
`codebase-memory-mcp config get ui_port`, then the configured URL, then
`http://127.0.0.1:9749`. A 5xx/transport failure offers **Restart cbm-http
service?**; the action is single-flight, disables its button while running, and
reports restarting / restarted / failed in the footer. Error banners can be
dismissed without hiding the console error.

## Configuration

Configuration has two levels, lowest to highest:

```text
$XDG_CONFIG_HOME/code-graph/code-graph.config.{jsonc,css,mjs}
code-graph.config.{jsonc,css,mjs}  OR  .code-graph.config.{jsonc,css,mjs}
```

The visible and hidden workspace files are alternatives at the same level, not
extra layers. When both exist, only `.code-graph.config.*` is used and a
console warning names the ignored visible file. JSONC deep-merges global with
that one workspace file; CSS loads global plus the chosen workspace file; the
renderer uses hidden > visible > global.

Graph/UI preferences (`graph`, `labels.hide`, `ui`) are written back to the
effective workspace JSONC while preserving comments. Surface controls still
keep a session cache so the UI stays responsive if the file is read-only.
The selected source/backend and the Project Config `Use dot-prefixed filenames`
toggle are remembered per host; switching between computed and cbm survives a
refresh.

```jsonc
// code-graph.config.jsonc
{
  "version": 1,
  "defaults": { "backend": "cbm", "source": "cbm" },
  "backends": {
    "cbm": { "project": "gpen-js", "symbolEntry": "" },
    "scip": { "project": "gpen-js-scip" }
  },
  "labels": { "hide": [], "includeUnknown": true }
}
```

```css
/* code-graph.config.css */
:root {
  --code-graph-ui-scale: 1;      /* spacing/chrome */
  --code-graph-font-size: 17px;  /* text only */
}
```

`/input?path=<absolute>` edits a config file with CodeMirror. Save writes on the
machine running the code-graph HTTP server. Missing files show a large `+`;
creating never creates missing parent folders. `/api/file` only allows
`.?code-graph.config.*` files; other paths are 403. See
[`docs/theme.md`](docs/theme.md) and [`docs/node-renderer.md`](docs/node-renderer.md).

## Node renderer

`code-graph.config.mjs` is one fixed module. The generated default exports the
Fresh/TUI text renderer only:

```js
export function renderNodeText(context) { /* Fresh/TUI */ }
```

Web and VS Code use the built-in HTML card layer by default. A workspace can
opt into custom node HTML by also exporting `renderNodeHtml(context)`; that
output is placed inside an SVG `foreignObject`, while card border, selection
and pointer handling stay in the graph shell. No default export, no
`node.renderer` field. See [`docs/node-renderer.md`](docs/node-renderer.md).

## CLI

The CLI is the same runtime code as the GUI (`bin/run.ts` + `src/cli/`):

```bash
bun link
code-graph --help

code-graph index --backend cbm
code-graph index --backend scip
code-graph index --backend both

code-graph graph --backend cbm --format both
code-graph render --project graph-ui-svelte --symbol-entry pkg.main --format svg
code-graph entries --project graph-ui-svelte --json --write-cache
code-graph projects
code-graph rm-projects old-index --yes
```

`graph` indexes then renders; `render` expects an existing project. Logs go to
stderr; stdout is for piped graph data. On a TTY the default writes both SVG and
text files; when piped, `--format both` is rejected. Shell completion uses
`@bomb.sh/tab`:

```bash
code-graph completion zsh
code-graph completion install
code-graph completion uninstall
```

Details, flags, indexing/cache layout, and `rm-projects`:
[`docs/cli.md`](docs/cli.md).

## TUI / Fresh

```bash
bun run tui
```

Fresh commands: **Open (cbm)**, **Open (SCIP)**, **Set Entry**, **Show Keys**,
**Toggle Sync On Workspace Change**. In a graph, the first line is the toolbar
(`[?] Help`, `[E] Entry`, `[R] Reload`, `[C] Close`); `?` shows all keys.
See [`docs/tui.md`](docs/tui.md).

## Development

```bash
bun run check           # svelte-check
bun run lint            # oxlint
bun run test            # unit
bun run test:web        # Playwright web journey
bun run test:fresh      # Fresh PTY
bun run test:vscode     # code-server + webview
bun run build           # extension + webview + Fresh + runtime verify
bun run verify:runtime  # assert each bundle contains only its host
```

The launcher scripts in `scripts/` are Node ESM, so the same commands work on
Windows, macOS, and Linux without a separate Git Bash/WSL setup.

Jujutsu does not run git hooks; use `bun scripts/jj-commit.mjs` /
`bun scripts/jj-push.mjs` (they run `check:commit` / `check:push`).

Read [`AGENTS.md`](AGENTS.md) before changing architecture. It contains the
module map, invariants, testing rules, and links to design notes.

## Docs

- [`AGENTS.md`](AGENTS.md) — development context
- [`TODO.md`](TODO.md) — roadmap
- [`docs/cli.md`](docs/cli.md) — CLI/indexing/cache, `md`/`json` digest
- [`src/lib/analysis/README.md`](src/lib/analysis/README.md) — agent digest schema
- [`docs/tui.md`](docs/tui.md) — Fresh/TUI
- [`docs/code-server.md`](docs/code-server.md) — remote GUI harness
- [`docs/global-symbol-path.md`](docs/global-symbol-path.md) — path identity
- [`docs/e2e-journeys.md`](docs/e2e-journeys.md) — user journeys and e2e map
- [`docs/node-renderer.md`](docs/node-renderer.md) — renderer extension
- [`docs/theme.md`](docs/theme.md) — tokens, scale, fonts
- [`docs/offline.md`](docs/offline.md) — offline/precomputed boundary
- [`docs/multi-workspace.md`](docs/multi-workspace.md) — multi-workspace design
- [`docs/code-canvas.md`](docs/code-canvas.md) — comparison and trade-offs
- [`docs/pitfalls.md`](docs/pitfalls.md) — debugging notes and gotchas
- [`docs/layout-pipeline.md`](docs/layout-pipeline.md) — layout, worker, cancellation
- [`docs/load-pipeline.md`](docs/load-pipeline.md) — repository vs focus loading
- [`docs/graph-vocabulary.md`](docs/graph-vocabulary.md) — cbm labels, kinds, overlays
- [`docs/metric-balance.md`](docs/metric-balance.md) — call-shape balance model and sources

## Limits

- vscode.dev is unsupported; the extension needs a Node host.
- Remote/cross-origin cbm is unsupported.
- No embedded code editor; navigation is `openLocation`.
- `bun run code` is a development harness, not a packaged VSIX workflow.
- Offline GUI artifacts are not implemented yet; TUI already consumes a frame.
