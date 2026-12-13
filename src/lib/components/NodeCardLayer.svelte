<script lang="ts">
  import { onDestroy } from "svelte";
  import { kindClass } from "../graph/markup";
  import { shortQualifiedName } from "../graph/node-subtitle";
  import {
    nodeRelation,
    nodeRelationshipClass,
    type SelectionRelation,
  } from "../graph/selection";
  import type { LaidOutNode } from "../graph/layout";
  import {
    metricFor,
    metricLevel,
    type GraphMetrics,
    type MetricOverlay,
  } from "../graph/metrics";
  import type { GraphViewNode } from "../graph/types";

  export interface CardEntry {
    positioned: LaidOutNode;
    node: GraphViewNode;
  }

  function balanceWord(kind: "balanced" | "deep" | "flat" | "leaf"): string {
    return kind === "balanced" ? "bal" : kind;
  }

  interface Props {
    cards: CardEntry[];
    selection: SelectionRelation | null;
    selectedId: string;
    searchHits: Set<string>;
    project: string;
    metric: MetricOverlay;
    metrics: GraphMetrics;
    onactivate: (node: GraphViewNode) => void;
    onjump?: (node: GraphViewNode) => void;
  }

  let {
    cards,
    selection,
    selectedId,
    searchHits = new Set<string>(),
    project,
    metric,
    metrics,
    onactivate,
    onjump,
  }: Props = $props();

  function metricLevelFor(value: ReturnType<typeof metricFor>, maxTraffic: number): number {
    return metric === "traffic"
      ? metricLevel(value.traffic, maxTraffic)
      : metric === "fragility"
        ? Math.min(4, Math.floor(value.instability * 5))
        : metric === "balance"
          ? metricLevel(1 - value.balance, 1)
          : Math.min(4, value.traffic);
  }

  function metricText(value: ReturnType<typeof metricFor>): string {
    if (metric === "traffic") return `in ${value.fanIn} · out ${value.fanOut}`;
    if (metric === "fragility") return `I ${value.instability.toFixed(2)}`;
    if (metric === "balance")
      return value.balanceKind === "leaf"
        ? "leaf"
        : `${balanceWord(value.balanceKind)} ${value.callDepth}/${value.idealDepth}`;
    if (value.cycle && value.dead) return "cycle + dead";
    if (value.cycle) return "cycle";
    if (value.dead) return "dead";
    return "";
  }

  const CARD_TEXT_SELECTING = "is-card-text-selecting";
  let textTarget: HTMLElement | null = null;
  let textGesture: { card: HTMLElement; x: number; y: number; moved: boolean } | null = null;

  function clearTextTarget(): void {
    textTarget?.classList.remove("is-text-select-target");
    textTarget = null;
    document.documentElement.classList.remove(CARD_TEXT_SELECTING);
  }

  function beginTextSelection(event: PointerEvent): void {
    if (event.button !== 0 || event.pointerType === "touch") return;
    clearTextTarget();
    const card = event.currentTarget as HTMLElement;
    card.classList.add("is-text-select-target");
    textTarget = card;
    document.documentElement.classList.add(CARD_TEXT_SELECTING);
    textGesture = { card, x: event.clientX, y: event.clientY, moved: false };
    window.addEventListener("pointermove", trackTextSelection);
    window.addEventListener("pointerup", endTextSelection, { once: true });
    window.addEventListener("pointercancel", endTextSelection, { once: true });
  }

  function trackTextSelection(event: PointerEvent): void {
    if (!textGesture) return;
    if (Math.hypot(event.clientX - textGesture.x, event.clientY - textGesture.y) > 4) {
      textGesture.moved = true;
    }
  }

  function endTextSelection(): void {
    window.removeEventListener("pointermove", trackTextSelection);
    // Keep the target and containment styles while the selection exists.
    // Firefox recomputes the range when `user-select` changes after pointerup,
    // which would otherwise pull every element between anchor and focus in.
    setTimeout(() => {
      textGesture = null;
    }, 0);
  }

  function handleSelectionChange(): void {
    if (textGesture) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) clearTextTarget();
  }

  function handleCardClick(event: MouseEvent, node: GraphViewNode): void {
    if (textGesture?.moved) {
      event.preventDefault();
      event.stopPropagation();
      textGesture = null;
      return;
    }
    clearTextTarget();
    event.stopPropagation();
    onactivate(node);
  }

  document.addEventListener("selectionchange", handleSelectionChange);
  onDestroy(() => {
    document.removeEventListener("selectionchange", handleSelectionChange);
    window.removeEventListener("pointermove", trackTextSelection);
    clearTextTarget();
  });
</script>

<div class="code-graph-card-layer">
  {#each cards as { positioned, node } (node.id)}
    {@const selected = selectedId === node.id}
    {@const hit = searchHits.has(node.id)}
    {@const subtitle = shortQualifiedName(node.qualifiedName, project)}
    {@const relation = selection ? nodeRelation(node.id, selection) : null}
    {@const directRole = relation === "direct" ? selection?.directRoles.get(node.id) : undefined}
    {@const metricValue = metricFor(metrics, node.id)}
    {@const metricLevelValue = metricLevelFor(metricValue, metrics.maxTraffic)}
    {@const metricTextValue = metric === "none" ? "" : metricText(metricValue)}
    <div
      role="button"
      tabindex="0"
      class={`orchgraph-node code-graph-node code-graph-node-card code-graph-card kind-${kindClass(node.label)}${selected ? " is-selected" : ""}${hit ? " is-search-hit" : ""}${selection ? ` ${nodeRelationshipClass(node, selection)}` : ""}${metric !== "none" ? ` has-metric metric-${metric} level-${metricLevelValue}${metricValue.cycle ? " is-cycle" : ""}${metricValue.dead ? " is-dead" : ""}${metric === "balance" && (metricValue.balanceKind === "deep" || metricValue.balanceKind === "flat") ? ` is-balance-${metricValue.balanceKind}` : ""}` : ""}`}
      style:left={`${positioned.x}px`}
      style:top={`${positioned.y}px`}
      style:width={`${positioned.width}px`}
      style:height={`${positioned.height}px`}
      data-node-id={node.id}
      data-kind={node.label}
      data-related={selection ? selection.nodes.has(node.id) : undefined}
      data-relation={relation ?? undefined}
      data-hop={relation === "active" ? 0 : relation === "direct" ? 1 : relation === "path" ? 2 : undefined}
      data-role={directRole}
      aria-pressed={selected}
      aria-label={`${node.name}, ${node.label}, ${node.qualifiedName}`}
      title={`${node.name} — ${node.qualifiedName}`}
      onpointerdown={beginTextSelection}
      onclick={(event) => handleCardClick(event, node)}
      ondblclick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onjump?.(node);
      }}
      onkeydown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onactivate(node);
        }
      }}
    >
      <span class="orchgraph-node-kind code-graph-node-kind code-graph-card-kind">{node.label}</span>
      <strong class="orchgraph-node-label code-graph-node-label code-graph-card-name">{node.name}</strong>
      <span class="orchgraph-node-detail code-graph-node-detail code-graph-card-path">{subtitle}</span>
      {#if metricTextValue}
        <span class="code-graph-card-metric" title={metricTextValue}>{metricTextValue}</span>
      {/if}
    </div>
  {/each}
</div>
