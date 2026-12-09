import { expect, test } from "bun:test";

import {
  layoutGraphView,
  NODE_HEIGHT,
  NODE_WIDTH,
  type LayoutAlgorithm,
} from "../src/lib/graph/layout";
import type { GraphViewData } from "../src/lib/graph/types";

const DATA: GraphViewData = {
  root: "a",
  truncated: false,
  nodes: [
    { id: "a", label: "Function", name: "a", qualifiedName: "a" },
    { id: "b", label: "Method", name: "b", qualifiedName: "b" },
  ],
  edges: [
    { id: "call", source: "a", target: "b", type: "CALLS" },
    { id: "self", source: "a", target: "a", type: "CALLS" },
    { id: "missing", source: "a", target: "gone", type: "CALLS" },
  ],
};

test("layoutGraphView produces ELK geometry with a visible self loop", async () => {
  const layout = await layoutGraphView(DATA);

  expect(layout.nodes).toHaveLength(2);
  expect(layout.nodes.every((node) => node.width === NODE_WIDTH && node.height === NODE_HEIGHT)).toBe(
    true,
  );
  expect(layout.edges).toHaveLength(2);

  const call = layout.edges.find((edge) => edge.id === "call");
  expect(call?.points.length).toBeGreaterThanOrEqual(2);

  const loop = layout.edges.find((edge) => edge.id === "self");
  expect(loop?.points.length).toBeGreaterThanOrEqual(3);
  const node = layout.nodes.find((candidate) => candidate.id === "a")!;
  expect(Math.max(...loop!.points.map((point) => point.x))).toBeGreaterThan(node.x + node.width);

  expect(layout.width).toBeGreaterThan(0);
  expect(layout.height).toBeGreaterThan(0);
  for (const point of layout.edges.flatMap((edge) => edge.points)) {
    expect(Number.isFinite(point.x)).toBe(true);
    expect(Number.isFinite(point.y)).toBe(true);
    expect(point.x).toBeGreaterThanOrEqual(0);
    expect(point.y).toBeGreaterThanOrEqual(0);
  }
});

test("layoutGraphView is deterministic and supports RIGHT", async () => {
  const first = await layoutGraphView(DATA, "DOWN");
  const second = await layoutGraphView(DATA, "DOWN");
  expect(second).toEqual(first);

  const right = await layoutGraphView(DATA, "RIGHT");
  const a = right.nodes.find((node) => node.id === "a")!;
  const b = right.nodes.find((node) => node.id === "b")!;
  expect(a.x).not.toBe(b.x);
});

test("layoutGraphView handles empty and disconnected graphs", async () => {
  const empty = await layoutGraphView({
    root: "empty",
    truncated: false,
    nodes: [],
    edges: [],
  });
  expect(empty.nodes).toEqual([]);
  expect(empty.width).toBeGreaterThan(0);

  const disconnected = await layoutGraphView({
    root: "a",
    truncated: false,
    nodes: [
      { id: "a", label: "Function", name: "a", qualifiedName: "a" },
      { id: "b", label: "Function", name: "b", qualifiedName: "b" },
    ],
    edges: [],
  });
  expect(disconnected.nodes).toHaveLength(2);
  expect(disconnected.edges).toEqual([]);
});

test("all supported layout algorithms produce finite geometry", async () => {
  for (const algorithm of ["layered", "force", "grid"] as LayoutAlgorithm[]) {
    const layout = await layoutGraphView(DATA, "DOWN", algorithm);
    expect(layout.nodes).toHaveLength(2);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
    expect(layout.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(
      true,
    );
  }
});

test("aborting a layout request rejects without applying a fallback", async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(
    layoutGraphView(DATA, "DOWN", "layered", { signal: controller.signal }),
  ).rejects.toMatchObject({ name: "AbortError" });
});

test("root overview uses a compact deterministic grid", async () => {
  const roots = Array.from({ length: 9 }, (_, index) => ({
    id: `root.${index}`,
    label: "Function",
    name: `root${index}`,
    qualifiedName: `root.${index}`,
  }));
  const layout = await layoutGraphView(
    {
      root: "",
      nodes: roots,
      edges: [],
      truncated: false,
    },
    "DOWN",
    "grid",
  );
  expect(layout.nodes).toHaveLength(9);
  expect(new Set(layout.nodes.map((node) => node.x)).size).toBe(3);
  expect(new Set(layout.nodes.map((node) => node.y)).size).toBe(3);
  expect(layout.edges).toEqual([]);
});

test("repository map uses the grid layout with edges", async () => {
  const layout = await layoutGraphView(
    {
      root: "",
      repository: true,
      truncated: false,
      nodes: [
        { id: "10", label: "Function", name: "a", qualifiedName: "p.a" },
        { id: "11", label: "Class", name: "B", qualifiedName: "p.B" },
      ],
      edges: [{ id: "20", source: "10", target: "11", type: "USAGE" }],
    },
    "DOWN",
    "grid",
  );
  expect(layout.nodes).toHaveLength(2);
  expect(layout.edges).toHaveLength(1);
  expect(layout.edges[0]?.points).toHaveLength(2);
  expect(layout.edges[0]?.points[0]?.x).toBeLessThan(layout.edges[0]!.points[1]!.x);
});

test("file-level graphs use compound folder containers", async () => {
  const fileData: GraphViewData = {
    root: "",
    repository: true,
    fileLevel: true,
    truncated: false,
    nodes: [
      { id: "folder:", kind: "folder", label: "Folder", name: "repo", qualifiedName: "" },
      { id: "folder:src", kind: "folder", label: "Folder", name: "src", qualifiedName: "src", parentFolder: "folder:" },
      { id: "file:src/a.ts", kind: "file", label: "File", name: "a.ts", qualifiedName: "src/a.ts", parentFolder: "folder:src" },
      { id: "file:src/b.ts", kind: "file", label: "File", name: "b.ts", qualifiedName: "src/b.ts", parentFolder: "folder:src" },
      { id: "file:root.ts", kind: "file", label: "File", name: "root.ts", qualifiedName: "root.ts", parentFolder: "folder:" },
    ],
    edges: [{ id: "dep", source: "file:src/a.ts", target: "file:src/b.ts", type: "IMPORTS" }],
  };

  const layout = await layoutGraphView(fileData, "RIGHT", "layered");
  expect(layout.nodes).toHaveLength(3);
  expect(layout.folders).toHaveLength(2);
  expect(layout.edges).toHaveLength(1);

  const root = layout.folders!.find((folder) => folder.id === "folder:")!;
  const src = layout.folders!.find((folder) => folder.id === "folder:src")!;
  const a = layout.nodes.find((node) => node.id === "file:src/a.ts")!;
  const b = layout.nodes.find((node) => node.id === "file:src/b.ts")!;
  expect(src.x).toBeGreaterThanOrEqual(root.x);
  expect(src.y).toBeGreaterThanOrEqual(root.y);
  expect(a.x).toBeGreaterThanOrEqual(src.x);
  expect(b.y).toBeGreaterThanOrEqual(src.y);
  expect(src.x + src.width).toBeLessThanOrEqual(root.x + root.width + 1);
  expect(a.x + a.width).toBeLessThanOrEqual(src.x + src.width + 1);
  expect(layout.edges[0]!.points.length).toBeGreaterThanOrEqual(2);
});
