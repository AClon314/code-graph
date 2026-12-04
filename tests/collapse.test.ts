import { expect, test } from "bun:test";

import { collapseFileGraph } from "../src/lib/graph/collapse";
import type { GraphViewData } from "../src/lib/graph/types";

const DATA: GraphViewData = {
  root: "",
  repository: true,
  fileLevel: true,
  truncated: false,
  nodes: [
    { id: "folder:", kind: "folder", label: "Folder", name: "repo", qualifiedName: "" },
    { id: "folder:src", kind: "folder", label: "Folder", name: "src", qualifiedName: "src", parentFolder: "folder:" },
    { id: "file:src/a.ts", kind: "file", label: "File", name: "a.ts", qualifiedName: "src/a.ts", parentFolder: "folder:src" },
    { id: "file:src/b.ts", kind: "file", label: "File", name: "b.ts", qualifiedName: "src/b.ts", parentFolder: "folder:src" },
    { id: "file:main.ts", kind: "file", label: "File", name: "main.ts", qualifiedName: "main.ts", parentFolder: "folder:" },
  ],
  edges: [
    { id: "a-b", source: "file:src/a.ts", target: "file:src/b.ts", type: "IMPORTS" },
    { id: "main-a", source: "file:main.ts", target: "file:src/a.ts", type: "IMPORTS" },
  ],
};

test("collapsing a folder hides descendants and rolls external edges", () => {
  const graph = collapseFileGraph(DATA, new Set(["folder:src"]));
  expect(graph.nodes.map((node) => node.id)).toEqual([
    "folder:",
    "folder:src",
    "file:main.ts",
  ]);
  expect(graph.edges).toHaveLength(1);
  expect(graph.edges[0]).toMatchObject({
    source: "file:main.ts",
    target: "folder:src",
    type: "IMPORTS",
    count: 1,
  });
});

test("collapsing the root keeps only the root container", () => {
  const graph = collapseFileGraph(DATA, new Set(["folder:"]));
  expect(graph.nodes.map((node) => node.id)).toEqual(["folder:"]);
  expect(graph.edges).toEqual([]);
});

test("no collapsed folders leaves the graph untouched", () => {
  expect(collapseFileGraph(DATA, new Set())).toBe(DATA);
});
