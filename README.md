# code-graph

Call-graph UI for codebase-memory-mcp, delivered from one graph core:

- **Web GUI**: standalone browser shell (`bun run web`) for the computed
  offline sample or a local cbm listener.
- **Code GUI**: a VS Code Node extension. **Code Graph: Open** reveals the
  existing graph tab; **Code Graph: Open in New Tab** creates another. Both
  mount the Svelte GUI in a webview, and the cbm/SCIP backend is switched from
  Setup inside that page. cbm requests are proxied by the extension host. Run
  it locally or through code-server (`bun run code`).
- **TUI**: unchanged. Fresh consumes a precomputed orchgraph frame through the
  Fresh API.

The old standalone Svelte shell (with its own file tree) is preserved on the
`deprecated-svelteUI` branch. This branch is the VS Code extension rewrite.

## Architecture

```text
              ┌──────────────────────────────────┐
              │ src/lib/graph (pure graph)       │
              │ ComputedSource / CbmHttpSource   │
              └──────────────┬───────────────────┘
                             │
        ┌────────────────────┼────────────────────┐
        │                    │                    │
   Svelte webview       Node host             Fresh host
   (iframe)             (extension)           (QuickJS plugin)
        │                    │                    │
   postMessage  <──────>  ExtensionApi  <──────>  ExtensionApi
```

### Unified editor API

`src/extension/api.ts` defines the only editor-facing contract:

```ts
getConfig(): Promise<ExtensionConfig>
openLocation(location: SourceLocation): Promise<void>
setStatus(message, kind?): void
readStorage(key: string): Promise<unknown>
writeStorage(key: string, value: unknown): Promise<void>
```

Implementations:

| Runtime | File | Used by |
|---|---|---|
| VS Code | `src/extension/hosts/vscode.ts` | extension host |
| Webview | `src/extension/hosts/webview.ts` | Svelte app (postMessage proxy) |
| Fresh | `src/extension/hosts/fresh.ts` | `out/fresh-plugin/code-graph.js` |
| Browser dev | `src/extension/hosts/browser.ts` | `vite dev` / jump bridge |

`src/extension/host.ts` imports `#host`. Vite aliases `#host` to the webview
proxy for `vite build` and to the browser bridge for `vite dev`; esbuild aliases
it to Fresh for the plugin bundle. The VS Code extension entry imports its host
directly. Build output contains only the selected runtime:

- `out/dist/extension.cjs` — VS Code host, no `getEditor` / `acquireVsCodeApi`
- `out/dist/webview/assets/webview.js` — webview host, no `vscode` / Fresh / bridge
- `out/fresh-plugin/code-graph.js` — Fresh host, no `vscode` / webview

## GUI

- Commands: **Code Graph: Open** (`codeGraph.open`) and
  **Code Graph: Open in New Tab** (`codeGraph.openNew`).
- Both open the same workbench; switch between **cbm** and **SCIP** under
  **Setup**. Use Open in New Tab to compare two projects or backends side by
  side.
- File tree: **VS Code Explorer**, not a webview. The old tree panel is removed.
- Layout: the graph is the full workbench. The bottom dock has two fixed rows:
  the status bar on top, then the operation bar with the outlined **Code
  Graph** setup toggle, path bar and compact action cluster. Search is collapsed
  by default; the **🔍** toggle adds a third row above the status bar with the
  query, match counter and previous/next buttons. On portrait screens the
  operation bar wraps its actions below the brand/path row. **Setup** and
  **forAI** are edge panels; their title and close button sit at the bottom of
  the panel. They are closed by default and may be open at the same time.
  Loading is never modal: the graph stays interactive while the status bar
  updates.
- Graph: D3/SVG or the orchgraph character canvas. The operation bar has
  `⛶` fit, a copy action with a format menu (**SVG**, **Abs. path**,
  **Rel. path**, **md for AI**, **json for AI**), and a save action with a
  format menu (**SVG** for now). A successful copy pulses the copy capsule
  green for 1.5s. With no selection, copy uses the current graph root for path
  and forAI formats. Search only highlights on
  input; **Enter** / **›** advances and **Shift+Enter** / **‹** goes back, with
  wrap-around and camera centering on the chosen node. The counter shows the
  current result over the total (0/N until you navigate). The mouse wheel zooms around
  the pointer; drag pans. Edge clicks reveal the missing endpoint without
  changing zoom (both endpoints visible is a no-op).
  Touch pinch/pan uses D3's touch gestures. Graph controls stay out of the
  canvas; opening an edge panel only resizes the graph, and an untouched graph
  re-fits itself. D3 supports ELK **layered** and **force** layouts (the
  overlapping stress/mrtree/radial variants were removed); depth is any
  positive integer, and an empty
  depth field (the default) expands the full reachable graph (up to the
  500-node safety budget, which shows the `truncated` badge). Use a finite
  depth to keep large entries responsive; an unbounded `#main` can still reach
  the safety ceiling.
