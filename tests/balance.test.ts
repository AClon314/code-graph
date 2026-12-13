import { expect, test } from "bun:test";

import {
  computeCallBalances,
  idealTreeDepth,
  type BalanceKind,
  type CallBalance,
} from "../src/lib/graph/balance";

function outgoing(edges: readonly (readonly [string, string])[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const [source, target] of edges) {
    const targets = map.get(source) ?? new Set<string>();
    targets.add(target);
    map.set(source, targets);
  }
  return map;
}

function balanceOf(
  balances: Map<string, CallBalance>,
  id: string,
): Pick<CallBalance, "reachable" | "callDepth" | "idealDepth" | "balance" | "kind"> {
  const value = balances.get(id);
  if (!value) throw new Error(`missing balance for ${id}`);
  return value;
}

test("uses the balanced b-ary tree height as the null model", () => {
  expect(idealTreeDepth(1)).toBe(0);
  expect(idealTreeDepth(3)).toBe(1);
  expect(idealTreeDepth(4)).toBe(2);
  expect(idealTreeDepth(7)).toBe(2);
  expect(idealTreeDepth(8)).toBe(3);
  expect(idealTreeDepth(4, 3)).toBe(1);
  expect(idealTreeDepth(7, 3)).toBe(2);
  expect(idealTreeDepth(13, 3)).toBe(2);
});

test("flags a linear call chain as deep and a wide fan-out as flat", () => {
  const chain = computeCallBalances(
    ["a", "b", "c", "d", "e"],
    outgoing([
      ["a", "b"],
      ["b", "c"],
      ["c", "d"],
      ["d", "e"],
    ]),
  );
  expect(balanceOf(chain, "a")).toMatchObject({
    reachable: 4,
    callDepth: 4,
    idealDepth: 2,
    balance: 0.5,
    kind: "deep" satisfies BalanceKind,
  });
  expect(balanceOf(chain, "e")).toMatchObject({ reachable: 0, kind: "leaf", balance: 1 });

  const star = computeCallBalances(
    ["root", "a", "b", "c"],
    outgoing([
      ["root", "a"],
      ["root", "b"],
      ["root", "c"],
    ]),
  );
  expect(balanceOf(star, "root")).toMatchObject({
    reachable: 3,
    callDepth: 1,
    idealDepth: 2,
    balance: 0.5,
    kind: "flat" satisfies BalanceKind,
  });
});

test("scores a perfectly balanced call tree at one", () => {
  const tree = computeCallBalances(
    ["a", "b", "c", "d", "e", "f", "g"],
    outgoing([
      ["a", "b"],
      ["a", "c"],
      ["b", "d"],
      ["b", "e"],
      ["c", "f"],
      ["c", "g"],
    ]),
  );
  expect(balanceOf(tree, "a")).toMatchObject({
    reachable: 6,
    callDepth: 2,
    idealDepth: 2,
    balance: 1,
    kind: "balanced",
  });
  expect(balanceOf(tree, "b")).toMatchObject({ reachable: 2, balance: 1, kind: "balanced" });
});

test("folds cycles without counting a node twice", () => {
  const balances = computeCallBalances(
    ["a", "b", "c"],
    outgoing([
      ["a", "b"],
      ["b", "a"],
      ["b", "c"],
    ]),
  );
  expect(balanceOf(balances, "a")).toMatchObject({
    reachable: 2,
    callDepth: 2,
    idealDepth: 1,
    kind: "deep",
  });
  expect(balanceOf(balances, "b")).toMatchObject({
    reachable: 2,
    callDepth: 1,
    idealDepth: 1,
    kind: "balanced",
  });
});

test("deep and flat weights are explicit calibration knobs", () => {
  const chain = computeCallBalances(
    ["a", "b", "c", "d", "e"],
    outgoing([
      ["a", "b"],
      ["b", "c"],
      ["c", "d"],
      ["d", "e"],
    ]),
    { deepWeight: 2 },
  );
  expect(balanceOf(chain, "a").balance).toBe(0);

  const star = computeCallBalances(
    ["root", "a", "b", "c"],
    outgoing([
      ["root", "a"],
      ["root", "b"],
      ["root", "c"],
    ]),
    { flatWeight: 2 },
  );
  expect(balanceOf(star, "root").balance).toBe(0);
});
