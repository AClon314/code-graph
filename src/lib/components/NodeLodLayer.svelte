<script lang="ts">
  import { lodNodePath, type CardRect } from "../graph/card-layer";
  import { nodeRelation, type SelectionRelation } from "../graph/selection";

  interface Props {
    nodes: CardRect[];
    selection: SelectionRelation | null;
    searchHits: Set<string>;
  }

  let { nodes, selection, searchHits = new Set<string>() }: Props = $props();
  const hitNodes = $derived(nodes.filter((node) => searchHits.has(node.id)));

  interface Bucket {
    className: string;
    nodes: CardRect[];
  }

  const buckets: Bucket[] = $derived.by(() => {
    if (!selection) return [{ className: "", nodes }];
    const groups: Record<string, Bucket> = {
      active: { className: "is-active", nodes: [] },
      direct: { className: "is-direct", nodes: [] },
      path: { className: "is-path", nodes: [] },
      unrelated: { className: "is-unrelated", nodes: [] },
    };
    for (const node of nodes) {
      const relation = nodeRelation(node.id, selection);
      groups[relation].nodes.push(node);
    }
    return Object.values(groups).filter((bucket) => bucket.nodes.length > 0);
  });
</script>

<g class="code-graph-lod-nodes" aria-hidden="true">
  {#each buckets as bucket (bucket.className)}
    <path
      class={`code-graph-lod-node ${bucket.className}`}
      d={lodNodePath(bucket.nodes)}
    />
  {/each}
  {#if hitNodes.length > 0}
    <path class="code-graph-lod-node is-search-hit" d={lodNodePath(hitNodes)} />
  {/if}
</g>
