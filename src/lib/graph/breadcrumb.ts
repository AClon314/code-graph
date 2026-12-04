/** Convert the active canvas node into a compact project/path breadcrumb. */
import type { GraphViewNode } from "./types";
import { baseName, normalizeFilePath } from "./tree";

export interface GraphBreadcrumb {
  project: string;
  folders: string[];
  leaf: string;
  title: string;
}

export function graphBreadcrumb(
  node: GraphViewNode | null,
  project: string,
  fallback = "repository",
): GraphBreadcrumb {
  const prefix = project || "repo";
  if (!node) {
    return { project: prefix, folders: [], leaf: fallback, title: `${prefix}/` };
  }

  if (node.kind === "folder") {
    const path = normalizeFilePath(node.qualifiedName);
    const folders = path.split("/").filter(Boolean);
    const leaf = folders.pop() || node.name || prefix;
    return {
      project: prefix,
      folders,
      leaf,
      title: [prefix, path].filter(Boolean).join("/"),
    };
  }

  const filePath = normalizeFilePath(node.filePath || "");
  if (!filePath) {
    const leaf = node.name || node.qualifiedName || fallback;
    return { project: prefix, folders: [], leaf, title: `${prefix}/${leaf}` };
  }
  const parts = filePath.split("/").filter(Boolean);
  const file = parts.pop() || baseName(filePath) || node.name;
  const symbol = node.kind !== "file";
  const leaf = symbol ? `${file}#${node.name}` : file;
  return {
    project: prefix,
    folders: parts,
    leaf,
    title: [prefix, filePath].filter(Boolean).join("/") +
      (symbol ? `#${node.name}` : ""),
  };
}
