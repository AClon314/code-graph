// oxlint-disable-next-line import/default -- Vite returns a URL string.
import workerUrl from "./elk-worker.openedges.ts?worker&url";

/**
 * Vite returns a root-absolute worker URL. The standalone web host can use it;
 * a VS Code webview cannot because extension assets are cross-origin, so that
 * host uses the bundled fallback instead.
 */
function resolveWorkerUrl(url: string): string {
  // A VS Code webview resource is served from a different origin; classic
  // workers must be same-origin, so use the bundled JS engine there.
  if (typeof (globalThis as { acquireVsCodeApi?: unknown }).acquireVsCodeApi === "function") {
    return "";
  }
  if (!url.startsWith("/") || typeof document === "undefined") return url;
  return new URL(`.${url}`, document.baseURI).href;
}

export const ELK_WORKER_URL = resolveWorkerUrl(workerUrl);
