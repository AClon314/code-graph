import { describe, expect, test } from "bun:test";

import { rollupEdges, rollupGraph, type ContainerOf } from "../src/lib/graph/rollup";
import type { GraphViewData } from "../src/lib/graph/types";

const DATA: GraphViewData = {
  root: "",
  repository: true,
  truncated: false,
  nodes: [
    { id: "a", label: "File", name: "a", qualifiedName: "a" },
    { id: "b", label: "File", name: "b", qualifiedName: "b" },
  ],
  edges: [
    { id: "a-b-imports-1", source: "a", target: "b", type: "IMPORTS", count: 2 },
    { id: "a-b-imports-2", source: "a", target: "b", type: "IMPORTS", count: 3 },
    { id: "a-b-uses", source: "a", target: "b", type: "USAGE", count: 1 },
  ],
};

describe("folder edge rollup", () => {
  test("merges equal (source, target, type) edges and sums counts", () => {
    const containerOf: ContainerOf = (id) => (id === "a" ? "folder:a" : "folder:b");
    const edges = rollupEdges(DATA.edges, containerOf);
    expect(edges).toEqual([
      {
        id: "IMPORTS:folder:a->folder:b",
        source: "folder:a",
        target: "folder:b",
        type: "IMPORTS",
        label: undefined,
        count: 5,
      },
      {
        id: "USAGE:folder:a->folder:b",
        source: "folder:a",
        target: "folder:b",
        type: "USAGE",
        label: undefined,
        count: 1,
      },
    ]);
  });

  test("drops internal edges unless keepInternal is set", () => {
    const sameContainer: ContainerOf = () => "folder:src";
    expect(rollupEdges(DATA.edges, sameContainer)).toEqual([]);
    expect(
      rollupEdges(DATA.edges, sameContainer, { keepInternal: true }).map((edge) => [
        edge.type,
        edge.count,
      ]),
    ).toEqual([
      ["IMPORTS", 5],
      ["USAGE", 1],
    ]);
  });

  test("drops edges whose endpoints have no visible container", () => {
    const edges = rollupEdges(DATA.edges, (id) => (id === "a" ? "folder:a" : null));
    expect(edges).toEqual([]);
  });

  test("rolls only edges and leaves the node set to the caller", () => {
    const graph = rollupGraph(DATA, () => "folder:all");
    expect(graph.nodes).toBe(DATA.nodes);
    expect(graph.edges).toEqual([]);
    expect(graph.repository).toBe(true);
  });
});
