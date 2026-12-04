/**
 * Compose file dependencies and the folder tree into the first repository
 * view. No Svelte/DOM code lives here, so the canvas can be tested with plain
 * bun tests and a future worker can reuse the same projection.
 */
import { projectFileDependencies } from "./file-deps";
import {
  buildFileTree,
  fileGraphNodes,
  folderGraphNodes,
  type FileTree,
} from "./tree";
import type { GraphViewData } from "./types";

export interface FileRepositoryView {
  /** Full repository view: folder nodes + file nodes + file edges. */
  graph: GraphViewData;
  /** File-only dependency graph, before folders are added. */
  files: GraphViewData;
  tree: FileTree;
  rootName: string;
}

export function buildFileRepositoryView(
  data: GraphViewData,
  rootName = "repo",
): FileRepositoryView {
  const files = projectFileDependencies(data);
  const tree = buildFileTree(
    files.nodes.map((node) => ({
      path: node.filePath ?? node.qualifiedName,
      symbolCount: node.symbolCount ?? 0,
    })),
    rootName,
  );
  return {
    files,
    tree,
    rootName,
    graph: {
      root: "",
      nodes: [...folderGraphNodes(tree), ...fileGraphNodes(tree)],
      edges: files.edges,
      truncated: files.truncated,
      repository: true,
      fileLevel: true,
      nodesTruncated: files.nodesTruncated,
      edgesTruncated: files.edgesTruncated,
    },
  };
}
