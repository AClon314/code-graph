import { expect, test } from "bun:test";

import { loadNeighborhood } from "../src/lib/graph/neighborhood";
import { repositorySource } from "../src/lib/graph/repository-source";
import type { GraphViewData } from "../src/lib/graph/types";

const data: GraphViewData = {
  root: "",
  repository: true,
  truncated: false,
  nodes: [
    {
      id: "10",
      symbolId: 10,
      kind: "symbol",
      label: "Function",
      name: "a",
      qualifiedName: "p.a",
      filePath: "a.ts",
      startLine: 1,
      startColumn: 1,
    },
    {
      id: "11",
      symbolId: 11,
      kind: "symbol",
      label: "Function",
      name: "b",
      qualifiedName: "p.b",
      filePath: "b.ts",
      startLine: 2,
      startColumn: 1,
    },
    {
      id: "12",
      symbolId: 12,
      kind: "symbol",
      label: "Class",
      name: "C",
      qualifiedName: "p.C",
      filePath: "c.ts",
      startLine: 3,
      startColumn: 1,
    },
  ],
  edges: [
    { id: "e1", source: "10", target: "11", type: "CALLS" },
    { id: "e2", source: "12", target: "10", type: "USAGE" },
  ],
};

test("repository source serves callers and callees without network calls", async () => {
  const source = repositorySource(data);
  expect(source.has("p.a")).toBe(true);
  expect(source.has("#11")).toBe(true);
  expect(source.has("missing")).toBe(false);
  const bundle = await source.symbol("p", "p.a");

  expect(bundle.node).toMatchObject({ id: 10, name: "a", qualifiedName: "p.a" });
  expect(bundle.callees).toMatchObject([
    { id: 11, type: "CALLS", qualifiedName: "p.b" },
  ]);
  expect(bundle.callers).toMatchObject([
    { id: 12, type: "USAGE", qualifiedName: "p.C" },
  ]);
  expect((await source.symbol("p", "#11")).node.qualifiedName).toBe("p.b");
  await expect(source.symbol("p", "missing")).rejects.toThrow("symbol not found");
});

test("neighborhood BFS over the repository map keeps qualified ids", async () => {
  const graph = await loadNeighborhood(repositorySource(data), "p", "p.a", {
    depth: 1,
    direction: "both",
  });

  expect(graph.root).toBe("p.a");
  expect(graph.nodes.map((node) => node.id).sort()).toEqual(["p.C", "p.a", "p.b"]);
  expect(graph.edges.map((edge) => [edge.source, edge.target, edge.type]).sort()).toEqual([
    ["p.C", "p.a", "USAGE"],
    ["p.a", "p.b", "CALLS"],
  ]);
});