- Full repository: when cbm is available and the path bar is at the workspace
  folder, the graph loads `/api/repository-map` instead of only the root-entry
  overview. Every returned semantic node and edge is rendered in a compact grid.
  The footer distinguishes `repository` from `full` and reports cbm's separate
  `nodes truncated` / `edges truncated` caps; cbm currently caps at 20,000 nodes
  and 100,000 edges. Graphs above 600 nodes use viewport culling while the
  camera is zoomed in. SVG copy/export temporarily expands the whole graph, so
  the output is not limited to the visible viewport.
- Selection: selecting a node gives it a soft spotlight glow, keeps connected
  nodes and edges at full opacity, and fades unrelated items to 33%. A
  background click (or tap) clears the selection, while a drag beyond 4 px is
  treated as panning, not a click. The **focus** checkbox hides unrelated
  nodes and re-runs layout for the selected call paths.
- Path bar: the **Path bar** field is a `CodeInput` over a global symbol
  path: `<projectName-or-cwd>//<file>#<symbol>`. Idle, it shows the compact
  project/cwd form; focusing expands the absolute folder. The default value is
  the workspace root, so the field is never empty. Before `//`, project names
  are fuzzy-completed first; once a `/` is present, filesystem directories are
  filtered by the text after the last slash. Accepting a project replaces the
  prefix up to `//`; accepting a directory replaces the token between slashes.
  A folder path with `//` can be indexed with the `+` action (or via the normal
  350 ms commit); the old index-folder dialog is gone. The `+`, undo (`↶`) and
  redo (`↷`) actions collapse into `…` for valid paths; rejected text stays
  visible after blur and exposes the actions directly. The field scrolls
  horizontally on narrow screens. Legacy cbm qualified names and `#id` values
  remain accepted. See [`docs/global-symbol-path.md`](docs/global-symbol-path.md)
  for the scheme and resolution rules. Input is committed after 350 ms of
  inactivity.
- forAI: the `{MD}` button opens the **forAI** panel. Its body is generated
  from the selected symbol plus callers/callees: raw Markdown (default),
  rendered Markdown preview, or JSON keyed by compact global symbol paths.
  Selecting a graph node does not open the panel; click `{MD}` when you want
  it. If the panel is already open, selecting another node refreshes it.
  Preview links navigate to the linked symbol. Double-clicking a graph node
  opens its source location through `ExtensionApi.openLocation`; copy actions
  live in the operation bar.
- Progressive disclosure: source and backend live under **Setup**. There is
  no editable Project field: the only indexed project whose `root_path`
  matches the workspace is auto-selected, and other projects are selected by
  typing `project//` in the path bar. New folder indexes use the last folder
  segment as the project name (for example `gpen-js`); if that name is taken,
  the parent folder is prepended with `--` (`code--gpen-js`), and so on. The
  original folder remains stored as cbm's `root_path`, and an existing index
  for the same root is always reused rather than duplicated. **Setup → Config** splits into
  **Project Config** and **Global Config** links for
  `code-graph.config.jsonc`, `.css` and `.mjs` (new tab on web, existing
  editor tab in VS Code/Fresh). **Actions** holds cbm maintenance: delete
  projects whose last index is older than N days (default 30; `0` deletes every
  project), with an explicit confirm. VS Code also exposes “Open extension
  settings…”. The indexing
  dialogs are removed; a folder path in the path bar starts `POST /api/index`,
  polls `/api/index-status`, and switches to the derived project. The path bar
  shows an indeterminate progress bar while the job runs; `/api/index-status`
  only exposes `indexing|done|error`, so no fake percentage is shown. TUI keeps
  its `i` / `[I] Index` prompt.
  Keyboard shortcuts: `/` search, `f` or `.` fit, `r` reload, `←/↑/→/↓` pan,
  `+`/`-` zoom, and `Ctrl+C` copies the current copy mode when nothing is
  selected (or the relative path when a node is active); `Ctrl+Shift+C` copies
  the SVG
  when no node is active. With a node active, `w`/`s` jump to the first
  caller/callee, `a`/`d` move to the previous/next sibling, and `d`/`s` no
  longer toggle forAI/Setup. `Esc` closes panels.
- Workspace Trust: declared supported for untrusted and virtual workspaces, so
  the graph viewer is usable in Restricted Mode. cbm requests are made by the
  Node extension host, not the webview.
