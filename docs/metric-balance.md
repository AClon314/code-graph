# Call-shape balance (`balance` overlay)

> Status: **review candidate, not a quality verdict**. The default parameters
> are priors, not calibrated thresholds. Missing CALLS edges can hide a chain or
> invent a fan-out.

## Why a shape metric

Code structure needs both reuse and locality. Two failure modes show up in a
call graph:

- **Too deep**: a chain of thin forwarding functions. Readers have to follow
  several hops to find the behavior; a small change can ripple through the
  chain.
- **Too flat**: one function directly coordinates many siblings. It is easy to
  read locally, but the same coordination/duplication is repeated at many call
  sites and the function accumulates unrelated knowledge.

This is the list-versus-tree tension. A balanced tree is a useful null model:
with `n` nodes, its height is logarithmic, while a linked list has linear
height. A call graph is a DAG, not a tree, and real code is not supposed to look
like a perfect binary tree; the metric only points at the ends of the spectrum.

## What the sources say

- John Ousterhout, *A Philosophy of Software Design* (Chapter 4, “Modules
  Should Be Deep”): the best modules provide substantial functionality behind a
  simple interface. Small shallow modules and “classitis” can add more interface
  complexity than they remove. This supports penalising forwarding chains, but
  it also warns against treating every shared helper as an improvement.
  <https://web.stanford.edu/~ouster/cgi-bin/book.php>
- Sandi Metz, “The Wrong Abstraction” (2016): duplication is often cheaper than
  the wrong abstraction; when a shared abstraction accumulates parameters and
  conditionals, re-introduce duplication and re-extract from the callers.
  <https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction>
- Hacker News discussion of “The Wrong Abstraction” and “duplication is
  cheaper than the wrong abstraction”: abstractions add dependencies; the goal
  is fewer, stable dependencies, not minimal line count or maximal reuse.
  <https://news.ycombinator.com/item?id=11032296>
  <https://news.ycombinator.com/item?id=37306769>
- Call-graph morphology research treats **depth** (longest root-to-leaf path),
  **width** (maximum nodes on a level) and connectivity density as structural
  measures. Georgiadou et al. report experiments on maintainability after
  re-engineering and use target morphology values such as call width `< 5`.
  Ryder’s functional-programming measurement work describes depth, width and
  arc-to-node ratio for a function’s sub-callgraph and warns that cycles must be
  flattened without duplicating nodes.
  <https://doi.org/10.2495/sqm940522>
  <https://doi.org/10.22024/unikent/01.02.86321>
- Narayan, Gopinath and Sridhar, “Structure and Interpretation of Computer
  Programs” (TASE 2008, arXiv:0803.4025): studies graph measures over 35
  open-source projects and correlates call-graph topology with software quality.
  <https://arxiv.org/abs/0803.4025>
- Call-graph based metrics have been used to predict defects and maintenance
  effort (e.g. fan-in, fan-out, call-graph based ranking). That work supports
  using shape as a review signal, not as proof that code is wrong.
  <https://digitalcommons.tamusa.edu/computer_faculty/7>
- Test design deliberately differs: Google’s “Tests Too DRY? Make Them DAMP!”
  and *Software Engineering at Google* Chapter 12 argue for descriptive,
  meaningful tests with some duplication. Tests have no tests of their own, so
  hiding the “what” behind a deep shared helper can make failures harder to
  understand. This implementation treats test nodes as leaves and excludes
  them from balance ranking.
  <https://testing.googleblog.com/2019/12/testing-on-toilet-tests-too-dry-make.html>

## Model

For each non-test node, walk downstream `CALLS` edges:

```text
reachable  = number of unique downstream nodes (excluding self)
callDepth  = longest shortest path from the node to a reachable node
idealDepth = ceil(log_b(1 + (reachable + 1) * (b - 1))) - 1
             (height of a balanced b-ary tree with reachable + 1 nodes)
```

`b` is the **branching** prior (`2` by default). The signed gap is
`callDepth - idealDepth`:

| gap | kind | meaning |
| --- | --- | --- |
| `< 0` | `flat` | more siblings than the null model predicts; list-like |
| `0` | `balanced` | at the null model’s height |
| `> 0` | `deep` | fewer branches / longer chain than the null model |
| no downstream nodes | `leaf` | no shape claim |

The score is normalized and clamped:

```text
gapRatio = |callDepth - idealDepth| / max(callDepth, idealDepth, 1)
balance  = clamp01(1 - gapRatio * weight)
weight   = deepWeight when deep, flatWeight when flat
```

`1` is close to the null model; `0` is a long chain or a wide fan-out. The
overlay ranks lowest balance first, then larger reachable subgraphs, then call
traffic. Cards show `deep 6/3`, `flat 1/3`, `bal 2/2`, or `leaf`; the ring uses
a long dash for deep and a dotted stroke for flat, so direction is not conveyed
by colour alone.

Cycles are folded with a visited set. A node reached through a cycle contributes
once, and `callDepth` is its first (shortest) discovery depth.

## Parameters and future feedback loop

`src/lib/graph/balance.ts` exposes:

```ts
interface CallBalanceOptions {
  branching?: number; // default 2
  deepWeight?: number; // default 1
  flatWeight?: number; // default 1
}
```

These are explicit so a later corpus study can calibrate them without changing
the UI or CLI:

1. Build graph snapshots from a varied corpus (language, project size, domain).
2. Join snapshots with review/refactor labels and outcomes; never treat a metric
   as ground truth.
3. Fit `branching`, `deepWeight`, `flatWeight` and candidate thresholds on a
   training split, then validate on a held-out split and per-language slices.
4. Version the parameter set and include it in digests/snapshots so results are
   reproducible.
5. Keep the local deterministic path; no online learning or hidden feedback in
   the UI.

## Demo scope and known gaps

- Overlay: `balance` in the D3 view and MDjson ranking.
- CLI: `code-graph md|json --overlay balance`.
- Digest: `metrics.balance`, `balanceKind`, `reachable`, `callDepth`,
  `idealDepth`, plus a `balance candidate` reason.
- Not yet included: duplication/interface complexity, test-specific shape,
  dynamic dispatch, reflection, unresolved CALLS edges, and LOC. Those belong
  in later metrics or provenance work, not in this heuristic.
- Test nodes are intentionally excluded; DAMP tests should not be “fixed” by
  extracting a shared helper just to raise this score.
