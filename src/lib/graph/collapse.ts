/** Collapse file folders for the optional file projection. */
import { rollupEdges } from "./rollup";
import type { GraphViewData } from "./types";

/**
 * Keep each collapsed folder as a single visible node, hide its descendants,
 * and roll their edges into the folder. Internal edges disappear instead of
 * becoming self loops.
 */
export function collapseFileGraph(
  data: GraphViewData,
  collapsed: ReadonlySet<string>,
): GraphViewData {
  if ((!data.fileLevel && !data.compound) || collapsed.size === 0) return data;
  const byId = new Map(data.nodes.map((node) => [node.id, node]));
  const containerOf = (id: string): string | null => {
    let node = byId.get(id);
    if (!node) return null;
    const seen = new Set<string>();
    while (node?.parentFolder && !seen.has(node.id)) {
      seen.add(node.id);
      if (collapsed.has(node.parentFolder)) return node.parentFolder;
      node = byId.get(node.parentFolder);
    }
    return byId.has(id) ? id : null;
  };
  return {
    ...data,
    nodes: data.nodes.filter((node) => containerOf(node.id) === node.id),
    edges: rollupEdges(data.edges, containerOf),
  };
}
