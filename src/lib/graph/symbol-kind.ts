/**
 * Canonical symbol kinds. The backend's `label` is an open string set, so this
 * is a display/filter vocabulary rather than a closed validation schema:
 * unknown labels fall into `other` and stay visible by default.
 */
import type { GraphViewData } from "./types";

export const SYMBOL_KINDS = [
  "function",
  "method",
  "constructor",
  "class",
  "interface",
  "struct",
  "enum",
  "enumMember",
  "field",
  "property",
  "variable",
  "constant",
  "type",
  "typeAlias",
  "trait",
  "union",
  "protocol",
  "mixin",
  "impl",
  "annotation",
  "object",
  "module",
  "namespace",
  "package",
  "route",
  "section",
  "macro",
  "resource",
  "other",
] as const;

export type SymbolKind = (typeof SYMBOL_KINDS)[number];

const ALIASES = {
  function: "function",
  method: "method",
  constructor: "constructor",
  class: "class",
  interface: "interface",
  struct: "struct",
  enum: "enum",
  enummember: "enumMember",
  field: "field",
  property: "property",
  variable: "variable",
  constant: "constant",
  type: "type",
  typealias: "typeAlias",
  trait: "trait",
  union: "union",
  protocol: "protocol",
  mixin: "mixin",
  impl: "impl",
  annotation: "annotation",
  object: "object",
  module: "module",
  namespace: "namespace",
  package: "package",
  route: "route",
  section: "section",
  macro: "macro",
  resource: "resource",
} as const satisfies Record<string, SymbolKind>;

export function symbolKindOf(label: string | undefined): SymbolKind {
  const key = (label ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  return (ALIASES as Record<string, SymbolKind>)[key] ?? "other";
}

function isStructural(node: GraphViewData["nodes"][number]): boolean {
  return node.kind === "file" || node.kind === "folder";
}

/** Kinds present in this graph, excluding structural file/folder nodes. */
export function symbolKindsIn(data: GraphViewData | null | undefined): string[] {
  if (!data) return [];
  const kinds = new Set<string>();
  for (const node of data.nodes) {
    if (!isStructural(node)) kinds.add(symbolKindOf(node.label));
  }
  return [...kinds].sort();
}

/** Remove hidden symbol kinds before projection/layout/search. */
export function filterSymbolGraph(
  data: GraphViewData,
  hidden: ReadonlySet<string>,
): GraphViewData {
  if (hidden.size === 0) return data;
  const nodes = data.nodes.filter(
    (node) => isStructural(node) || !hidden.has(symbolKindOf(node.label)),
  );
  if (nodes.length === data.nodes.length) return data;
  const ids = new Set(nodes.map((node) => node.id));
  return {
    ...data,
    nodes,
    edges: data.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
  };
}
