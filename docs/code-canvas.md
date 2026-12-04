# Code Canvas comparison

> Measured against `https://www.codecanvas.app` v3.2.0 and
> `code-canvas-engine@3.2.0` in 2026-12. This is a design log, not a
> compatibility promise.

## What Code Canvas actually scans

```text
tree-sitter per file
  -> language-specific resolver (imports/exports/tsconfig paths/Vite aliases,
     extends/implements, components, assets, #include, Go package, Rust mod,
     Zig @import, Java imports)
  -> file-to-file dependency pair
  -> kind: Imports / Uses / Inherits / Conforms / Augments /
           Loads resource / References / Renders
```

It is **not** a full symbol call graph. Clicking a symbol starts an LSP
definition/references lookup on demand; there is no persistent symbol graph in
the default layout.

## Measurements

| Repository / path | Files | Relations | Nodes/edges | Time |
|---|---:|---:|---:|---:|
| `AClon314/code-graph` / Code Canvas | 216 | 409 file pairs | — | 0.18s analysis |
| same / cbm full | 219 | 393 imports | 2,142 / 6,665 | 1.18s |
| same / SCIP TS | — | — | 3.1 MB index | 1.36s (wall 3.32s, RSS 565 MB) |
| `sveltejs/svelte` / Code Canvas | 10,350 | 11,932 pairs | — | 1.6-1.9s analysis |
| same / cbm full | 10,404 | 8,599 unique imports | 49,882 / 89,165 | 4.3s |

Code Canvas is 2-6x faster at file scanning, but cbm builds the whole symbol
graph. For file dependencies alone, reimplementing Code Canvas is low value.
For symbol-level, jumpable, persisted, Agent-queryable graphs, cbm+SCIP still
has a distinct role.

## UI lessons

Worth copying:

- folder containers + file cards, not one card per symbol;
- a readable dependency rank/layered layout;
- an Edges panel with per-kind check/eye/count;
- selection/filter discoverability and a small budget badge;
- HTML/CSS cards for the file level.

Not copying now:

- WebGPU/Rust renderer (v3 uses a single `<canvas>` + `wgpu`); v1 stays
  HTML/CSS/SVG, v2 can replace the renderer without changing data;
- default LSP-on-click as the only symbol path (we keep persistent CALLS/USAGE);
- Mermaid import (no metadata; export only for now).

## Decision

Keep the product centered on **symbols, jump-to-source, persistent local
indexes, and Agent queries**. Use file/folder aggregation as a legibility layer,
not as the model. Do not rewrite the graph core around Code Canvas; borrow the
UI patterns and keep file-level projections as pure modules.
