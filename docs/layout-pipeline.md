# Layout pipeline

The graph has two kinds of expensive work and they need different cancellation
mechanisms.

## Full mode: grid first, algorithm second

In `viewMode=full`, `GraphView` paints a deterministic `gridLayout()` immediately.
The selected `layered` / `force` layout then runs asynchronously and replaces the
grid when it finishes. This keeps the full repository usable while ELK is busy
and avoids a blank canvas. `layout=grid` skips the second step.

File/folder compound graphs keep the blocking ELK contour: the grid has no
folder-container geometry, so showing a folder-less grid first would be a lie.

## CPU-bound work: a real Web Worker

ELK runs in `elkjs/lib/elk-worker.min.js` through a browser `Worker`, not the
bundled fake worker. `GraphView` owns an `AbortController` per layout request:

```text
layout effect
  -> gridLayout() synchronously
  -> new AbortController()
  -> layoutGraphView(..., { signal, workerUrl })
       -> Worker
       -> abort => terminateWorker() + AbortError
```

`elkjs`'s bundled entry always replaces a supplied `workerFactory` when
`workerUrl` is present, so the browser path imports `elk-api.js` directly.
Node/TUI tests omit `workerUrl` and use the bundled fake worker.

This is multi-threading for CPU work. Async alone cannot interrupt a running
JavaScript/ELK traversal; `AbortSignal` without a worker only ignores the final
result.

VS Code webviews serve extension assets from a different origin; classic Web
Workers require same-origin scripts, so that host deliberately uses ELK's
main-thread fallback (still with the grid-first/progressive contour). The
standalone web host and browser host use the real worker.

## VS Code multi-threading

VS Code does **not** expose a public worker/multi-threading API. The options are
different mechanisms, not one API:

- A webview can create a Web Worker only from a `data:` or `blob:` URL. The
  extension asset URL is cross-origin; the documented workaround is
  `fetch(assetUrl) -> blob -> Worker(blobUrl)`. This project's CSP deliberately
  rejects `blob:` and `data:` script sources, so the webview falls back.
- A desktop extension host is Node and may use `worker_threads`, but those
  workers cannot use the instantiated `vscode` object. A worker would need a
  plain JSON protocol with the extension host.
- A web extension host is itself a WebWorker; spawning another worker from a
  remote extension is not generally supported.

Do not wrap the two Worker constructors behind one factory: their URLs, CSP,
lifecycle, transferable data and termination differ. Keep the operation-level
boundary (`layoutGraphView` / a future `LayoutRunner` with `run` + `cancel`).
That gives one business path while each host supplies a runner. Today the hosts
are: real Web Worker for web, main-thread fallback for VS Code. Add an
extension-host `worker_threads` runner only if profiling shows VS Code full-repo
layout is a real bottleneck.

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
- Future WebAssembly/SIMD path: evaluate `@openedges/elk-layout` (Rust/WASM
  simd128) or the upstream `elkjs/wasm` work before hand-writing a Zig engine.
