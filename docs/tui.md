# TUI / Fresh

The TUI path is independent of VS Code and the browser shell.

```bash
bun run tui
```

This installs the Fresh plugin, starts cbm when it is not already healthy, then
launches Fresh. Use `TUI_NO_START=1 bun run tui` to install only, or
`CBM_AUTOSTART=0` to leave cbm alone. cbm logs go to `out/cbm.log`.

Fresh commands:

- **Code Graph: Open (cbm)**
- **Code Graph: Open (SCIP)**
- **Code Graph: Set Entry**
- **Code Graph: Show Keys**
- **Code Graph: Toggle Sync On Workspace Change** (default OFF)

Inside an open graph, the first line is a clickable toolbar:

```text
[?] Help   [E] Entry   [R] Reload   [C] Close
```

Press `?` for keyboard/mouse help, `e` for the root picker, `r` to reload, `q` to
close. The picker is a cursor-enabled virtual buffer: PageUp/PageDown,
Home/End and arrows move the native cursor; Enter or `e` accepts the row, `c`
opens free-form input, Esc cancels. Double-click a root row to accept it.

The entry can be persisted in `code-graph.config.jsonc`:

```jsonc
{
  "symbolEntry": "graph-ui-svelte.tui.render.main"
}
```

or per backend with `backends.cbm.symbolEntry` / `backends.scip.symbolEntry`.
Config wins on `r`; a prompt/session selection is kept only when config has no
entry. If no entry is configured, the plugin reads `roots.json` (or refreshes it
with `tui/entries.ts --write-cache`) and opens the picker.

## Cache layout

Each window keeps one panel per backend. The frame cache lives in the active
workspace:

```text
<workspace>/.codebase-memory/code-graph/roots.json
<workspace>/.codebase-memory/code-graph/cbm/frame.json
<workspace>/.codebase-memory/code-graph/scip/frame.json
```

After a successful render, a convenience link is written to:

```text
~/.cache/code-graph/frames/<root+backend hash>.json
  -> <workspace>/.codebase-memory/code-graph/<backend>/frame.json
```

`CODE_NAV_FRAME_MODE=static` forces reading that cache and never renders;
otherwise a missing cache is rendered once with `tui/render.ts`.

Local cbm discovery first reads `codebase-memory-mcp config get ui_port`
(`CBM_BIN` overrides the executable), then probes 9749. The root entry comes
from `symbolEntry`, or `CODE_NAV_ENTRY` / `CODE_NAV_SYMBOL_ENTRY`; if absent the
plugin reads the roots cache and opens the picker. Module roots are accepted
(for example `graph-ui-svelte.src.App`); folder views are not implemented.

## Code

- `tui/frame.ts` builds the orchgraph frame.
- `tui/plugin.ts` paints it and uses the Fresh host for `openLocation` /
  `setStatus`.
- `out/fresh-plugin/code-graph.js` is the single-file QuickJS bundle;
  `bun run tui` generates `out/fresh-plugin/code-graph.ts` and installs it.

Fresh has no settings API and no browser DOM. Keep shared logic in
`src/lib/graph` and branch only at the host boundary.
