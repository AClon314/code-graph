/**
 * ELK engine lifecycle: worker reuse, host fallback and abort cleanup.
 *
 * Kept separate from graph geometry so the layout pipeline can be tested with
 * deterministic fallbacks while this module owns the long-lived worker.
 */
import ELK from "@openedges/elk-layout";
import ElkJs from "elkjs/lib/elk.bundled.js";

import type { ElkNode, LayoutEngine } from "./elk-types";

function abortError(): Error {
  const error = new Error("Layout aborted");
  error.name = "AbortError";
  return error;
}

/** The Rust ELK port's direct mode has no worker to terminate. */
function terminateElk(elk: LayoutEngine): void {
  try {
    elk.terminateWorker();
  } catch {
    // No real worker (Node/direct fallback): nothing to terminate.
  }
}

let pooledWorkerElk: LayoutEngine | null = null;
let pooledWorkerUrl = "";

/** Reuse one browser worker across layouts so CDP/perf tooling sees a stable target. */
export function pooledElk(workerUrl: string): LayoutEngine {
  if (pooledWorkerElk && pooledWorkerUrl === workerUrl) return pooledWorkerElk;
  pooledWorkerElk = createElk(workerUrl);
  pooledWorkerUrl = workerUrl;
  return pooledWorkerElk;
}

function resetPooledElk(): void {
  const elk = pooledWorkerElk;
  pooledWorkerElk = null;
  pooledWorkerUrl = "";
  if (elk) terminateElk(elk);
}

function isVsCodeWebview(): boolean {
  return typeof (globalThis as { acquireVsCodeApi?: unknown }).acquireVsCodeApi === "function";
}

export function createElk(workerUrl?: string): LayoutEngine {
  // VS Code serves webview assets from a different origin; the Rust WASM
  // browser entry resolves its asset relative to the webview and gets a 401.
  // Keep the bundled JS engine for that host until an asWebviewUri-aware
  // runner is wired in.
  if (isVsCodeWebview()) return new ElkJs();
  if (workerUrl && typeof Worker !== "undefined") {
    try {
      // The package's browser entry uses the same worker protocol as elkjs.
      // Vite bundles the custom worker entry (and its WASM asset).
      return new ELK({
        workerUrl,
        workerFactory: (url) => new Worker(url ?? workerUrl, { type: "module" }),
      });
    } catch (cause) {
      console.warn("[code-graph] ELK worker unavailable; falling back to main thread", cause);
    }
  }
  return new ELK();
}

/** Run ELK without letting an aborted worker completion overwrite the caller. */
export function layoutWithElk(
  elk: LayoutEngine,
  graph: ElkNode,
  signal?: AbortSignal,
  keepWorker = false,
): Promise<ElkNode> {
  if (signal?.aborted) {
    if (keepWorker) resetPooledElk();
    else terminateElk(elk);
    return Promise.reject(abortError());
  }
  const request = elk.layout(graph);
  if (!signal) {
    return request.finally(() => terminateElk(elk));
  }
  return new Promise((resolve, reject) => {
    const cleanup = (terminate: boolean): void => {
      signal.removeEventListener("abort", onAbort);
      if (terminate) {
        if (keepWorker) resetPooledElk();
        else terminateElk(elk);
      }
    };
    const onAbort = (): void => {
      cleanup(true);
      reject(abortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    request.then(
      (value) => {
        cleanup(!keepWorker);
        resolve(value);
      },
      (cause) => {
        cleanup(true);
        reject(cause);
      },
    );
  });
}
