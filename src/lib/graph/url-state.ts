import type { LayoutAlgorithm } from "./layout";
import type { NeighborhoodDepth } from "./neighborhood";

export type SourceKind = "computed" | "cbm";
export type GraphRenderer = "d3" | "orchgraph";
export type { LayoutAlgorithm } from "./layout";
/** null means the depth field is empty: expand to the full reachable graph. */
export type Depth = NeighborhoodDepth;

export interface SourceDefaults {
  project: string;
  symbol: string;
}

/** Source defaults, also used when switching source at runtime. */
export const SOURCE_DEFAULTS: Record<SourceKind, SourceDefaults> = {
  computed: {
    project: "demo",
    symbol: "",
  },
  cbm: {
    project: "",
    symbol: "",
  },
};

export const LAYOUT_ALGORITHMS: readonly LayoutAlgorithm[] = ["layered", "force", "grid"];

/**
 * The address bar carries one portable global symbol path:
 *
 *   ?path=demo//src/lib/user-repo.ts%23UserRepo
 *
 * A bare `/` is valid inside a query value, so it stays readable. `#` is the
 * only separator that must be escaped (it would otherwise start the fragment),
 * and form separators (`&`, `=`, `+`) are escaped too.
 */
export function encodeGraphPath(path: string): string {
  return encodeURIComponent(path)
    .replace(/%2F/gi, "/")
    .replace(/%3A/gi, ":")
    .replace(/%40/gi, "@");
}

export function formatGraphUrl(path: string): string {
  return `?path=${encodeGraphPath(path)}`;
}

/** Read the single graph-state parameter; older verbose URLs are ignored. */
export function parseGraphPath(search: string): string | null {
  const value = new URLSearchParams(search).get("path")?.trim() ?? "";
  return value || null;
}
