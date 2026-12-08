<script lang="ts">
  import { kindClass } from "../graph/markup";
  import { shortQualifiedName } from "../graph/node-label";
  import {
    nodeRelation,
    nodeRelationshipClass,
    type SelectionRelation,
  } from "../graph/selection";
  import type { LaidOutNode } from "../graph/layout";
  import type { GraphViewNode } from "../graph/types";

  export interface CardEntry {
    positioned: LaidOutNode;
    node: GraphViewNode;
  }

  interface Props {
    cards: CardEntry[];
    selection: SelectionRelation | null;
    selectedId: string;
    searchHits: Set<string>;
    project: string;
    onactivate: (node: GraphViewNode) => void;
    onjump?: (node: GraphViewNode) => void;
  }

  let {
    cards,
    selection,
    selectedId,
    searchHits = new Set<string>(),
    project,
    onactivate,
    onjump,
  }: Props = $props();
</script>

<div class="code-graph-card-layer">
  {#each cards as { positioned, node } (node.id)}
    {@const selected = selectedId === node.id}
    {@const hit = searchHits.has(node.id)}
    {@const subtitle = shortQualifiedName(node.qualifiedName, project)}
    {@const relation = selection ? nodeRelation(node.id, selection) : null}
    {@const directRole = relation === "direct" ? selection?.directRoles.get(node.id) : undefined}
    <button
      type="button"
      class={`orchgraph-node code-graph-node code-graph-node-card code-graph-card kind-${kindClass(node.label)}${selected ? " is-selected" : ""}${hit ? " is-search-hit" : ""}${selection ? ` ${nodeRelationshipClass(node, selection)}` : ""}`}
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
      onclick={(event) => {
        event.stopPropagation();
        onactivate(node);
      }}
      ondblclick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onjump?.(node);
      }}
    >
      <span class="orchgraph-node-kind code-graph-node-kind code-graph-card-kind">{node.label}</span>
      <strong class="orchgraph-node-label code-graph-node-label code-graph-card-name">{node.name}</strong>
      <span class="orchgraph-node-detail code-graph-node-detail code-graph-card-path">{subtitle}</span>
    </button>
  {/each}
</div>