- Styling: a `--cg-*` theme palette layered over VS Code `--vscode-*` theme
  tokens; dark fallbacks use an OLED black canvas with high-contrast text and
  bright selection accents. Graph nodes/edges expose stable `code-graph-*`
  classes and opacity/geometry variables; see [`docs/theme.md`](docs/theme.md).
  Default type is a `17px` token with a `0.95` internal shell zoom baseline;
  primary controls use a compact `2.1lh` touch target. `--code-graph-ui-scale`
  is normalized to `1`, while the default spacing values are written 25%
  smaller than the previous layout. Both are theme tokens, not hard-coded in
  components. Controls are native
  `<button>`, `<input>`, and `<select>` elements using the same
  `--vscode-*` tokens. Node renderer HTML can use the same `--cg-*` variables
  and the built-in `.node-card-*` classes. `@vscode-elements/elements` is no longer a dependency;
  the archived `@vscode/webview-ui-toolkit` is not used.
- DPI and type: `--code-graph-ui-scale` and `--code-graph-font-size` in
  `code-graph.config.css` control spacing/chrome and text independently.
  `?theme=light|dark` sets the manual theme without touching the page CSS.
- URL: shareable graph state is one portable path:
  `?path=demo//src/lib/user-repo.ts%23UserRepo`. `/` stays readable; `#` is
  escaped because it would start the fragment. Layout, depth, direction,
  renderer and panel state are remembered by host storage instead of the URL.
- State: low-frequency UI state lives in one JSON-safe object
  (`codeGraph.setup.*`, `codeGraph.current.*`). Preferences are autosaved
  through the host storage API (`localStorage` in the browser, webview state
  in VS Code, a JSON file in Fresh). In the web/dev shell,
  `copy(JSON.stringify(codeGraph))` from DevTools snapshots it; zoom/pan gesture
  state deliberately stays in `GraphView`. See
  [`src/lib/state/README.md`](src/lib/state/README.md).

### Experimental CodeInput

`/debug` is a standalone-only playground for
[`CodeInput`](src/lib/components/README-code-input.md), an editable select
built on CodeMirror 6's official autocomplete/tooltip. Shift+Backspace clears
the single-line value. When a query has no candidate, the list contains a
synthetic **Clear input** item; click it to clear the bound value. Type a prefix and press
<kbd>Tab</kbd> (or click the `v` chevron) to open a filtered completion list;
<kbd>↑</kbd>/<kbd>↓</kbd> navigate, <kbd>Enter</kbd> accepts, <kbd>Esc</kbd>
closes. The first click/tap on an idle field just focuses it; clicking the
focused field again shows completion, and another click hides it. The tooltip
flips above when it would cross the viewport bottom. The component accepts
native-style props (`id`, `name`, `disabled`, `readonly`, `placeholder`,
`required`, `maxlength`, `pattern`, `autocomplete`, `aria-*`, `data-*`),
exposes `value` as a bindable prop, and accepts `completionSources` /
`extensions` for community completion plugins. `options` may be a static list
or a sync/async provider evaluated when completion opens; native
`HTMLInputAttributes` are accepted alongside these CodeMirror-specific props. The tooltip width follows the
visual viewport; there is no separate pinned chevron. Idle fields use native
inputs and mount CodeMirror only while focused. The path bar uses it; `/debug`
remains the isolated playground. It also accepts `start`, `afterInput` and
`end` snippets for composing controls around the editor (the path bar uses
`afterInput` for the index button).

### Settings

| Setting | Default | Meaning |
|---|---|---|
| `codeGraph.source` | `cbm` | initial source (`computed` or `cbm`); backend switches live in Setup |
| `codeGraph.cbmBaseUrl` | `http://127.0.0.1:9749` | local cbm HTTP base; remote/cross-origin is unsupported |
| `codeGraph.project` | `demo` | fallback project for both backends |
| `codeGraph.cbmProject` | `codeGraph.project` | cbm-native project for `(cbm)` |
| `codeGraph.scipProject` | `codeGraph.project` | scip-cbm-writer project for `(SCIP)` |
| `codeGraph.symbolEntry` | `(empty)` | initial path bar entry (qualified name or `#id`); empty shows all root entries |

Computed works without a daemon. For `cbm`, the Node extension host runs
`config get ui_port`, probes that endpoint, then `codeGraph.cbmBaseUrl`, then
`http://127.0.0.1:9749` (duplicates are skipped). The webview only talks to the
host; it never fetches cbm directly. Remote/cross-origin cbm is not supported.
If no local cbm responds, the panel shows the full probe/stack error instead of
failing the whole webview. A 5xx or transport failure offers **Restart
cbm-http service?** (web restarts the Vite-owned listener; VS Code restarts the
local process). Error banners can be dismissed without hiding the raw exception
from the browser/devtools console.

