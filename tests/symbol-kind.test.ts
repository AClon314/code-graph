import { expect, test } from "bun:test";

import {
  filterSymbolGraph,
  symbolKindOf,
  symbolKindsIn,
} from "../src/lib/graph/symbol-kind";
import type { GraphViewData } from "../src/lib/graph/types";

const DATA: GraphViewData = {
  root: "",
  truncated: false,
  nodes: [
    { id: "fn", label: "Function", name: "fn", qualifiedName: "p.fn" },
    { id: "cls", label: "Class", name: "Cls", qualifiedName: "p.Cls" },
    { id: "weird", label: "BrandNewThing", name: "weird", qualifiedName: "p.weird" },
  ],
  edges: [
    { id: "a", source: "fn", target: "cls", type: "CALLS" },
    { id: "b", source: "cls", target: "weird", type: "CALLS" },
  ],
};

test("normalizes backend labels and keeps unknown labels as other", () => {
  expect(symbolKindOf("EnumMember")).toBe("enumMember");
  expect(symbolKindOf("type_alias")).toBe("typeAlias");
  expect(symbolKindOf("BrandNewThing")).toBe("other");
  expect(symbolKindsIn(DATA)).toEqual(["class", "function", "other"]);
});

test("filters nodes and edges before projection", () => {
  const filtered = filterSymbolGraph(DATA, new Set(["function"]));
  expect(filtered.nodes.map((node) => node.id)).toEqual(["cls", "weird"]);
  expect(filtered.edges.map((edge) => edge.id)).toEqual(["b"]);
  expect(filterSymbolGraph(DATA, new Set())).toBe(DATA);
});

test("unknown kinds are visible unless explicitly hidden", () => {
  expect(filterSymbolGraph(DATA, new Set(["function"])).nodes).toHaveLength(2);
  expect(filterSymbolGraph(DATA, new Set(["other"])).nodes).toHaveLength(2);
});
