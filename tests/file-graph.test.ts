import { expect, test } from "bun:test";

import { buildFileRepositoryView } from "../src/lib/graph/file-graph";
import type { GraphViewData } from "../src/lib/graph/types";
import { folderId } from "../src/lib/graph/tree";

const DATA: GraphViewData = {
  root: "",
  repository: true,
  truncated: false,
  nodes: [
    { id: "a", label: "Function", name: "a", qualifiedName: "p.a", filePath: "src/a.ts" },
    { id: "b", label: "Function", name: "b", qualifiedName: "p.b", filePath: "src/lib/b.ts" },
  ],
  edges: [{ id: "e", source: "a", target: "b", type: "IMPORTS" }],
};

test("buildFileRepositoryView combines folder containers and file cards", () => {
  const view = buildFileRepositoryView(DATA, "demo");
  expect(view.rootName).toBe("demo");
  expect(view.files.nodes.map((node) => node.id)).toEqual([
    "file:src/a.ts",
    "file:src/lib/b.ts",
  ]);
  expect(view.tree.root.fileCount).toBe(2);
  expect(view.graph.fileLevel).toBe(true);
  expect(view.graph.nodes.filter((node) => node.kind === "folder").map((node) => node.id)).toEqual([
    folderId(""),
    folderId("src"),
    folderId("src/lib"),
  ]);
  expect(view.graph.nodes.filter((node) => node.kind === "file").map((node) => node.id)).toEqual([
    "file:src/a.ts",
    "file:src/lib/b.ts",
  ]);
  expect(view.graph.edges).toHaveLength(1);
});
