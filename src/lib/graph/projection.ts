/**
 * `treeBy` is a grouping choice, not a different data source. `none` keeps the
 * flat symbol graph (the default); `file` builds the optional file/folder
 * projection. `module` is reserved until the backend supplies a real module
 * path instead of a single package label.
 */
import { buildFileRepositoryView } from "./file-graph";
import type { GraphViewData } from "./types";

export type GraphTreeBy = "none" | "file";

export const GRAPH_TREE_BYS: readonly GraphTreeBy[] = ["none", "file"];

export function projectGraph(
  data: GraphViewData,
  treeBy: GraphTreeBy,
  rootName = "repo",
): GraphViewData {
  if (treeBy === "none" || data.fileLevel) return data;
  return buildFileRepositoryView(data, rootName).graph;
}
