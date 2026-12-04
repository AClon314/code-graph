import { describe, expect, test } from "bun:test";

import {
  aggregateRepositoryByFile,
  fileDependencyLabel,
  projectFileDependencies,
} from "../src/lib/graph/file-deps";
import type { GraphViewData } from "../src/lib/graph/types";
import { folderId } from "../src/lib/graph/tree";

const DATA: GraphViewData = {
  root: "",
  repository: true,
  truncated: false,
  nodes: [
    {
      id: "sym:a",
      label: "Function",
      name: "a",
      qualifiedName: "pkg.a",
      filePath: "src/a.ts",
    },
    {
      id: "sym:b",
      label: "Function",
      name: "b",
      qualifiedName: "pkg.b",
      filePath: "src/a.ts",
    },
    {
      id: "sym:c",
      label: "Class",
      name: "C",
      qualifiedName: "pkg.C",
      filePath: "src/lib/c.ts",
    },
    {
      id: "sym:missing",
      label: "Function",
      name: "missing",
      qualifiedName: "pkg.missing",
    },
  ],
  edges: [
    { id: "e1", source: "sym:a", target: "sym:c", type: "IMPORTS" },
    { id: "e2", source: "sym:b", target: "sym:c", type: "IMPORTS", count: 2 },
    { id: "e3", source: "sym:c", target: "sym:a", type: "CALLS", count: 2 },
    { id: "self", source: "sym:a", target: "sym:b", type: "USAGE" },
    { id: "contains", source: "sym:a", target: "sym:c", type: "CONTAINS" },
    { id: "missing", source: "sym:missing", target: "sym:c", type: "USAGE" },
  ],
};

describe("file dependency projection", () => {
  test("maps symbol nodes to unique file nodes with symbol counts", () => {
    const graph = projectFileDependencies(DATA);
    expect(graph.repository).toBe(true);
    expect(graph.fileLevel).toBe(true);
    expect(graph.nodes).toHaveLength(2);

    const a = graph.nodes.find((node) => node.id === "file:src/a.ts")!;
    expect(a).toMatchObject({
      kind: "file",
      label: "File",
      name: "a.ts",
      qualifiedName: "src/a.ts",
      filePath: "src/a.ts",
      parentFolder: folderId("src"),
      symbolCount: 2,
    });

    const c = graph.nodes.find((node) => node.id === "file:src/lib/c.ts")!;
    expect(c).toMatchObject({
      parentFolder: folderId("src/lib"),
      symbolCount: 1,
    });
  });

  test("aggregates file edges by (source, target, type) and preserves kind", () => {
    const graph = projectFileDependencies(DATA);
    const imports = graph.edges.find((edge) => edge.type === "IMPORTS")!;
    expect(imports).toMatchObject({
      source: "file:src/a.ts",
      target: "file:src/lib/c.ts",
      label: "Imports",
      count: 3,
    });

    const uses = graph.edges.find((edge) => edge.type === "CALLS")!;
    expect(uses).toMatchObject({
      source: "file:src/lib/c.ts",
      target: "file:src/a.ts",
      label: "Uses",
      count: 2,
    });
    expect(graph.edges.find((edge) => edge.type === "USAGE")).toBeUndefined();
    expect(graph.edges.find((edge) => edge.type === "CONTAINS")).toBeUndefined();
  });

  test("can keep self-file edges and exposes the historical alias", () => {
    const graph = aggregateRepositoryByFile(DATA, { keepSelf: true });
    expect(graph.edges.some((edge) => edge.type === "USAGE")).toBe(true);
  });

  test("has stable labels including unknown edge types", () => {
    expect(fileDependencyLabel("IMPORTS")).toBe("Imports");
    expect(fileDependencyLabel("IMPLEMENTS")).toBe("Conforms");
    expect(fileDependencyLabel("CUSTOM")).toBe("CUSTOM");
  });
});
