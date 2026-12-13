# Agent analysis

`digest.ts` is the first headless analysis entry. It has no DOM/Svelte imports
and is shared by the CLI (`code-graph md|json`); the UI can adopt the same
document without a second mapper.

## Digest schema (version 1)

```ts
{
  schemaVersion: 1,
  project, root, commit, dirty, indexedAt,
  scope: { kind: "symbol" | "file" | "repository", path, overlay, page, pageSize },
  coverage: {
    truncated,
    nodes: { total, returned },
    edges: { total, returned },
    bfsTruncated,
    repositoryNodesTruncated,
    repositoryEdgesTruncated,
    pageTruncated,
    unresolvedEdges: number | null,
    missingResolvers: string[] | null
  },
  truncatedReason,
  nodes: [{ id, kind, qualifiedName, name, path, file, line, column, metrics, reasons }],
  edges: [{ source, target, type, count }]
}
```

- Node/edge ids are qualified names, not cbm numeric ids, so snapshots survive a
  re-index.
- `edges` contains only relations induced by the returned node page. `count`
  aggregates duplicate `(source, target, type)` rows.
- `null` in `unresolvedEdges` / `missingResolvers` means **unknown**, not
  "none". The backend has not reported resolver coverage yet.
- Node metrics include the `balance` review heuristic: `balance`,
  `balanceKind` (`balanced|deep|flat|leaf`), `reachable`, `callDepth` and
  `idealDepth`. See [`docs/metric-balance.md`](../../../docs/metric-balance.md).
  Test nodes are leaves for this metric (DAMP tests are not ranked).
- `truncatedReason` is the first hard reason (`bfs-budget`,
  `repository-map-nodes`, `repository-map-edges`, then `page`); the individual
  booleans remain in `coverage`.

## CLI

```bash
code-graph md --path 'project//src/a.ts#Fn' --depth 2
code-graph json --path 'project//' --overlay traffic --page 2 --page-size 20
code-graph md --path 'project//' --overlay balance --page-size 10
code-graph md --graph tui/fixture-graph.json --page-size all
```

Both commands share `--project`, `--path`, `--depth`, `--overlay`, `--page`,
`--page-size` and `--max-nodes`; there is no `--format`. stdout contains only
the digest, logs go to stderr. `--path` may be a symbol path, a file path, or a
project/folder scope.
