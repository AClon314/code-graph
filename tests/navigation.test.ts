import { expect, test } from "bun:test";

import {
  adjacentSibling,
  firstNeighbor,
  navigationTarget,
  rememberNavigationPath,
} from "../src/lib/graph/navigation";
import type { GraphViewData } from "../src/lib/graph/types";

const DATA: GraphViewData = {
  root: "root",
  truncated: false,
  nodes: [
    { id: "root", label: "Function", name: "root", qualifiedName: "root" },
    { id: "a", label: "Function", name: "a", qualifiedName: "a" },
    { id: "b", label: "Function", name: "b", qualifiedName: "b" },
    { id: "c", label: "Function", name: "c", qualifiedName: "c" },
  ],
  edges: [
    { id: "r-a", source: "root", target: "a", type: "CALLS" },
    { id: "r-b", source: "root", target: "b", type: "CALLS" },
    { id: "a-c", source: "a", target: "c", type: "CALLS" },
  ],
};

test("first neighbour follows edge direction in graph order", () => {
  expect(firstNeighbor(DATA, "root", "callees")?.id).toBe("a");
  expect(firstNeighbor(DATA, "c", "callers")?.id).toBe("a");
  expect(firstNeighbor(DATA, "root", "callers")).toBeUndefined();
});

test("siblings share a first caller and do not wrap", () => {
  expect(adjacentSibling(DATA, "a", 1)?.id).toBe("b");
  expect(adjacentSibling(DATA, "b", -1)?.id).toBe("a");
  expect(adjacentSibling(DATA, "b", 1)).toBeUndefined();
  expect(adjacentSibling(DATA, "c", 1)).toBeUndefined();
});

const TREE: GraphViewData = {
  root: "1",
  truncated: false,
  nodes: ["1", "11", "111", "1111", "2", "22", "2222"].map((id) => ({
    id,
    label: "Function",
    name: id,
    qualifiedName: id,
  })),
  edges: [
    { id: "1-11", source: "1", target: "11", type: "CALLS" },
    { id: "11-111", source: "11", target: "111", type: "CALLS" },
    { id: "111-1111", source: "111", target: "1111", type: "CALLS" },
    { id: "1-2", source: "1", target: "2", type: "CALLS" },
    { id: "2-22", source: "2", target: "22", type: "CALLS" },
    { id: "22-2222", source: "22", target: "2222", type: "CALLS" },
  ],
};

test("W/S follows the remembered branch when returning to an ancestor", () => {
  let path = ["22"];
  expect(navigationTarget(TREE, "22", "callees", 1, path)?.id).toBe("2222");
  path = rememberNavigationPath(path, "22", "2222", "callees");
  expect(path).toEqual(["22", "2222"]);

  expect(navigationTarget(TREE, "2222", "callers", 1, path)?.id).toBe("22");
  path = rememberNavigationPath(path, "2222", "22", "callers");
  expect(navigationTarget(TREE, "22", "callers", 1, path)?.id).toBe("2");
  path = rememberNavigationPath(path, "22", "2", "callers");
  expect(path).toEqual(["2", "22", "2222"]);

  expect(navigationTarget(TREE, "2", "callees", 1, path)?.id).toBe("22");
  path = rememberNavigationPath(path, "2", "22", "callees");
  expect(navigationTarget(TREE, "22", "callees", 1, path)?.id).toBe("2222");
});

test("a lateral move resets the trail to the new sibling", () => {
  expect(navigationTarget(TREE, "2", "sibling", -1, ["2", "22", "2222"])?.id).toBe("11");
  const path = ["11"];
  expect(navigationTarget(TREE, "11", "callees", 1, path)?.id).toBe("111");
  const extended = rememberNavigationPath(path, "11", "111", "callees");
  expect(extended).toEqual(["11", "111"]);
  expect(navigationTarget(TREE, "111", "callees", 1, extended)?.id).toBe("1111");
});

test("choosing a new branch replaces the old suffix", () => {
  const path = rememberNavigationPath(["1", "2", "22", "2222"], "2", "11", "callees");
  expect(path).toEqual(["1", "2", "11"]);
  expect(navigationTarget(TREE, "2", "callees", 1, ["1", "2", "11"])?.id).toBe("22");
});

test("switching to a different child replaces the old suffix", () => {
  const BRANCH: GraphViewData = {
    root: "2",
    truncated: false,
    nodes: ["2", "11", "22", "2222"].map((id) => ({
      id,
      label: "Function",
      name: id,
      qualifiedName: id,
    })),
    edges: [
      { id: "2-11", source: "2", target: "11", type: "CALLS" },
      { id: "2-22", source: "2", target: "22", type: "CALLS" },
      { id: "22-2222", source: "22", target: "2222", type: "CALLS" },
    ],
  };
  const path = rememberNavigationPath(["2", "22", "2222"], "2", "11", "callees");
  expect(path).toEqual(["2", "11"]);
  expect(navigationTarget(BRANCH, "2", "callees", 1, path)?.id).toBe("11");
});
