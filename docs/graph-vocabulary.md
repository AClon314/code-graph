# Graph vocabulary

Keep the backend, projection and presentation vocabularies separate.

## cbm

- **Node label** — `node.label`, an open string set. Observed values include
  `Function`, `Method`, `Class`, `Interface`, `File`, `Module`, `Route`.
  This is what cbm calls a label; it is not a UI filter.
- **Edge type** — `edge.type`, for example `CALLS`, `USAGE`, `IMPORTS`,
  `IMPLEMENTS`. Direction is separate from type.

`search_graph` takes a `label` filter (and regex/degree/file filters). Its
`label` means the node label above.

## Code Graph

- **Kind** — the normalized, lower-camel display vocabulary in
  `src/lib/graph/node-kind.ts` (`function`, `class`, `route`, `other`, ...).
  It maps cbm labels and survives unknown labels as `other`.
- **Projection kind** — `GraphViewNode.kind` (`symbol`, `file`, `folder`).
  File/folder cards are a UI projection; they are not the same axis as the
  cbm node label.
- **Labels control** — the toolbar control that hides/shows cbm node labels.
  The UI calls this `labels`; `filter` remains only an implementation verb.
- **Metric overlay** — a second-analysis layer (caller/callee counts,
  instability, cycles, dead-code candidates, ...). It decorates nodes/edges
  without removing them. Do not call an overlay a filter; reserve `filter` for
  predicates that change membership. The current modes are `traffic`,
  `fragility`, `risk` and `balance`; see `src/lib/graph/metrics.ts`. The
  **MDjson** panel uses the same overlay to rank idle graphs; `none` ranks by
  PageRank.

So `symbol`, `file`, `route`, `class` are not one taxonomy: `route` and
`class` are cbm node labels, `file` can be either a projection kind or a cbm
`File` label, and `symbol` is the Code Graph projection's generic node kind.
