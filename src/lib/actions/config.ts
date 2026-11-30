import type { ExtensionApi, Runtime } from "../../extension/api";
import type { StatusState } from "../state/code-graph";
import { toNativePath, toUnixPath } from "../symbol-path";
import { encodeGraphPath } from "../graph/url-state";

function isAbsolutePath(value: string): boolean {
  return value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value);
}

function joinPath(root: string, value: string): string {
  return `${root.replace(/[\\/]+$/, "")}/${value.replace(/^[\\/]+/, "")}`;
}

/** Open a config file in the host editor, or the browser `/input` route. */
export function openConfigPath(
  path: string,
  runtime: Runtime,
  api: Pick<ExtensionApi, "openLocation">,
  status: StatusState,
  workspaceRoot = "",
): void {
  if (!path) return;
  if (runtime === "browser") {
    const globalRoot = toUnixPath(
      typeof __CODE_GRAPH_GLOBAL_CONFIG__ === "string"
        ? __CODE_GRAPH_GLOBAL_CONFIG__
        : "",
    ).replace(/\/+$/, "");
    const globalPath = Boolean(globalRoot) && toUnixPath(path).startsWith(`${globalRoot}/`);
    const root = toUnixPath(workspaceRoot).replace(/\/+$/, "");
    const absolute = globalPath || !workspaceRoot
      ? path
      : isAbsolutePath(path) && toUnixPath(path).startsWith(`${root}/`)
        ? path
        : joinPath(workspaceRoot, path);
    const params = new URLSearchParams();
    const theme = document.documentElement.dataset.codeGraphTheme;
    if (theme) params.set("theme", theme);
    const extra = params.toString();
    const query = `path=${encodeGraphPath(absolute)}${extra ? `&${extra}` : ""}`;
    // Same-origin child tab: keep the opener so /input can offer Close.
    window.open(`/input?${query}`, "_blank");
    return;
  }
  void api.openLocation({ path: toNativePath(path), line: 1, column: 1 }).catch((cause) => {
    status.error = `Could not open ${path}: ${cause instanceof Error ? cause.message : String(cause)}`;
  });
}