### Configuration

Configuration is layered. The lowest layer is global, then the committed
project files, then hidden personal project files:

```text
$XDG_CONFIG_HOME/code-graph/code-graph.config.jsonc   # global (Linux default: ~/.config/code-graph)
$XDG_CONFIG_HOME/code-graph/code-graph.config.css
$XDG_CONFIG_HOME/code-graph/code-graph.config.mjs

code-graph.config.jsonc        # project defaults, typically committed
code-graph.config.css
code-graph.config.mjs

.code-graph.config.jsonc       # hidden personal overrides, typically ignored
.code-graph.config.css
.code-graph.config.mjs
```

Precedence is always `global < project < .code-graph.config.*`. Neither the
per-file `priority` field nor the project-level `backend` key is read anymore
(old files still load; those keys are ignored). The backend is chosen from the
runtime UI/CLI, not from project config. JSONC is deep-merged, stylesheets are
loaded as separate links in order (using the browser's normal cascade), and the
nearest existing renderer wins. To
replace a team config wholesale, link
your global file into the hidden path:

```bash
ln -sf ~/.config/code-graph/code-graph.config.jsonc .code-graph.config.jsonc
ln -sf ~/.config/code-graph/code-graph.config.css  .code-graph.config.css
ln -sf ~/.config/code-graph/code-graph.config.mjs  .code-graph.config.mjs
```

The loader only reads these files; `/input` Save is the explicit write path.
When no JSONC exists, the project config, `code-graph.config.css` and
`code-graph.config.mjs` are created. A missing renderer is created on the next
load. Setup shows separate **Project Config** and **Global Config** links.

In the standalone browser shell, `/api/file` is restricted to
`.?code-graph.config.{jsonc,css,mjs,js,json}` under the workspace or global
config root; other paths are rejected with 403. The absolute `path` decides
which root applies (workspace or global config). `?optional=1` makes a missing
GET return an empty 200 (used for optional stylesheet links).

```jsonc
// code-graph.config.jsonc
{
  "backends": {
    "cbm": { "project": "gpen-js" },
    "scip": { "project": "gpen-js-scip" }
  }
}
```

```jsonc
// .code-graph.config.jsonc
{
  "symbolEntry": "gpen.src.main.main"
}
```

Style preferences live in `code-graph.config.css`; spacing and text have
separate variables:

```css
/* ~/.config/code-graph/code-graph.config.css */
:root {
  --code-graph-ui-scale: 1;      /* 1 = normalized default */
  --code-graph-font-size: 17px;
}
```

`symbolEntry` is the backend-qualified name of the graph root. Leave it empty
(the default) to open the all-root-entry overview. The GUI path bar accepts the
new global symbol path and legacy QNs; the URL stores the global path while
`setup.entry` keeps the backend QN internally. GUI, CLI and TUI also expose a
finite project-root picker; free-form QNs remain valid.

The shared module exports two named functions, one for each output model:

```js
export function renderNodeHtml(context) { /* HTML for web + VS Code */ }
export function renderNodeText(context) { /* plain text for Fresh */ }
```

The first line returned by `renderNodeText` becomes the TUI node label; the
remaining lines become detail. Both functions receive the same JSON-safe
node/graph context, and the file carries its own JSDoc typedefs. See
[`docs/node-renderer.md`](docs/node-renderer.md).

### Node renderer

The D3 renderer imports the canonical `code-graph.config.mjs` and calls
`renderNodeHtml` for each card. Keep other dynamic helpers in named
exports/namespaces in that same module; the filename is not configurable. The
returned HTML is placed inside an SVG `foreignObject`; the card border,
selection glow and pointer handling stay
in the graph shell.

`node.shortName` strips the repeated project prefix; long QNs keep their
meaningful tail (for example `…src.utils.date`). `.mjs` is intentional: it is
ESM regardless of the workspace package type and does not need a TypeScript
compiler in the browser or VS Code webview.

Config and renderer links live under **Setup**. In VSCode/Fresh they open the
file in the editor. In the standalone web shell they open
`/input?path=<absolute_path>` in a new tab: a full-screen CodeMirror 6 editor
with JavaScript/JSON highlighting, **Save** (writes on the machine running the
code-graph HTTP server), copy, download, delete and close. The path is the real
filesystem path (`/api/file` accepts the workspace or global config root
directly). A missing file replaces the editor with a large
`+` button. Creating a file never creates missing parent folders: the immediate
parent must already exist, matching non-recursive `mkdir`. New files start from
a filename-derived template (`jsonc`/`json`, `css`, `mjs`/`js`), and remote
writes (save/create/delete) show a spinner while in flight. Action buttons use
the shared green `flash-ok` / red `flash-error` pulse.

### Root symbols and roots.json

`bun run entries` asks cbm for a bounded root list: entry functions, source
modules and exported classes. `--write-cache` writes the synchronous cache used
by completion and the Fresh picker:

```text
<workspace>/.codebase-memory/code-graph/roots.json
```

The cache is keyed by project and merged, so indexing another backend does not
drop the first project's roots. `index` and `graph` refresh it after a
successful index; `bun run entries --write-cache` refreshes it on demand.

### Shell completion

Completion uses `@bomb.sh/tab`'s Commander adapter (zsh, bash, fish,
powershell). Commander owns command/flag parsing; the adapter derives the
completion tree from the same command definitions and installs the visible
`completion` command plus the hidden `complete -- ...` protocol:

