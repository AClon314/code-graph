import { describe, expect, test } from "bun:test";

import { buildAiContext, buildRankingContext } from "../src/lib/ai-context";
import type { GraphViewData, GraphViewNode, SymbolBundle } from "../src/lib/graph/types";

const cwd = "/home/me/gpen-js";

const bundle: SymbolBundle = {
  node: {
    label: "Method",
    name: "myStaticMethod",
    qualifiedName: "demo.src.lib.MyComponent.MyClass.myStaticMethod",
    filePath: "src/lib/MyComponent.svelte",
    startLine: 2,
    startColumn: 30,
  },
  callers: [
    {
      type: "CALLS",
      label: "Function",
      name: "myFunc",
      qualifiedName: "demo.src.main.myFunc",
      filePath: "src/main.ts",
      startLine: 3,
      startColumn: 20,
    },
  ],
  callees: [],
};

describe("MDjson context", () => {
  test("renders Markdown headings, location and compact links", () => {
    const context = buildAiContext(bundle, null, cwd);
    expect(context).not.toBeNull();
    expect(context?.markdown).toContain("# gpen-js/");
    expect(context?.markdown).toContain("## src/lib/MyComponent.svelte");
    expect(context?.markdown).toContain("### \\#MyClass.myStaticMethod");
    expect(context?.markdown).toContain("src/lib/MyComponent.svelte#L2C30");
    expect(context?.markdown).toContain("1. [src/main.ts#myFunc](src/main.ts#L3C20)");
    expect(context?.markdown).toContain("#### Callees");
    expect(context?.markdown).toContain("none");
    expect(context?.markdown).not.toContain("- none");
  });

  test("renders JSON keyed by compact global paths", () => {
    const context = buildAiContext(bundle, null, cwd);
    const json = context?.json;
    expect(json?.self).toBe("gpen-js//src/lib/MyComponent.svelte#MyClass.myStaticMethod");
    expect(json?.location).toBe("src/lib/MyComponent.svelte#L2C30");
    expect(json?.callers["gpen-js//src/main.ts#myFunc"]).toEqual({
      label: "myFunc",
      file: "src/main.ts",
      line: 3,
      column: 20,
      symbolPath: "gpen-js//src/main.ts#myFunc",
      location: "src/main.ts#L3C20",
    });
  });

  test("includes the project field in path identity", () => {
    const context = buildAiContext(bundle, null, cwd, "demo");
    expect(context?.path.project).toBe("demo");
    expect(context?.json.self).toBe("demo//src/lib/MyComponent.svelte#MyClass.myStaticMethod");
    expect(context?.markdown).toContain("# demo/");
  });

  test("uses the selected graph node when no bundle is loaded", () => {
    const node: GraphViewNode = {
      id: "demo.src.main.main",
      label: "Function",
      name: "main",
      qualifiedName: "demo.src.main.main",
      filePath: "src/main.ts",
      startLine: 3,
    };
    const context = buildAiContext(null, node, cwd);
    expect(context?.path.toDisplay()).toBe("gpen-js//src/main.ts#main");
    expect(context?.markdown).toContain("## src/main.ts");
    expect(context?.json.callers).toEqual({});
  });
});

describe("MDjson ranking context", () => {
  const graph = {
    root: "pkg.a",
    truncated: false,
    nodes: [
      { id: "pkg.a", label: "Function", name: "a", qualifiedName: "pkg.a" },
      { id: "pkg.b", label: "Function", name: "b", qualifiedName: "pkg.b" },
      { id: "pkg.c", label: "Function", name: "c", qualifiedName: "pkg.c" },
    ],
    edges: [
      { id: "e1", source: "pkg.a", target: "pkg.b", type: "CALLS" },
      { id: "e2", source: "pkg.c", target: "pkg.b", type: "CALLS" },
    ],
  };

  test("sorts by the selected overlay and paginates without a backend", () => {
    const context = buildRankingContext(graph, "/workspace", "pkg", {
      overlay: "traffic",
      page: 1,
      pageSize: 2,
    });
    expect(context?.kind).toBe("ranking");
    expect(context?.total).toBe(3);
    expect(context?.json.nodes.map((row) => row.label)).toEqual(["b", "a"]);
    expect(context?.markdown).toContain("1. [b](pkg) — traffic 2");
    expect(context?.json.page).toBe(1);

    const second = buildRankingContext(graph, "/workspace", "pkg", {
      overlay: "traffic",
      page: 2,
      pageSize: 2,
    });
    expect(second?.json.nodes.map((row) => row.label)).toEqual(["c"]);
  });

  test("a null page size includes every ranked node", () => {
    const context = buildRankingContext(graph, "/workspace", "pkg", {
      overlay: "none",
      page: 4,
      pageSize: null,
    });
    expect(context?.json.pageSize).toBeNull();
    expect(context?.json.nodes).toHaveLength(3);
    expect(context?.markdown).toContain("all rows");
  });
});

test("balance ranking reports the call shape without a backend", () => {
  const chain: GraphViewData = {
    root: "pkg.a",
    truncated: false,
    nodes: ["a", "b", "c", "d", "e"].map((id) => ({
      id,
      label: "Function",
      name: id,
      qualifiedName: `pkg.${id}`,
      filePath: `src/${id}.ts`,
      startLine: 1,
    })),
    edges: [
      { id: "1", source: "a", target: "b", type: "CALLS" },
      { id: "2", source: "b", target: "c", type: "CALLS" },
      { id: "3", source: "c", target: "d", type: "CALLS" },
      { id: "4", source: "d", target: "e", type: "CALLS" },
    ],
  };
  const context = buildRankingContext(chain, "/workspace", "pkg", {
    overlay: "balance",
    pageSize: 2,
  });
  expect(context?.json.nodes[0]).toMatchObject({
    label: "a",
    balance: 0.5,
    balanceKind: "deep",
    callDepth: 4,
    idealDepth: 2,
  });
  expect(context?.markdown).toContain("balance 0.50 (deep");
});
