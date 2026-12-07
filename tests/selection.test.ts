import { describe, expect, test } from "bun:test";

import {
  edgeDirection,
  edgeRelation,
  edgeRelationshipClass,
  focusSubgraph,
  nodeRelation,
  nodeRelationshipClass,
  relatedSelection,
  selectionRelation,
} from "../src/lib/graph/selection";
import type { GraphViewData } from "../src/lib/graph/types";

const data: GraphViewData = {
  root: "a",
  nodes: ["a", "b", "c", "d", "e"].map((id) => ({
    id,
    label: "Function",
    name: id,
    qualifiedName: id,
  })),
  edges: [
    { id: "a->b", source: "a", target: "b", type: "CALLS" },
    { id: "b->c", source: "b", target: "c", type: "CALLS" },
    { id: "d->e", source: "d", target: "e", type: "CALLS" },
  ],
  truncated: false,
};

describe("selection neighbourhood", () => {
  test("follows call paths in both directions", () => {
    const related = relatedSelection(data, "b");
    expect([...related.nodes].sort()).toEqual(["a", "b", "c"]);
    expect([...related.edges].sort()).toEqual(["a->b", "b->c"]);
  });

  test("does not pull in a sibling branch through a shared caller", () => {
    const branch: GraphViewData = {
      ...data,
      nodes: ["a", "b", "c", "d"].map((id) => ({
        id,
        label: "Function",
        name: id,
        qualifiedName: id,
      })),
      edges: [
        { id: "a->b", source: "a", target: "b", type: "CALLS" },
        { id: "a->c", source: "a", target: "c", type: "CALLS" },
        { id: "b->d", source: "b", target: "d", type: "CALLS" },
      ],
    };
    const related = relatedSelection(branch, "b");
    expect([...related.nodes].sort()).toEqual(["a", "b", "d"]);
    expect(related.nodes.has("c")).toBe(false);
    expect(focusSubgraph(branch, "b").nodes.map((node) => node.id)).toEqual(["a", "b", "d"]);
  });

  test("does not include disconnected components", () => {
    const related = relatedSelection(data, "a");
    expect(related.nodes.has("d")).toBe(false);
    expect(focusSubgraph(data, "a").nodes.map((node) => node.id)).toEqual(["a", "b", "c"]);
  });

  test("an empty or stale selection leaves the full graph alone", () => {
    expect(focusSubgraph(data, "")).toBe(data);
    expect(focusSubgraph(data, "missing")).toBe(data);
  });
});

describe("selection layers", () => {
  const chain: GraphViewData = {
    root: "a",
    nodes: ["a", "b", "c", "d"].map((id) => ({
      id,
      label: "Function",
      name: id,
      qualifiedName: id,
    })),
    edges: [
      { id: "a->b", source: "a", target: "b", type: "CALLS" },
      { id: "b->c", source: "b", target: "c", type: "CALLS" },
      { id: "c->d", source: "c", target: "d", type: "CALLS" },
    ],
    truncated: false,
  };

  test("separates 1-hop edges from transitive path edges", () => {
    const selection = selectionRelation(chain, "b");
    expect([...selection.directNodes].sort()).toEqual(["a", "c"]);
    expect([...selection.directEdges].sort()).toEqual(["a->b", "b->c"]);
    expect([...selection.pathNodes]).toEqual(["d"]);
    expect([...selection.pathEdges]).toEqual(["c->d"]);
    expect([...selection.nodes].sort()).toEqual(["a", "b", "c", "d"]);
  });

  test("direct roles distinguish callers and callees", () => {
    const selection = selectionRelation(chain, "b");
    expect(selection.directRoles.get("a")).toBe("caller");
    expect(selection.directRoles.get("c")).toBe("callee");
  });

  test("keeps stable direct/path class tokens for themes", () => {
    const selection = selectionRelation(chain, "b");
    expect(nodeRelationshipClass({ id: "b" }, selection)).toBe("is-active is-related");
    expect(nodeRelationshipClass({ id: "a" }, selection)).toBe("is-direct is-related");
    expect(nodeRelationshipClass({ id: "d" }, selection)).toBe("is-path is-related");
    expect(nodeRelationshipClass({ id: "missing" }, selection)).toBe("is-unrelated");
    expect(edgeRelationshipClass({ id: "b->c" }, selection)).toBe("is-direct is-related");
    expect(edgeRelationshipClass({ id: "c->d" }, selection)).toBe("is-path is-related");
    expect(edgeRelationshipClass({ id: "missing" }, selection)).toBe("is-unrelated");
  });

  test("edge direction is relative to the active node", () => {
    expect(edgeDirection({ source: "a", target: "b" }, "b")).toBe("in");
    expect(edgeDirection({ source: "b", target: "c" }, "b")).toBe("out");
    expect(edgeDirection({ source: "b", target: "b" }, "b")).toBe("both");
    expect(edgeDirection({ source: "a", target: "b" }, "c")).toBe("none");
  });

  test("returns empty layers for a stale selection", () => {
    const selection = selectionRelation(chain, "missing");
    expect(selection.activeId).toBe("");
    expect(selection.nodes.size).toBe(0);
    expect(selection.directEdges.size).toBe(0);
    expect(nodeRelation("a", selection)).toBe("unrelated");
    expect(edgeRelation("a->b", selection)).toBe("unrelated");
  });

  test("a self-loop is direct without becoming the active node's neighbour", () => {
    const self: GraphViewData = {
      root: "a",
      nodes: [{ id: "a", label: "Function", name: "a", qualifiedName: "a" }],
      edges: [{ id: "a->a", source: "a", target: "a", type: "CALLS" }],
      truncated: false,
    };
    const selection = selectionRelation(self, "a");
    expect([...selection.directEdges]).toEqual(["a->a"]);
    expect(selection.directNodes.size).toBe(0);
    expect(nodeRelation("a", selection)).toBe("active");
  });
});