```bash
bun link                 # editable global `code-graph` binary
code-graph completion zsh
code-graph completion powershell
```

`completion` is the visible helper and prints the same script as the internal
`complete` protocol. The generated script calls `code-graph complete -- ...`;
`bun run cli` alone has no stable executable name and therefore cannot provide
shell completion. Dynamic `--project` / `--symbol-entry` candidates are read
synchronously from `roots.json`, never fetched over HTTP during a Tab press.
Static choices (`--backend`, `--format`, `--direction`, `--mode`, etc.) come
from the Commander option definitions, so they cannot drift from the parser.

For an idempotent managed block:

```bash
code-graph completion install          # detects $SHELL
code-graph completion install zsh      # explicit override
code-graph completion uninstall
code-graph completion install --dry-run
```

In a custom zsh startup file such as `~/.myzsh`, the same form works directly:

```zsh
if command -v code-graph >/dev/null 2>&1; then
  . <(code-graph completion zsh)
fi
```

`.` is zsh's `source`; process substitution is evaluated by zsh. Keep the
`command -v` guard so a missing binary does not abort the rest of the file.

`completion install` detects the marked block *or* an existing manual
`source <(code-graph completion ...)` line and is idempotent. `postinstall` only
prints an opt-in hint (suppressed by `CI` and
`CODE_GRAPH_SKIP_COMPLETION_NOTICE=1`); it never edits a profile. `preuninstall`
removes only the marked `# >>> code-graph completion >>>` block. Package-manager
uninstall hooks are best-effort, so use `completion uninstall` explicitly if
the package manager does not run them.

### Install the CLI locally

```bash
cd /home/n/document/code/gpen/gpen-js/rules/cbm/graph-ui-svelte
bun install
bun link
command -v code-graph
code-graph --help
```

`bun link` is the editable-link equivalent of `pip install -e .`: it creates a
`code-graph` executable in Bun's global bin directory pointing at this
checkout. Ensure `bun pm bin -g` is on `PATH`. `bun install -g .` is the
copy-install alternative.

### Indexing

`project` must name an existing cbm project; it is a database key, not a display
label. `bun run index` builds the project from this workspace:

```bash
bun run index --backend cbm    # codebase-memory-mcp indexer
bun run index --backend scip   # scip-typescript -> scip-cbm-writer
bun run index --backend both
```

Defaults:

- cbm project: workspace basename (`graph-ui-svelte`)
- SCIP project: `<cbm-project>-scip` (`graph-ui-svelte-scip`)
- cbm mode: `moderate`; use `--mode fast` for the quick filtered index

The SCIP path is intentionally an orchestrator over the two external tools; the
writer remains outside the cbm core. Re-run the command after source changes,
then press `r` in the graph panel. The GUI path bar accepts a folder path
with `//` and uses cbm's own `POST /api/index` route, so it can rebuild a
deleted project without a shell;
`codebase-memory-mcp cli index_repository --repo-path <dir> --name <project>` is
the direct cbm equivalent.

Existing project names can be listed and pruned through the CLI:

```bash
code-graph projects                 # one name per line
code-graph projects --json          # JSON array
code-graph rm-projects old-index --yes
code-graph rm-projects old-a old-b --yes
code-graph rm-projects --all --dry-run
code-graph rm-projects --all --yes
code-graph rm-projects --older-than 30 --dry-run
code-graph rm-projects --older-than 30 --yes
code-graph rm-projects --older-than 0 --yes
```

`rm-projects` removes one or more cbm graph databases, every project with
`--all`, or projects whose last index is older than `--older-than N` days
(`0` means all). It removes the workspace roots-cache entry and verifies both
`list_projects` and the project-health/on-disk DB after deletion (graph DB,
WAL/SHM and ADR sidecar). With the default local daemon deletion uses the MCP
path; an explicit `--cbm` URL uses the UI's `DELETE /api/project` mutation
route and cleans the ADR sidecar locally. It requires `--yes`; `--dry-run`
prints targets without deleting. Deletion is limited to loopback cbm
endpoints.

