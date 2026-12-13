import { expect, test } from "bun:test";

import {
  computeGraphMetrics,
  metricFor,
  metricLevel,
  rankNodesForOverlay,
} from "../src/lib/graph/metrics";
import type { GraphViewData } from "../src/lib/graph/types";

const data: GraphViewData = {
  root: "a",
  truncated: false,
  nodes: [
    { id: "a", label: "Function", name: "a", qualifiedName: "p.a" },
    { id: "b", label: "Method", name: "b", qualifiedName: "p.b", isEntry: true },
    { id: "c", label: "Function", name: "c", qualifiedName: "p.c" },
    { id: "d", label: "Function", name: "d", qualifiedName: "p.d" },
  ],
  edges: [
    { id: "e1", source: "a", target: "b", type: "CALLS" },
    { id: "e2", source: "c", target: "b", type: "CALLS" },
    { id: "e3", source: "b", target: "b", type: "CALLS" },
    { id: "e4", source: "a", target: "d", type: "IMPORTS" },
  ],
};

test("computes caller/callee counts, instability and dead candidates", () => {
  const metrics = computeGraphMetrics(data);
  expect(metricFor(metrics, "b")).toMatchObject({
    fanIn: 2,
    fanOut: 0,
    traffic: 2,
    instability: 0,
    cycle: true,
  });
  expect(metricFor(metrics, "a")).toMatchObject({
    fanIn: 0,
    fanOut: 1,
    instability: 1,
    dead: true,
  });
  expect(metricFor(metrics, "c").dead).toBe(true);
  expect(metricFor(metrics, "d").dead).toBe(true);
  expect(metricFor(metrics, "d").traffic).toBe(0);
  expect(metrics.maxTraffic).toBe(2);
  expect(metrics.maxPageRank).toBeGreaterThan(0);
});

test("quantizes metric values into five bounded levels", () => {
  expect(metricLevel(0, 10)).toBe(0);
  expect(metricLevel(1, 10)).toBe(0);
  expect(metricLevel(5, 10)).toBe(2);
  expect(metricLevel(10, 10)).toBe(4);
  expect(metricLevel(20, 10)).toBe(4);
  expect(metricLevel(1, 0)).toBe(0);
});

test("ranks nodes by the active overlay with deterministic ties", () => {
  const metrics = computeGraphMetrics(data);
  expect(rankNodesForOverlay(data, "traffic", metrics).map((row) => row.node.id)).toEqual([
    "b",
    "a",
    "c",
    "d",
  ]);
  expect(rankNodesForOverlay(data, "fragility", metrics)[0]?.node.id).toBe("a");
  expect(rankNodesForOverlay(data, "risk", metrics)[0]?.node.id).toBe("b");
  expect(rankNodesForOverlay(data, "none", metrics)[0]?.node.id).toBe("b");
});

test("balance overlay exposes deep and flat call shapes", () => {
  const shape: GraphViewData = {
    root: "chain0",
    truncated: false,
    nodes: ["chain0", "chain1", "chain2", "chain3", "chain4", "star", "x", "y", "z"].map(
      (id) => ({ id, label: "Function", name: id, qualifiedName: `p.${id}` }),
    ),
    edges: [
      { id: "c1", source: "chain0", target: "chain1", type: "CALLS" },
      { id: "c2", source: "chain1", target: "chain2", type: "CALLS" },
      { id: "c3", source: "chain2", target: "chain3", type: "CALLS" },
      { id: "c4", source: "chain3", target: "chain4", type: "CALLS" },
      { id: "s1", source: "star", target: "x", type: "CALLS" },
      { id: "s2", source: "star", target: "y", type: "CALLS" },
      { id: "s3", source: "star", target: "z", type: "CALLS" },
    ],
  };
  const metrics = computeGraphMetrics(shape);
  expect(metricFor(metrics, "chain0")).toMatchObject({
    balanceKind: "deep",
    reachable: 4,
    callDepth: 4,
    idealDepth: 2,
    balance: 0.5,
  });
  expect(metricFor(metrics, "star")).toMatchObject({
    balanceKind: "flat",
    reachable: 3,
    callDepth: 1,
    idealDepth: 2,
    balance: 0.5,
  });
  expect(rankNodesForOverlay(shape, "balance", metrics)[0]?.node.id).toBe("chain0");
  expect(metricFor(computeGraphMetrics(shape, { deepWeight: 2 }), "chain0").balance).toBe(0);
});
