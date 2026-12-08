<script lang="ts">
  import { groupEdgePaths, type EdgeBatch } from "../graph/edge-layer";
  import type { LaidOutEdge } from "../graph/layout";
  import { pointList } from "../graph/markup";
  import {
    edgeDirection,
    edgeRelation,
    edgeRelationshipClass,
    type SelectionRelation,
  } from "../graph/selection";
  import type { GraphViewEdge } from "../graph/types";

  interface Props {
    edges: LaidOutEdge[];
    edgeById: Map<string, GraphViewEdge>;
    selection: SelectionRelation | null;
    selectedEdgeId: string;
    markerId: string;
  }

  let {
    edges,
    edgeById,
    selection,
    selectedEdgeId,
    markerId,
  }: Props = $props();

  // Unrelated edges are cheap to batch; direct/path edges stay individual so
  // they keep their markers, endpoint dots and per-edge selection behaviour.
  const relatedEdges = $derived.by(() => {
    if (!selection) return edges.filter((edge) => edge.id === selectedEdgeId);
    return edges.filter(
      (edge) => selection.edges.has(edge.id) || edge.id === selectedEdgeId,
    );
  });
  const batchEdges = $derived.by(() => {
    const individual = new Set(relatedEdges.map((edge) => edge.id));
    return edges.filter((edge) => !individual.has(edge.id));
  });
  const batches: EdgeBatch[] = $derived(
    groupEdgePaths(batchEdges, (id) => edgeById.get(id)?.type ?? "EDGE"),
  );
</script>

<g class="orchgraph-edges code-graph-edges">
  <g class="code-graph-edge-batches" aria-hidden="true">
    {#each batches as batch (batch.kind)}
      <path
        class={`orchgraph-edge code-graph-edge code-graph-edge-batch${selection ? " is-unrelated" : ""}`}
        data-edge-kind={batch.kind}
        data-edge-count={batch.count}
        d={batch.d}
      />
      <path
        class={`orchgraph-arrow code-graph-edge-arrows${selection ? " is-unrelated" : ""}`}
        data-edge-kind={batch.kind}
        d={batch.arrows}
      />
    {/each}
  </g>

  <g class="code-graph-edge-relational">
    {#each relatedEdges as edge (edge.id)}
      {@const relation = selection ? edgeRelation(edge.id, selection) : null}
      {@const direction = relation === "direct" ? edgeDirection(edge, selection?.activeId ?? "") : undefined}
      {@const directEdge = relation === "direct"}
      {@const edgeData = edgeById.get(edge.id)}
      <polyline
        class={`orchgraph-edge code-graph-edge${edge.id === selectedEdgeId ? " is-selected" : ""}${edgeData && selection ? ` ${edgeRelationshipClass(edge, selection)}` : ""}`}
        data-edge-id={edge.id}
        data-source={edge.source}
        data-target={edge.target}
        data-related={selection ? selection.edges.has(edge.id) : undefined}
        data-relation={relation ?? undefined}
        data-direction={direction}
        points={pointList(edge.points)}
        marker-start={directEdge ? `url(#${markerId}-dot)` : undefined}
        marker-end={`url(#${
          edge.id === selectedEdgeId
            ? `${markerId}-selected`
            : directEdge
              ? `${markerId}-direct`
              : markerId
        })`}
      />
    {/each}
  </g>
</g>