The Commander entry point exposes the GUI/TUI inputs without a source
checkout around a script:

```bash
bun run graph --backend cbm --format both
bun run render --project graph-ui-svelte --symbol-entry pkg.main --format svg
bun run render --graph tui/fixture-graph.json --format orchgraph
bun run entries --project graph-ui-svelte --json --write-cache
```

`bun run cli graph ...` is the equivalent long form. `entries` is also
available as `bun run cli entries` and in shell completion.

`graph` indexes first, then renders; `render` expects an existing project.
Both accept `--depth`, `--direction`, `--max-nodes`, `--cbm`,
`--layout-direction`, `--spacing`, `--max-node-width`, and `--node-renderer`
(shared module; defaults to `./code-graph.config.mjs`). On a TTY the default
is both formats, written to `code-graph.<project>.svg` and
`code-graph.<project>.txt`. When stdout is piped, the command streams one
format to stdout instead (default `orchgraph`) and writes no files; pass
`--format svg` for SVG, and do not use `--format both` in that mode. `--out`
sets the base path for file output and is ignored while streaming. Logs always
go to stderr.

The CLI is runtime code (`bin/run.ts` + `src/cli/`), unlike `test:*` and build
tooling. For a packaged release, ship the Commander entry point/binary and keep
the `codebase-memory-mcp` binary (and optionally `scip-typescript`) as
documented runtime prerequisites; do not document `bun run index` for end
users.

## Run

Two shells share the same Svelte workbench:

```bash
bun install
bun run web    # standalone browser GUI, http://127.0.0.1:5173
bun run code   # code-server with the extension installed, https://127.0.0.1:8080
```

`bun run web` is the lightweight browser shell. It starts cbm when available
(`CBM_AUTOSTART=0` disables that) and uses Vite's same-origin `/api` proxy.
The browser starts on the computed offline sample; switch **Setup → Source** to
cbm (or launch with `VITE_SOURCE=cbm`) for live data. `bun run web:public` is the
same dynamic dev server bound to `0.0.0.0`; `bun run web:preview` builds the
standalone browser bundle and serves it with `vite preview` for a
production-like check. The dev watcher ignores
`.code-server/`, `out/` and `.git/` and does not follow symlinks: code-server
profiles symlink this repo back into itself, and following that link can walk
the output tree forever (CPU spike/OOM).

`bun run code` checks `code-server` is on `PATH` (it exits with an error if
not), installs this extension into an isolated profile under `.code-server/`,
and starts code-server on the current directory. It rebuilds only the webview
and extension bundles when sources or config are newer than the outputs; use
`CODE_GRAPH_FORCE_BUILD=1` to force a rebuild, or
`CODE_GRAPH_SKIP_BUILD=1` to use the current outputs regardless. Open the URL
printed by code-server. Use `WORKSPACE=/path/to/repo bun run code` to open a
different workspace.

The launcher passes `--ignore-last-opened`; without it, code-server redirects
bare `/` to the folder saved in its profile (which is how an e2e run can leave
you in `out/e2e-workspace`). The e2e profile is now kept separately under
`out/e2e-code-server`.

`bun run code` is the local mode: `HOST=127.0.0.1 PORT=8080 AUTH=none`.
`bun run code:public` binds `0.0.0.0` with password auth.

`bun run cbm` is a direct alias for `codebase-memory-mcp`; it does not add a
wrapper or start the UI by itself. Start the UI/HTTP listener explicitly:

```bash
export PATH="$HOME/.bun/bin:$PATH"
bun i -g codebase-memory-mcp@0.12.1

bun run cbm --ui=true --port=9751
```

`bun run code` and `bun run code:public` start this listener automatically when
it is not already healthy. They resolve `CBM_BIN`, then
`codebase-memory-mcp` on `PATH`, read `CBM_PORT` or
`codebase-memory-mcp config get ui_port`, and write logs to `out/cbm.log`.
The `code` process itself still talks to cbm through the Node extension host.

`tui` installs the Fresh plugin only; start the cbm listener separately for
cbm-backed panels. When the global binary is on `PATH`, neither `code` nor Fresh
needs `CBM_BIN`. If code-server or Fresh is launched from an environment
without `~/.bun/bin`, pass the binary explicitly:

```bash
CBM_BIN="$(command -v codebase-memory-mcp)" bun run code
CBM_BIN="$(command -v codebase-memory-mcp)" fresh
```

