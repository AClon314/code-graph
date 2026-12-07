/**
 * `granularity` decides what a leaf node is; `treeBy` decides how leaves are
 * grouped. Keeping them separate preserves useful combinations such as flat
 * file cards and symbols inside directory containers.
 */
import { buildFileRepositoryView } from "./file-graph";
import { groupSymbolsByDirectory } from "./symbol-tree";
import type { GraphViewData } from "./types";

export type GraphGranularity = "symbol" | "file";
export type GraphTreeBy = "none" | "directory";

export const GRAPH_GRANULARITIES: readonly GraphGranularity[] = ["symbol", "file"];
export const GRAPH_TREE_BYS: readonly GraphTreeBy[] = ["none", "directory"];

export interface GraphProjectionOptions {
  granularity: GraphGranularity;
  treeBy: GraphTreeBy;
}

export function projectGraph(
  data: GraphViewData,
  options: GraphProjectionOptions,
  rootName = "repo",
): GraphViewData {
  if (data.fileLevel) return data;
  if (options.granularity === "file") {
    const view = buildFileRepositoryView(data, rootName);
    return options.treeBy === "directory" ? view.graph : view.files;
  }
  return options.treeBy === "directory"
    ? groupSymbolsByDirectory(data, rootName)
    : data;
}
