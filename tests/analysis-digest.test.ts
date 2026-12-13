import { describe, expect, test } from "bun:test";

import {
  DIGEST_SCHEMA_VERSION,
  buildDigest,
  renderDigestJson,
  renderDigestMarkdown,
} from "../src/lib/analysis/digest.ts";
import type { GraphViewData } from "../src/lib/graph/types.ts";

const graph: GraphViewData = {
  root: "pkg.a",
  truncated: false,
  nodes: [
    {
      id: "1",
      label: "Function",
      name: "a",
      qualifiedName: "pkg.a",
      filePath: "src/a.ts",
      startLine: 2,
      startColumn: 3,
    },
    {
      id: "2",
      label: "Function",
      name: "b",
      qualifiedName: "pkg.b",
      filePath: "src/b.ts",
      startLine: 4,
    },
    {
      id: "3",
      label: "Function",
      name: "lonely",
      qualifiedName: "pkg.lonely",
      filePath: "src/lonely.ts",
      startLine: 6,
    },
  ],
  edges: [
    { id: "ab", source: "1", target: "2", type: "CALLS" },
    { id: "ba", source: "2", target: "1", type: "CALLS" },
  ],
};

const options = {
  project: "pkg",
  workspace: "/repo",
  scopeKind: "repository" as const,
  scopePath: "pkg//",
  commit: "abc123",
  dirty: false,
  indexedAt: "2026-12-13T00:00:00.000Z",
  pageSize: 2,
};

describe("agent digest", () => {
  test("builds a stable paginated document with metrics and reasons", () => {
    const digest = buildDigest(graph, options);
    expect(digest.schemaVersion).toBe(DIGEST_SCHEMA_VERSION);
    expect(digest.scope).toEqual({
      kind: "repository",
      path: "pkg//",
      overlay: "none",
      page: 1,
      pageSize: 2,
    });
    expect(digest.coverage).toMatchObject({
      truncated: true,
      nodes: { total: 3, returned: 2 },
      edges: { total: 2, returned: 2 },
      bfsTruncated: false,
      pageTruncated: true,
      unresolvedEdges: null,
      missingResolvers: null,
    });
    expect(digest.truncatedReason).toBe("page");
    expect(digest.nodes.map((node) => node.id)).toEqual(["pkg.a", "pkg.b"]);
    expect(digest.nodes.every((node) => node.kind === "function")).toBe(true);
    expect(digest.nodes[0]?.metrics.cycle).toBe(true);
    expect(digest.nodes[0]?.reasons).toContain("cycle: non-trivial SCC or self-call");
    expect(digest.edges).toEqual([
      { source: "pkg.a", target: "pkg.b", type: "CALLS", count: 1 },
      { source: "pkg.b", target: "pkg.a", type: "CALLS", count: 1 },
    ]);
  });

  test("pageSize null returns the whole scope and no page truncation", () => {
    const digest = buildDigest(graph, { ...options, pageSize: null });
    expect(digest.scope.pageSize).toBeNull();
    expect(digest.coverage.nodes).toEqual({ total: 3, returned: 3 });
    expect(digest.coverage.pageTruncated).toBe(false);
    expect(digest.truncatedReason).toBeNull();
    expect(digest.nodes.some((node) => node.metrics.dead)).toBe(true);
  });

  test("renderers keep ordered nodes and the none edge convention", () => {
    const markdown = renderDigestMarkdown(buildDigest(graph, options));
    expect(markdown).toContain("# pkg/");
    expect(markdown).toContain("## Scope");
    expect(markdown).toContain("1. [src/a.ts#a]");
    expect(markdown).toContain("2. [src/b.ts#b]");
    expect(markdown).toContain("- pkg.a → pkg.b (CALLS)");
    expect(markdown).toContain("Page 1; use --page");

    const empty = buildDigest({ ...graph, nodes: [], edges: [] }, options);
    expect(renderDigestMarkdown(empty)).toContain("No nodes in this scope.");
    expect(renderDigestMarkdown(empty)).toContain("## Edges\n\nnone");
    const json = JSON.parse(renderDigestJson(empty)) as Record<string, unknown>;
    expect(json.schemaVersion).toBe(DIGEST_SCHEMA_VERSION);
    expect(json.nodes).toEqual([]);
  });

  test("aggregates duplicate relations without changing their page membership", () => {
    const duplicate: GraphViewData = {
      ...graph,
      edges: [
        ...graph.edges,
        { id: "ab2", source: "1", target: "2", type: "CALLS", count: 2 },
      ],
    };
    const digest = buildDigest(duplicate, { ...options, pageSize: null });
    const relation = digest.edges.find(
      (edge) => edge.source === "pkg.a" && edge.target === "pkg.b",
    );
    expect(relation?.count).toBe(3);
    expect(digest.coverage.edges.total).toBe(2);
  });
});

test("balance overlay carries the shape and a review reason", () => {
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
  const digest = buildDigest(chain, {
    ...options,
    scopePath: "pkg//",
    overlay: "balance",
    pageSize: null,
  });
  expect(digest.nodes[0]?.metrics).toMatchObject({
    balance: 0.5,
    balanceKind: "deep",
    reachable: 4,
    callDepth: 4,
    idealDepth: 2,
  });
  expect(digest.nodes[0]?.reasons).toContain(
    "balance candidate: call depth 4 exceeds ideal 2",
  );
  expect(renderDigestMarkdown(digest)).toContain("balance 0.50 (deep");
});
