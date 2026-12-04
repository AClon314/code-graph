import { expect, test } from "bun:test";

import { graphBreadcrumb } from "../src/lib/graph/breadcrumb";
import type { GraphViewNode } from "../src/lib/graph/types";

const file: GraphViewNode = {
  id: "file:src/lib/a.ts",
  kind: "file",
  label: "File",
  name: "a.ts",
  qualifiedName: "src/lib/a.ts",
  filePath: "src/lib/a.ts",
};
const symbol: GraphViewNode = {
  id: "p.a",
  label: "Function",
  name: "a",
  qualifiedName: "p.a",
  filePath: "src/lib/a.ts",
};

test("file cards and symbols share the folder path", () => {
  expect(graphBreadcrumb(file, "demo")).toMatchObject({
    project: "demo",
    folders: ["src", "lib"],
    leaf: "a.ts",
  });
  expect(graphBreadcrumb(symbol, "demo").leaf).toBe("a.ts#a");
  expect(graphBreadcrumb(symbol, "demo").title).toBe("demo/src/lib/a.ts#a");
});

test("folders and the empty selection fall back cleanly", () => {
  expect(graphBreadcrumb({
    id: "folder:src/lib",
    kind: "folder",
    label: "Folder",
    name: "lib",
    qualifiedName: "src/lib",
  }, "demo")).toMatchObject({ folders: ["src"], leaf: "lib" });
  expect(graphBreadcrumb(null, "demo")).toMatchObject({ folders: [], leaf: "repository" });
  expect(graphBreadcrumb({ id: "x", label: "Function", name: "x", qualifiedName: "p.x" }, "demo")).toMatchObject({
    folders: [],
    leaf: "x",
    title: "demo/x",
  });
});
