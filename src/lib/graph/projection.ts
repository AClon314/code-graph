/**
 * Repository projection is a UI choice, not a different data source. Symbol
 * mode is the default; file mode is an optional Code Canvas-style projection
 * built from the same semantic graph.
 */
import { buildFileRepositoryView } from "./file-graph";
import type { GraphViewData } from "./types";

export type GraphProjection = "symbol" | "file";

export const GRAPH_PROJECTIONS: readonly GraphProjection[] = ["symbol", "file"];

export function projectGraph(
  data: GraphViewData,
  projection: GraphProjection,
  rootName = "repo",
): GraphViewData {
  if (projection === "symbol" || data.fileLevel) return data;
  return buildFileRepositoryView(data, rootName).graph;
}
