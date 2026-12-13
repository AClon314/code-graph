<script lang="ts">
  import type { LaidOutNode } from "../graph/layout";
  import {
    metricFor,
    metricLevel,
    type GraphMetrics,
    type MetricOverlay,
  } from "../graph/metrics";

  interface Props {
    nodes: LaidOutNode[];
    metrics: GraphMetrics;
    metric: MetricOverlay;
  }

  let { nodes, metrics, metric }: Props = $props();
</script>

{#if metric !== "none"}
  <g class={`code-graph-metric-layer metric-${metric}`} aria-hidden="true">
    {#each nodes as node (node.id)}
      {@const value = metricFor(metrics, node.id)}
      {@const level = metric === "traffic"
        ? metricLevel(value.traffic, metrics.maxTraffic)
        : metric === "fragility"
          ? Math.min(4, Math.floor(value.instability * 5))
          : metric === "balance"
            ? metricLevel(1 - value.balance, 1)
            : Math.min(4, value.traffic)}
      <rect
        class={`code-graph-metric-ring metric-${metric} level-${level}${value.cycle ? " is-cycle" : ""}${value.dead ? " is-dead" : ""}${metric === "balance" && (value.balanceKind === "deep" || value.balanceKind === "flat") ? ` is-balance-${value.balanceKind}` : ""}`}
        x={node.x - 2}
        y={node.y - 2}
        width={node.width + 4}
        height={node.height + 4}
        rx="12"
      >
        <title>
          {metric === "traffic"
            ? `callers ${value.fanIn}, callees ${value.fanOut}`
            : metric === "fragility"
              ? `instability ${value.instability.toFixed(2)} (callers ${value.fanIn}, callees ${value.fanOut})`
              : metric === "balance"
                ? `call balance ${value.balance.toFixed(2)}: ${value.balanceKind}, depth ${value.callDepth} vs ideal ${value.idealDepth}, ${value.reachable} downstream`
                : `${value.cycle ? "cycle" : ""}${value.cycle && value.dead ? ", " : ""}${value.dead ? "dead-code candidate" : ""}`}
        </title>
      </rect>
    {/each}
  </g>
{/if}
