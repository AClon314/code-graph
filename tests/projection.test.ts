import { expect, test } from "bun:test";

import { projectGraph } from "../src/lib/graph/projection";
import type { GraphViewData } from "../src/lib/graph/types";

const DATA: GraphViewData = {
  root: "",
  repository: true,
  truncated: false,
  nodes: [
    { id: "a", label: "Function", name: "a", qualifiedName: "p.a", filePath: "src/a.ts" },
    { id: "b", label: "Function", name: "b", qualifiedName: "p.b", filePath: "src/lib/b.ts" },
  ],
  edges: [{ id: "e", source: "a", target: "b", type: "CALLS" }],
};

test("symbol projection keeps semantic nodes", () => {
  expect(projectGraph(DATA, "symbol")).toBe(DATA);
});

test("file projection adds folders and one card per file", () => {
  const graph = projectGraph(DATA, "file", "demo");
  expect(graph.fileLevel).toBe(true);
  expect(graph.nodes.filter((node) => node.kind === "file")).toHaveLength(2);
  expect(graph.nodes.filter((node) => node.kind === "folder")).toHaveLength(3);
  expect(graph.edges).toHaveLength(1);
  expect(graph.edges[0]).toMatchObject({ source: "file:src/a.ts", target: "file:src/lib/b.ts" });
});

test("an existing file graph is already projected", () => {
  const files = projectGraph(DATA, "file", "demo");
  expect(projectGraph(files, "file", "demo")).toBe(files);
});
