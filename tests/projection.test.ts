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

test("symbol + none keeps the flat graph", () => {
  expect(projectGraph(DATA, { granularity: "symbol", treeBy: "none" })).toBe(DATA);
});

test("symbol + directory groups symbols under folders", () => {
  const graph = projectGraph(
    DATA,
    { granularity: "symbol", treeBy: "directory" },
    "demo",
  );
  expect(graph.compound).toBe(true);
  expect(graph.fileLevel).toBeUndefined();
  expect(graph.nodes.filter((node) => node.kind === "folder")).toHaveLength(3);
  expect(graph.nodes.filter((node) => node.kind === "symbol" || !node.kind)).toHaveLength(2);
  expect(graph.edges).toHaveLength(1);
});

test("file + directory adds folder containers and one card per file", () => {
  const graph = projectGraph(
    DATA,
    { granularity: "file", treeBy: "directory" },
    "demo",
  );
  expect(graph.fileLevel).toBe(true);
  expect(graph.nodes.filter((node) => node.kind === "file")).toHaveLength(2);
  expect(graph.nodes.filter((node) => node.kind === "folder")).toHaveLength(3);
  expect(graph.edges).toHaveLength(1);
  expect(graph.edges[0]).toMatchObject({
    source: "file:src/a.ts",
    target: "file:src/lib/b.ts",
  });
});

test("file + none keeps file cards without folder containers", () => {
  const graph = projectGraph(DATA, { granularity: "file", treeBy: "none" });
  expect(graph.fileLevel).toBe(true);
  expect(graph.nodes.filter((node) => node.kind === "file")).toHaveLength(2);
  expect(graph.nodes.some((node) => node.kind === "folder")).toBe(false);
});

test("an existing file graph is already projected", () => {
  const files = projectGraph(
    DATA,
    { granularity: "file", treeBy: "directory" },
    "demo",
  );
  expect(
    projectGraph(files, { granularity: "file", treeBy: "directory" }, "demo"),
  ).toBe(files);
});