If cbm is already running, verify it with
`curl http://127.0.0.1:9751/api/ui-config` instead of starting a second process.

`code` first runs `bun run lazy_mkcert`, which writes `out/certs/pub.pem` and
`out/certs/key.pem` and gives code-server a browser-trusted certificate for
`localhost`, the loopback addresses, and every address reported by
`ip -j addr`. Existing certificates are kept; use `bun run lazy_mkcert --force`
to regenerate after changing networks. If generation fails but both PEM files
exist, the harness warns and continues with them; if they are missing it warns
and lets code-server use its own TLS settings.

Clients on another machine may optionally install the server's mkcert
`rootCA.pem` to remove the certificate warning. Browsers still allow visiting a
site with an untrusted certificate after the interstitial, so this is optional.

Extra names can be supplied for hosts that are not local interfaces:

```bash
CERT_IP_URL="devbox.local 10.0.0.42" bun run lazy_mkcert --force
bun run lazy_mkcert --force extra.example 192.0.2.10
```

All build and harness artifacts are under the git-ignored `out/` directory:

```text
out/dist/extension.cjs       VS Code Node extension
out/dist/webview/            Svelte webview bundle
out/dist/web/                standalone browser bundle (bun run build:web)
out/fresh-plugin/code-graph.js Fresh plugin bundle
out/fresh-plugin/code-graph.ts Generated installable plugin
out/tui/frame.json           precomputed TUI frame
out/certs/                   generated TLS certificate and key
```

Public/LAN mode:

```bash
bun run code:public
# HOST=0.0.0.0 PORT=8080 AUTH=password PASSWORD=cbm
PASSWORD=... bun run code:public   # override the default password
```

The harness does not fall back to `@vscode/test-web`. See
[`docs/code-server.md`](docs/code-server.md) for debugging, Workspace Trust, and
the cbm network caveat.

Standalone webview development (no VS Code shell):

```bash
bun run web
# http://127.0.0.1:5173
```

`web` uses the browser host; Jump goes through the JSON-RPC bridge:

```bash
bun run jump:bridge
```

## Build outputs

| Output | Purpose |
|---|---|
| `out/dist/extension.cjs` | VS Code Node extension (`main` entry) |
| `out/dist/webview/assets/webview.js` | Svelte webview bundle |
| `out/dist/webview/assets/webview.css` | theme tokens + layout |
| `out/dist/web/assets/webview.js` | standalone browser bundle |
| `out/fresh-plugin/code-graph.js` | bundled Fresh plugin |
| `out/fresh-plugin/code-graph.ts` | generated installable Fresh plugin |

The extension manifest is the root `package.json` (`main`, command, settings).
The Node extension host is bundled with esbuild; the webview with Vite; the Fresh
plugin with esbuild + `#host` alias.

## Fonts

Graph text uses `--font-code`: Maple Mono NF CN first, then UbuntuMono Nerd Font,
Victor Mono, Noto Sans Mono, DejaVu Sans Mono, Adwaita Mono, monospace.

`src/lib/fonts.ts` measures the family in the **client** browser. If installed,
there is no network request. Otherwise it appends the ZeoSeven stylesheet with
`referrerPolicy="no-referrer"` and loads only the ASCII/character-art blocks;
CJK blocks load when a label needs them. CSP allows
`https://fontsapi.zeoseven.com` in `style-src` and `font-src`. A failed/slow CDN
keeps the local stack.

The orchgraph root marker is `⠋` (braille), not `◐`: U+25D0 is not covered by
the CDN font and falls back to a proportional glyph. Braille is exactly one cell.

## TUI / Fresh

The TUI path is independent of VS Code:

```bash
bun run tui
```

This installs the Fresh plugin, starts cbm when it is not already healthy, and
then launches Fresh. Use `TUI_NO_START=1 bun run tui` to install only, or
`CBM_AUTOSTART=0` to leave cbm alone. cbm logs go to `out/cbm.log`.

Fresh commands:

- **Code Graph: Open (cbm)**
- **Code Graph: Open (SCIP)**
- **Code Graph: Set Entry**
- **Code Graph: Show Keys**
- **Code Graph: Toggle Sync On Workspace Change** (default OFF)

Inside an open graph, the first line is a clickable toolbar:
`[H] Help`, `[E] Entry`, `[R] Reload`, `[C] Close`. Press `?` for the full
keyboard/mouse help, `e` to open the root picker, `r` to reload, and `q` to
close. The picker is a cursor-enabled virtual buffer: PageUp/PageDown,
Home/End and the arrow keys move the native cursor; Enter or `e` accepts the
root under the cursor, `c` opens free-form input and Esc cancels. Double-click a
root row to accept it. The entry can be persisted in `code-graph.config.jsonc`:

