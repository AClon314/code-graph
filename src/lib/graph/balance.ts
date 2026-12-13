/**
 * Call-shape balance, a local review heuristic.
 *
 * A call subtree can be too narrow-but-deep (a long chain of forwarding
 * functions) or too wide-but-shallow (one function repeating a lot of work by
 * calling many siblings). A perfectly balanced b-ary tree is used only as a
 * null model: its height is logarithmic in the number of nodes, while a chain
 * has linear height. The score is a candidate for review, not a quality verdict.
 *
 * The defaults are priors. A future corpus study can calibrate `branching`,
 * `deepWeight` and `flatWeight` from real repositories; keeping them as
 * explicit options makes that feedback loop possible without changing callers.
 */

export type BalanceKind = "balanced" | "deep" | "flat" | "leaf";

export interface CallBalance {
  /** Unique downstream callees, excluding the node itself. */
  reachable: number;
  /** Longest shortest path to a reachable callee, in CALLS edges. */
  callDepth: number;
  /** Minimum height of a balanced b-ary tree with `reachable + 1` nodes. */
  idealDepth: number;
  /** 1 = close to the null model; 0 = a chain or a flat fan-out. */
  balance: number;
  kind: BalanceKind;
}

export interface CallBalanceOptions {
  /** Baseline fan-out of the balanced-tree null model. Defaults to 2. */
  branching?: number;
  /** Penalty multiplier for call trees deeper than the null model. */
  deepWeight?: number;
  /** Penalty multiplier for call trees flatter than the null model. */
  flatWeight?: number;
}

export const DEFAULT_CALL_BALANCE_OPTIONS: Required<CallBalanceOptions> = {
  branching: 2,
  deepWeight: 1,
  flatWeight: 1,
};

/**
 * Height of a balanced b-ary tree holding `nodeCount` nodes.
 *
 * A perfect tree with height h has `(b^(h+1) - 1) / (b - 1)` nodes, so
 * `h = ceil(log_b(1 + n(b - 1))) - 1`. This is 0 for a single node.
 */
export function idealTreeDepth(nodeCount: number, branching = 2): number {
  const n = Math.max(1, Math.floor(nodeCount));
  const b = Number.isFinite(branching) && branching > 1 ? branching : 2;
  return Math.max(0, Math.ceil(Math.log(1 + n * (b - 1)) / Math.log(b)) - 1);
}

/**
 * Compute balance for every node from a CALLS adjacency map.
 *
 * Cycles are folded with a visited set: a reachable node contributes once, and
 * `callDepth` is the shortest path at which it was first seen. The result is
 * deterministic for a given node order and adjacency map.
 */
export function computeCallBalances(
  ids: readonly string[],
  outgoing: ReadonlyMap<string, ReadonlySet<string>>,
  options: CallBalanceOptions = {},
): Map<string, CallBalance> {
  const branching = positiveOption(options.branching, DEFAULT_CALL_BALANCE_OPTIONS.branching);
  const deepWeight = nonNegativeOption(
    options.deepWeight,
    DEFAULT_CALL_BALANCE_OPTIONS.deepWeight,
  );
  const flatWeight = nonNegativeOption(
    options.flatWeight,
    DEFAULT_CALL_BALANCE_OPTIONS.flatWeight,
  );
  const result = new Map<string, CallBalance>();

  for (const id of ids) {
    const seen = new Set<string>([id]);
    let frontier = [id];
    let callDepth = 0;
    while (frontier.length > 0) {
      const next: string[] = [];
      for (const source of frontier) {
        for (const target of outgoing.get(source) ?? []) {
          if (seen.has(target)) continue;
          seen.add(target);
          next.push(target);
        }
      }
      if (next.length === 0) break;
      callDepth += 1;
      frontier = next;
    }

    const reachable = seen.size - 1;
    if (reachable === 0) {
      result.set(id, { reachable: 0, callDepth: 0, idealDepth: 0, balance: 1, kind: "leaf" });
      continue;
    }

    const idealDepth = idealTreeDepth(reachable + 1, branching);
    const signedGap = callDepth - idealDepth;
    const gap = Math.abs(signedGap);
    const denominator = Math.max(callDepth, idealDepth, 1);
    const weight = signedGap > 0 ? deepWeight : signedGap < 0 ? flatWeight : 0;
    const balance = clamp01(1 - (gap / denominator) * weight);
    const kind: BalanceKind = signedGap > 0 ? "deep" : signedGap < 0 ? "flat" : "balanced";
    result.set(id, { reachable, callDepth, idealDepth, balance, kind });
  }

  return result;
}

function positiveOption(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 1 ? value : fallback;
}

function nonNegativeOption(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
