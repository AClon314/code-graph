# Layout pipeline

The graph has two kinds of expensive work and they need different cancellation
mechanisms.

## Unlocked root: grid first, algorithm second

In `viewMode=unlock` with no active node, `GraphView` paints a deterministic
`gridLayout()` immediately.
The selected `layered` / `force` layout then runs asynchronously and replaces the
grid when it finishes. This keeps the full repository usable while ELK is busy
and avoids a blank canvas. `layout=grid` skips the second step.

File/folder compound graphs keep the blocking ELK contour: the grid has no
folder-container geometry, so showing a folder-less grid first would be a lie.

## CPU-bound work: a real Web Worker

ELK runs as a Rust/WASM layout through `@openedges/elk-layout`, not the GWT
`elkjs` worker. `GraphView` owns an `AbortController` per layout request:

```text
layout effect
  -> gridLayout() synchronously
  -> new AbortController()
  -> layoutGraphView(..., { signal, workerUrl })
       -> Worker (custom elk-worker.openedges entry)
       -> abort => terminateWorker() + AbortError
```

Vite cannot publish the package's stock worker URL because its WASM asset is
resolved relative to node_modules. `elk-worker.openedges.ts` imports the
unoptimized WASM glue and `?url` asset, then speaks the same tiny `elk-api`
worker protocol. The web `OrchgraphView` passes the same URL; its direct browser
WASM path would resolve through Vite's optimized dependency URL and receive
`index.html` instead of the binary. Node/TUI omit `workerUrl` and use the
package's native addon (or Node WASM fallback). Terminal layouts above 500
nodes use a bounded grid instead of a very wide layered strip, so the full
repository can still be painted as character art.

This is multi-threading for CPU work. Async alone cannot interrupt a running
layout traversal; `AbortSignal` without a worker only ignores the final result.

Runtime matrix:

| Runtime | Layout |
|---|---|
| Standalone web / browser host | `@openedges` WASM in the module worker |
| VS Code webview | `elkjs` bundled fallback in the webview (see below) |
| Node/TUI render | `@openedges` native addon, WASM fallback |
| Fresh plugin | no layout; it paints the frame produced by Bun/TUI |

VS Code webviews serve extension assets from a different origin; a relative
WASM URL becomes a 401. Until an `asWebviewUri`-aware WASM runner exists, that
host deliberately uses the bundled JS engine (still with the grid-first /
progressive contour). Standalone web uses the fast WASM worker.

### Engine choice (summary)

The 2026-12 benchmark compared `elkjs@0.10.2`, `elkjs@0.12.2`, the
`@openedges/elk-layout` native/WASM builds, and a TeaVM WASM branch on 216,
500 and 1587-node repository fixtures. Layered output was geometry-identical
on those fixtures.

- `@openedges` WASM: about 7 / 18 / 134 ms; native: about 4 / 12 / 119 ms.
- `elkjs@0.10.2`: about 99 / 292 / 5358 ms.
- `elkjs@0.12.2` was roughly parity with 0.10.2; do not upgrade only for speed.
- Force layout is much worse in `elkjs`; `@openedges` avoids multi-second/233 s
  runs on the large fixture.

Trade-offs accepted for the speedup: a ~5.6 MB browser WASM asset, SIMD/reference
types, worker plumbing, and the `EPL-2.0 OR GPL-3.0-or-later` license review.
The full benchmark table and temporary artifacts are intentionally not kept in
the repo; the decision is what matters. VS Code still uses the `elkjs` fallback
because its cross-origin WASM URL/CSP path is unresolved.


## VS Code multi-threading

VS Code does **not** expose a public worker/multi-threading API. The options are
different mechanisms, not one API:

- A webview can create a Web Worker only from a `data:` or `blob:` URL. The
  extension asset URL is cross-origin; the documented workaround is
  `fetch(assetUrl) -> blob -> Worker(blobUrl)`. This project's CSP deliberately
  rejects `blob:` and `data:` script sources, so the webview falls back.
- A desktop extension host is Node and may use `child_process.spawn` or
  `worker_threads`, but those workers cannot use the instantiated `vscode`
  object. A worker/process would need a plain JSON protocol with the extension
  host. This is the viable native-ELK route for VS Code desktop/remote.
  It needs the platform `@openedges/elk-layout-*` addon in the VSIX; the current
  VSIX only ships `out/dist` and no `node_modules`, so packaging must be extended
  before switching the webview fallback to a native process.
- A web extension host is itself a WebWorker; spawning another worker from a
  remote extension is not generally supported.
- Fresh's plugin sandbox is QuickJS: no Worker, no Node APIs, no DOM. It never
  lays out a graph; `tui/render.ts` runs layout in the Bun process and hands the
  plugin a finished frame. There is no Fresh multi-threading API to wrap.

Do not wrap the two Worker constructors behind one factory: their URLs, CSP,
lifecycle, transferable data and termination differ. Keep the operation-level
boundary (`layoutGraphView` / a future `LayoutRunner` with `run` + `cancel`).
That gives one business path while each host supplies a runner. Today the hosts
are: Rust/WASM Web Worker for web, bundled JS fallback for VS Code. Add an
extension-host `worker_threads` runner or a webview `asWebviewUri` WASM adapter
only if profiling shows VS Code full-repo layout is a real bottleneck.

## I/O work: AbortSignal

Graph loads, cbm HTTP requests and file/config reads should carry an
`AbortSignal`. The current `graphRequestId` generation counter prevents stale
results from being applied; a signal additionally releases the request and
stops retry loops. Keep both: the generation counter is the correctness guard,
the signal is the resource guard.

## Rules

- Do not put CPU-bound ELK work on the main thread just to get a Promise.
- Do not use `Promise.race()` as cancellation; it leaves the worker running.
- Keep one pooled worker per page/session; terminate it on abort or failure,
  not after every successful layout (terminating it creates a moving CDP target
  and defeats the worker warm-up).
- Keep the provisional grid data-only; it must never leak into SVG export.
- The measured Rust/WASM path is used for web and Node. Keep the `layoutGraphView`
  job boundary; do not leak engine-specific constructors into UI code.