```jsonc
{
  "symbolEntry": "graph-ui-svelte.tui.render.main"
}
```

or per backend with `backends.cbm.symbolEntry` / `backends.scip.symbolEntry`.
Config wins on `r`; a prompt/session selection is kept only when config has no
entry. If no entry is configured, the plugin reads `roots.json` (or refreshes it
with `tui/entries.ts --write-cache`) and opens the root picker.

Each window keeps one panel per backend. The frame cache lives in the active
workspace:

```text
<workspace>/.codebase-memory/code-graph/roots.json
<workspace>/.codebase-memory/code-graph/cbm/frame.json
<workspace>/.codebase-memory/code-graph/scip/frame.json
```

A convenience link is written to the user cache after a successful render:

```text
~/.cache/code-graph/frames/<root+backend hash>.json
  -> <workspace>/.codebase-memory/code-graph/<backend>/frame.json
```

`CODE_NAV_FRAME_MODE=static` forces reading that cache and never renders;
otherwise a missing cache is rendered once with `tui/render.ts`. Local cbm
discovery first reads `codebase-memory-mcp config get ui_port` (set `CBM_BIN`
to override the executable), then probes 9749. The root entry comes from `symbolEntry` in project config, or
`CODE_NAV_ENTRY` / `CODE_NAV_SYMBOL_ENTRY`; if absent the plugin reads the
project roots cache and opens the picker. Module roots are now accepted (for
example `graph-ui-svelte.src.App`); folder views are still not implemented.

- `tui/frame.ts` builds the orchgraph frame.
- `tui/plugin.ts` paints it and uses the same `ExtensionApi` Fresh host for
  `openLocation` / `setStatus`.
- `out/fresh-plugin/code-graph.js` is the single-file QuickJS bundle;
  `bun run tui` generates `out/fresh-plugin/code-graph.ts` and installs it.

## Checks

```bash
bun run check           # svelte-check, includes extension host types
bun run lint            # oxlint (correctness + import cycle checks)
bun run test            # graph, neighborhood, layout, node-renderer, host adapter
bun run test:web        # Playwright: web journey + performance report
bun run test:web:perf   # same run + Chrome Performance traces
bun run test:fresh      # @microsoft/tui-test: real Fresh PTY
bun run test:vscode     # Playwright: code-server + webview
bun run test:e2e        # all three e2e suites
bun run build           # all three bundles
bun run verify:runtime  # assert each bundle contains only its host

# Commit/push gates
bun run install:hooks   # git core.hooksPath -> .githooks
bun run check:commit    # check + oxlint + unit tests (pre-commit)
bun run check:push      # check:commit + web e2e + Fresh/VS Code when installed
```

Tests live under `tests/`: unit tests at the root, `tests/web/` for the browser
journey, `tests/vscode/` for code-server, and `tests/fresh/` for the PTY.
`bun run test:web` uses the offline computed source and needs no cbm daemon.
The e2e suites treat browser console errors and `pageerror` as failures, record
warnings as report annotations, and log a warning (without failing) when a
journey step exceeds its time budget. Step timing data comes from the
performance report; the small `timed()` wrapper only owns the warning policy.
`test:web` also writes
`test-results/performance/web.json` and `web.html` with per-step CPU, Web
Vitals, long-task, heap, and navigation metrics; `bun run test:web:perf` adds
Chrome Performance traces under `test-results/performance/traces/` for
DevTools "Load profile".

Jujutsu does not execute git hooks. Use `scripts/jj-commit.sh` / `scripts/jj-push.sh`
(or run `check:commit` / `check:push` yourself) so the same gates apply.

## Offline mode

Offline mode targets large repositories: precompute every expensive stage
(indexing, BFS, SCIP import, ELK layout, terminal frame) and let the viewer
consume the artifact. This also leaves room for future consumers such as a
three.js animation, static reports, or a dashboard embed. See
[`docs/offline.md`](docs/offline.md) for the boundary and current gaps.

## LIMITATIONS

- **vscode.dev is unsupported.** The extension uses a Node `main` host and
  proxies cbm there. Browser-only VS Code hosts cannot execute `config get` or
  avoid CORS; use desktop VS Code or code-server instead.
- **Remote/cross-origin cbm is unsupported.** cbm is expected on the same
  machine as the extension host (desktop local or the code-server server).
- No embedded code editor; navigation is `openLocation`.
- `bun run code` is a code-server development harness, not a packaged VSIX
  workflow. It requires `code-server` on `PATH`.
- `deprecated-svelteUI` keeps the old shell for reference; do not add features
  there.
