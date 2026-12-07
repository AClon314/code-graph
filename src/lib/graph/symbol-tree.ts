/** Optional directory containers for a flat symbol graph. */
import { buildFileTree, folderGraphNodes, folderId, folderPathOf } from "./tree";
import type { GraphViewData } from "./types";

/**
 * Put symbols inside folder containers without aggregating them into file
 * cards. The folder hierarchy still comes only from `filePath`, so every
 * intermediate split is a directory; symbols remain the leaves.
 */
export function groupSymbolsByDirectory(
  data: GraphViewData,
  rootName = "repo",
): GraphViewData {
  if (data.fileLevel) return data;
  const filePaths = data.nodes
    .map((node) => node.filePath)
    .filter((path): path is string => Boolean(path));
  const tree = buildFileTree(
    filePaths.map((path) => ({ path, symbolCount: 1 })),
    rootName,
  );
  const folders = folderGraphNodes(tree);
  const folderIds = new Set(folders.map((folder) => folder.id));
  const nodes = data.nodes.map((node) => {
    const parent = node.filePath
      ? folderId(folderPathOf(node.filePath))
      : folderId("");
    return folderIds.has(parent) ? { ...node, parentFolder: parent } : node;
  });
  return {
    ...data,
    root: "",
    nodes: [...folders, ...nodes],
    compound: true,
  };
}
