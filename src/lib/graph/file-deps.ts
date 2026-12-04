/**
 * Project cbm's symbol-level repository map onto file nodes and file edges.
 *
 * The full repository view is intentionally file-first: 200-500 cards are
 * readable, 1,400+ symbol cards are not. Edge types are preserved; the label
 * only supplies the human-facing Code Canvas-style name.
 */
import type { GraphViewData, GraphViewEdge, GraphViewNode } from "./types";
import { baseName, fileId, folderId, folderPathOf, normalizeFilePath } from "./tree";

const FILE_DEPENDENCY_LABELS: Record<string, string> = {
  IMPORTS: "Imports",
  CALLS: "Uses",
  USAGE: "Uses",
  REFERENCES_FILE: "References",
  REFERENCES: "References",
  INHERITS: "Inherits",
  IMPLEMENTS: "Conforms",
  AUGMENTS: "Augments",
  CONFIGURES: "Configures",
  TESTS: "Tests",
  RENDERS: "Renders",
  LOADS: "Loads resource",
};

const CONTAINMENT_TYPES = new Set(["CONTAINS", "DECLARES", "DEFINES"]);

export interface FileDependencyOptions {
  /** Keep an import/reference from a file to itself. Defaults to false. */
  keepSelf?: boolean;
}

export function fileDependencyLabel(type: string): string {
  return FILE_DEPENDENCY_LABELS[type] ?? type;
}

/**
 * Build file-level nodes and `(source, target, type)` edges.
 *
 * A file node's `symbolCount` is the number of original symbol nodes mapped to
 * it; edge weights are summed after projection so the renderer can draw a
 * heavier line for repeated imports/calls.
 */
export function projectFileDependencies(
  data: GraphViewData,
  options: FileDependencyOptions = {},
): GraphViewData {
  const nodes = new Map<string, GraphViewNode>();
  const fileBySymbol = new Map<string, string>();

  for (const node of data.nodes) {
    if (!node.filePath) continue;
    const path = normalizeFilePath(node.filePath);
    if (!path) continue;
    const id = fileId(path);
    fileBySymbol.set(node.id, id);
    const existing = nodes.get(id);
    if (existing) {
      existing.symbolCount = (existing.symbolCount ?? 0) + 1;
      continue;
    }
    nodes.set(id, {
      id,
      kind: "file",
      label: "File",
      name: baseName(path),
      qualifiedName: path,
      filePath: path,
      parentFolder: folderId(folderPathOf(path)),
      symbolCount: 1,
    });
  }

  const edges = new Map<string, GraphViewEdge>();
  for (const edge of data.edges) {
    if (CONTAINMENT_TYPES.has(edge.type)) continue;
    const source = fileBySymbol.get(edge.source);
    const target = fileBySymbol.get(edge.target);
    if (!source || !target) continue;
    if (!options.keepSelf && source === target) continue;
    const key = `${source}\u0000${target}\u0000${edge.type}`;
    const existing = edges.get(key);
    if (existing) {
      existing.count = (existing.count ?? 1) + (edge.count ?? 1);
      continue;
    }
    edges.set(key, {
      id: `${edge.type}:${source}->${target}`,
      source,
      target,
      type: edge.type,
      label: fileDependencyLabel(edge.type),
      count: edge.count ?? 1,
    });
  }

  return {
    root: "",
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    truncated: data.truncated,
    repository: true,
    fileLevel: true,
    nodesTruncated: data.nodesTruncated,
    edgesTruncated: data.edgesTruncated,
  };
}

/** Historical name used by the repository view. */
export const aggregateRepositoryByFile = projectFileDependencies;
