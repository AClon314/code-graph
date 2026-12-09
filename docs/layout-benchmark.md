# ELK layout benchmark

Date: 2026-12-09. This compares the current `elkjs@0.10.2` with official
`elkjs@0.12.2`, `@openedges/elk-layout@0.12.6` (native and WASM), and the
unreleased `kieler/elkjs#376` TeaVM WASM branch.

## Method

- Input: the real CBM `graph-ui-svelte` repository map at `/tmp/elk-cbm-repo.json`
  (1587 nodes / 3368 edges, truncated edges). Fixtures are the first 216, 500,
  and all 1587 nodes with induced edges.
- Graph conversion is the project's non-compound path: `root=code-graph`,
  nodes 180x64, edges source/target only, project padding/spacing/options.
- Layered uses `elk.algorithm=layered`, `edgeRouting=ORTHOGONAL`,
  `direction=DOWN`, and the project's `BASE_LAYOUT_OPTIONS`.
- Force uses the same conversion with `elk.algorithm=force`,
  `edgeRouting=POLYLINE`, and `elk.force.iterations=300`.
- Node harness, `performance.now()` around `await layout(...)`; one warm-up and
  3 measured runs per fixture, isolated processes; medians below. These are
  engine CPU numbers, not browser first-paint. Mobile/WebView numbers will
  differ.
- All output comparisons are on these fixtures. They do not prove parity for
  every ELK feature (compound nodes, ports, labels, hyperedges).

## Layered

| Engine | 216 nodes / 181 edges | 500 / 666 | 1587 / 3368 | Speedup vs 0.10.2 (large) |
|---|---:|---:|---:|---:|
| `elkjs@0.10.2` (current) | 98.5 ms | 292.3 ms | 5357.5 ms | 1.0x |
| `elkjs@0.12.2` | 162.0 ms | 483.7 ms | 5738.5 ms | ~1.0x (noise) |
| `elkjs#376` TeaVM WASM (self-built) | 60.4 ms | 134.3 ms | 1762.1 ms | **2.6x** |
| `@openedges` native addon | 4.2 ms | 12.2 ms | 118.5 ms | **45x** |
| `@openedges` WASM | 7.4 ms | 17.8 ms | 133.7 ms | **40x** |

The native addon and WASM rows are from the same-process comparison in
`/tmp/elk-bench-openedges`; the 0.10.2 column there is 98.5/292.3/5357.5 ms.
`elkjs@0.12.2` is roughly parity; an interleaved 5-run trial also overlapped
with 0.10.2. Do not upgrade only for speed.

Force is much more expensive in elkjs:

| Engine | 216 | 500 | 1587 |
|---|---:|---:|---:|
| `elkjs@0.10.2` | 477 ms | 13.9 s | 233 s |
| `elkjs@0.12.2` | 499 ms | 14.2 s | not measured (timeout) |
| `@openedges` native | 3.8 ms | 63 ms | 0.97 s |
| `@openedges` WASM | 9.1 ms | 75 ms | 1.72 s |

## Output / rendering differences

Layered output on all three fixtures was **geometry-identical**:

- Node ids/order, coordinates, node sizes, root dimensions: exact.
- Edge count and section/bend/point counts: exact.
- Full raw response deep comparison against `elkjs@0.10.2`: identical except
  elkjs' internal `$H` property (not rendered).
- `@openedges` native and WASM matched each other and elkjs exactly.
- `ORTHOGONAL` is honored by `@openedges`; `POLYLINE` and `SPLINES` change
  geometry as expected. No node overlap or edge/node intersection differences
  were found in the checked fixtures.
- Force node coordinates were also exact, including f1587.

`elkjs@0.12.2` raw layered output was byte-identical to `0.10.2` on all three
fixtures. `elkjs#376` was numerically identical too; its only tree difference
was the absent `$H`. None of the tested engines introduces a visible visual
difference for the project's current layered/force workloads.

Caveats:

- `@openedges` targets ELK 0.12.2, while the project is on 0.10.2. The measured
  workloads are compatible, but compound/port/label behavior is not covered.
- The project routes self-loops itself; the benchmark excludes self edges.
- `elkjs@0.12.2` adds option IDs and algorithm features (e.g. DisCo) not used
  here.

## Integration costs

- `@openedges` native is Node-only (optional platform `.node` packages); the
  browser path is WASM. Browser WASM is about **5.6 MB** versus the current
  `elk-worker.min.js` about **1.5 MB**, and the package is ~12 MB unpacked.
- Browser WASM requires WebAssembly reference types + SIMD (modern Chrome/Edge;
  Safari 16.4+, Firefox 89+). A webview CSP must allow Wasm compilation
  (`wasm-unsafe-eval`) and, for worker mode, load the browser worker asset.
- License is `EPL-2.0 OR GPL-3.0-or-later`; legal review is needed before
  shipping.
- `@openedges` direct mode has no worker; pass `workerUrl`/`workerFactory` if
  the layout must stay cancellable/off-main-thread. The API shape is close to
  elkjs but the browser entry and WASM initialization are different.
- `elkjs#376` is open/draft/merge-dirty, unpublished, builds with two JDKs plus
  an ELK source checkout, is ESM-only and has no worker support. Keep it as a
  research path, not a dependency.
- `@openedges` made the project's `layoutGraphView()` boundary look viable:
  `@openedges` can be a host-specific `LayoutRunner`, not a rewrite of graph UI.

## Artifacts

Temporary, not committed:

- `/tmp/elk-bench-baseline/` — elkjs 0.10.2
- `/tmp/elk-bench-elkjs-012/` — elkjs 0.12.2
- `/tmp/elk-bench-openedges/` — native + WASM, option and parity checks
- `/tmp/elk-bench-elkjs-wasm/` — PR #376 build and comparison
- `/tmp/elk-bench-force/` — force measurements and snapshots

Decision after the benchmark: use `@openedges/elk-layout` for standalone web
(module worker) and Node/TUI (native addon). Keep `elkjs` as the VS Code
webview fallback because the package's relative WASM URL becomes a resource 401
without an `asWebviewUri`-aware adapter. The web build currently emits both the
worker WASM and the main-thread fallback asset; removing that duplicate is a
follow-up. The 5.6 MB WASM, SIMD requirement, CSP/worker plumbing, and
`EPL-2.0 OR GPL-3.0-or-later` license review remain accepted trade-offs for the
measured speedup.
