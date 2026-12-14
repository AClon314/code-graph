# Theme, UI scale and typography

The web/code shell uses one palette in `src/theme.css`. It follows the same
three-state model as the parent `gpen-js` project:

- every theme-dependent token is declared once with `light-dark(light, dark)`;
- `color-scheme` selects the branch;
- `data-code-graph-theme="light|dark"` on the root pins a manual theme;
- there is no `@media (prefers-color-scheme: dark)` override, so a manual
  choice cannot be pushed back by the OS preference.

## Host tokens

In the VS Code/code-server webview, real `--vscode-*` tokens win. The
`light-dark()` values are only fallbacks. The standalone web build (`mode=web`
or `vite dev`) sets `data-code-graph-standalone` and also supplies a small set
of `--vscode-*` fallbacks so native controls render in the same light/dark
palette.

## UI scale and typography

Spacing and font size are separate knobs:

```css
:root {
  --code-graph-ui-scale: 1;     /* 1 = normalized default */
  --code-graph-font-size: 18px; /* text only; default token is 17px */
}
```

`1` is now the normalized UI-scale default. Internally the shell keeps a
`0.95` zoom baseline, so the current default text size is unchanged, while
default spacing (padding, gaps, margins, touch target) is written 25% smaller
than the previous layout. Raising the scale still scales the whole chrome from
that compact baseline.

Set these in `code-graph.config.css` (global or project) to keep the preference
with the rest of the layered config. The shell derives CSS `zoom` directly from
`--code-graph-ui-scale` (clamped to `0.25..4`). Percentage sizes resolve in
local pixels, so the app still fills the visual viewport. The graph fit logic
deliberately uses `clientWidth` / `clientHeight` (local px), not
`getBoundingClientRect()` (visual px), so UI scaling does not make the graph
shrink twice.

Footer controls use one absolute height, `--cg-touch-target: 2.1rem`, and one
shared `--cg-control-radius`. The size is intentionally not written in `lh`:
the status and operation rows have different font sizes, so an `lh` token would
resolve to different heights in each row. This also keeps the path field, depth
capsule, selects and square toggles aligned without per-component overrides.

The default font size is intentionally larger than the spacing-only baseline:
the standalone shell declares `17px`, and VS Code derives
`calc(var(--vscode-font-size) + 4px)`; the `0.95` shell zoom baseline keeps the
rendered default at the previous size. Use `--code-graph-font-size` when the
spacing is comfortable but the text is too small.

Size and spacing are controlled only through `code-graph.config.css`; there
are no `?scale` or `?font` aliases anymore. The remaining embed query alias is
`?theme=light|dark`, which sets `data-code-graph-theme` and is preserved when
the graph updates its own URL state.

## Token groups

| Group | Examples |
|---|---|
| Typography | `--cg-font-sans`, `--cg-font-mono`, `--code-graph-font-size`, `--cg-font-size` |
| Shell | `--cg-bg`, `--cg-panel`, `--cg-line` |
| Content | `--cg-text`, `--cg-muted`, `--cg-accent` |
| Graph | `--cg-graph-bg`, `--cg-node-bg`, `--cg-node-line`, `--cg-edge`, `--cg-hit` |
| Selection | `--cg-selection`, `--cg-selection-glow`, `--cg-selection-glow-opacity`, `--cg-selection-glow-blur`, `--cg-unrelated-opacity`, `--cg-node-lod-line-width`, `--cg-search-hit-width`, `--cg-active-bg`, `--cg-active-fg`, `--cg-direct-bg`, `--cg-direct-fg`, `--cg-edge-direct-width` |
| Feedback | `--cg-flash-ok-bg`, `--cg-flash-ok-border`, `--cg-flash-ok-glow`, `--cg-flash-error-bg`, `--cg-flash-error-border`, `--cg-flash-error-glow` |
| Graph geometry | `--cg-node-radius`, `--cg-node-label-size`, `--cg-node-detail-size`, `--cg-edge-width`, `--cg-edge-strong-width` |

Dark fallbacks are OLED-first: the page/graph canvas is `#000000`, panels and
node cards are slightly lifted (`#050505` / `#0a0a0a`), and text/accents use
higher contrast than the old `#1e1e1e` palette. A VS Code host still wins via
its real `--vscode-*` tokens.

## Third-party graph styling

The SVG renderer emits stable hooks in addition to the legacy
`orchgraph-*` names:

```text
.code-graph-view
.code-graph-node / .code-graph-node-card / .code-graph-node-glow
.code-graph-node-label / -detail / -kind
.code-graph-edge
.code-graph-node-html / .node-card / .node-card-name / .node-card-path
.is-selected / .is-search-hit
.is-active / .is-direct / .is-path / .is-unrelated
.is-related (compatibility: active + direct + path)
```

Prefer overriding the `--cg-*` variables above. Related nodes/edges stay at
full opacity; `.is-unrelated` uses `--cg-unrelated-opacity`. The active node
uses `--cg-active-bg` / `--cg-active-fg`; direct nodes use the inverted
`--cg-direct-bg` / `--cg-direct-fg` pair. Standard HTML cards expose the card
surface as `.code-graph-card`/`.code-graph-node-card`; use
`--cg-selection-glow`, `--cg-selection-glow-opacity` and
`--cg-selection-glow-blur` for the active glow. Direct edges use
`--cg-selection` and `--cg-edge-direct-width`; a manually selected edge uses
the same colour with a dashed marching-ants animation. Custom `foreignObject`
cards keep the separate `.code-graph-node-card` rect/glow.

When the viewport holds more than 400 cards, the node layer switches to
`.code-graph-lod-nodes`: one SVG path per relation plus one search-hit path.
Cards reappear as soon as zooming brings the viewport under the hard cap.

Components consume the compatibility aliases `--bg`, `--panel`, `--text`,
`--graph-bg`, etc., which are bound to `--cg-*` in `src/app.css`. Change the
`--cg-*` token, not individual components.
