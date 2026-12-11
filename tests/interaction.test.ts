import { expect, test } from "bun:test";

import { clickEdge, revealedEndpoint } from "../src/lib/graph/interaction";

test("edge clicks activate first and reveal on the second click", () => {
  expect(clickEdge("", "a->b")).toEqual({ selectedEdgeId: "a->b", reveal: false });
  expect(clickEdge("a->b", "a->b")).toEqual({ selectedEdgeId: "a->b", reveal: true });
  expect(clickEdge("a->b", "b->c")).toEqual({ selectedEdgeId: "b->c", reveal: false });
});

test("revealedEndpoint maps to the edge endpoint id", () => {
  const edge = { source: "a", target: "b" };
  expect(revealedEndpoint(edge, "source")).toBe("a");
  expect(revealedEndpoint(edge, "target")).toBe("b");
});
