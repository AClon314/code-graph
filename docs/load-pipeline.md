# Graph load pipeline

## Full repository view

An empty path calls `loadOverview()` and fetches **one**
`/api/repository-map` response. That is why `project//` and a fresh page are
fast even for a large project.

## Focus view

A path with a symbol calls `load()`:

1. `source.symbol(project, root)` resolves the root and its immediate
   caller/callee lists.
2. `loadNeighborhood()` walks the call graph up to the configured depth.

The old step 2 made one `source.symbol()` request for every discovered
neighbour, serially. A hub at depth 2 could become hundreds of round trips.
For `graph-ui-svelte#GraphViewData`, the browser showed 89 `/api/symbol`
requests over about 0.7 s, before layout.

The loader now first fetches the repository map and wraps it in
`RepositoryGraphSource`. The same BFS then runs against in-memory nodes and
edges, so network work is one repository map plus the root symbol. The map is
cached per project for later depth/direction changes. It is dropped on a
project switch and on an explicit reload (`R`), and the old per-symbol BFS
remains the fallback when the map is unavailable.

## Measurements

Local cbm, `graph-ui-svelte`, 1587 nodes / 3368 edges:

- repository map: about 30 ms;
- direct `types.ts#GraphViewData` focus after the change: graph and layout
  ready in roughly 0.3 s, 500 nodes, no neighbour `/api/symbol` burst.

The remaining focus cost is layout and card painting, not graph hydration.
