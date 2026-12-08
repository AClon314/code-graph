import { describe, expect, test } from "bun:test";

import type { GraphLayout } from "../src/lib/graph/layout";
import { selectionRelation } from "../src/lib/graph/selection";
import { renderGraphLayoutSvg } from "../src/lib/graph/svg";
import type { GraphViewData } from "../src/lib/graph/types";

const data: GraphViewData = {
  root: "repo",
  repository: true,
  compound: true,
  fileLevel: true,
  truncated: false,
  nodes: [
    {
      id: "folder:src",
      kind: "folder",
      label: "Folder",
      name: "src",
      qualifiedName: "folder:src",
    },
    {
      id: "file:a",
      kind: "file",
      label: "File",
      name: "a.ts",
      qualifiedName: "repo.src.a",
      parentFolder: "folder:src",
    },
    {
      id: "file:b",
      kind: "file",
      label: "File",
      name: "b.ts",
      qualifiedName: "repo.src.b",
      parentFolder: "folder:src",
    },
  ],
  edges: [{ id: "a-b", source: "file:a", target: "file:b", type: "IMPORTS" }],
};

const layout: GraphLayout = {
  width: 640,
  height: 380,
  nodes: [
    { id: "file:a", x: 80, y: 100, width: 180, height: 64 },
    { id: "file:b", x: 360, y: 100, width: 180, height: 64 },
  ],
  edges: [
    {
      id: "a-b",
      source: "file:a",
      target: "file:b",
      points: [{ x: 260, y: 132 }, { x: 360, y: 132 }],
    },
  ],
  folders: [{ id: "folder:src", x: 40, y: 40, width: 560, height: 260, depth: 1 }],
};

describe("SVG snapshot renderer", () => {
  test("renders folders, custom node HTML and no live styles", () => {
    const svg = renderGraphLayoutSvg(data, layout, {
      project: "repo",
      nodeHtml: (node) => `<span class="custom">${node.name}</span>`,
      includeStyle: false,
    });
    expect(svg).toContain('class="code-graph-folder"');
    expect(svg).toContain("custom");
    expect(svg).toContain("foreignObject");
    expect(svg).not.toContain("<style>");
  });

  test("serializes direct selection classes and markers", () => {
    const selection = selectionRelation(data, "file:a");
    const svg = renderGraphLayoutSvg(data, layout, {
      project: "repo",
      selection,
      selectedId: "file:a",
    });
    expect(svg).toContain("is-selected is-active is-related");
    expect(svg).toContain('data-relation="direct"');
    expect(svg).toContain('marker-start="url(#code-graph-arrow-dot)"');
    expect(svg).toContain('stroke-width');
  });
});
