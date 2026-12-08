import { describe, expect, test } from "bun:test";

import {
  edgeBatchMode,
  groupEdgePaths,
  MAX_SVG_EDGE_BATCH_EDGES,
  nearestEdge,
  partitionEdges,
} from "../src/lib/graph/edge-layer";
import type { LaidOutEdge } from "../src/lib/graph/layout";

const edges: LaidOutEdge[] = [
  {
    id: "a-b",
    source: "a",
    target: "b",
    points: [{ x: 0, y: 0 }, { x: 100, y: 0 }],
  },
  {
    id: "a-c",
    source: "a",
    target: "c",
    points: [{ x: 0, y: 20 }, { x: 100, y: 20 }],
  },
  {
    id: "b-c",
    source: "b",
    target: "c",
    points: [{ x: 100, y: 0 }, { x: 100, y: 20 }],
  },
];

describe("edge layer", () => {
  test("keeps selected/related edges individual and batches the rest", () => {
    const related = {
      activeId: "a",
      nodes: new Set(["a", "b"]),
      edges: new Set(["a-b"]),
      directNodes: new Set(["b"]),
      directEdges: new Set(["a-b"]),
      pathNodes: new Set<string>(),
      pathEdges: new Set<string>(),
      directRoles: new Map(),
    };
    const parts = partitionEdges(edges, related, "a-c");
    expect(parts.individual.map((edge) => edge.id)).toEqual(["a-b", "a-c"]);
    expect(parts.batch.map((edge) => edge.id)).toEqual(["b-c"]);
  });

  test("groups edges by kind while keeping every path", () => {
    const groups = groupEdgePaths(edges, (id) => (id === "b-c" ? "IMPORTS" : "CALLS"));
    expect(groups.map((group) => [group.kind, group.count])).toEqual([
      ["CALLS", 2],
      ["IMPORTS", 1],
    ]);
    expect(groups[0].edgeIds).toEqual(["a-b", "a-c"]);
    expect(groups[0].d.match(/M/g)?.length).toBe(2);
    expect(groups[0].arrows.match(/M/g)?.length).toBe(2);
  });

  test("hits the nearest segment within tolerance", () => {
    expect(nearestEdge(edges, { x: 50, y: 3 }, 8)?.id).toBe("a-b");
    expect(nearestEdge(edges, { x: 50, y: 18 }, 8)?.id).toBe("a-c");
    expect(nearestEdge(edges, { x: 50, y: 8 }, 5)).toBeNull();
  });

  test("switches to canvas only above the batch threshold", () => {
    expect(edgeBatchMode(MAX_SVG_EDGE_BATCH_EDGES)).toBe("svg");
    expect(edgeBatchMode(MAX_SVG_EDGE_BATCH_EDGES + 1)).toBe("canvas");
  });
});
