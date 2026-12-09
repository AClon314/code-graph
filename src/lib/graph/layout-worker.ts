import workerUrl from "elkjs/lib/elk-worker.min.js?url";

/**
 * Vite's `?url` is root-absolute. The standalone web host can use it, but a
 * VS Code webview resource lives under its own origin; the extension injects
 * the exact `asWebviewUri` value through this meta tag.
 */
function resolveWorkerUrl(url: string): string {
  if (typeof document !== "undefined") {
    const injected = document
      .querySelector('meta[name="code-graph-worker-url"]')
      ?.getAttribute("content");
    // A VS Code webview resource is served from a different origin; classic
    // workers must be same-origin, so use ELK's main-thread fallback there.
    if (injected) return "";
  }
  if (!url.startsWith("/") || typeof document === "undefined") return url;
  return new URL(`.${url}`, document.baseURI).href;
}

export const ELK_WORKER_URL = resolveWorkerUrl(workerUrl);
