<script lang="ts">
  import { graphBreadcrumb } from "../../graph/breadcrumb";
  import type { GraphViewNode } from "../../graph/types";

  interface Props {
    project: string;
    node: GraphViewNode | null;
    repository?: boolean;
  }

  let { project, node, repository = false }: Props = $props();
  const crumb = $derived(graphBreadcrumb(node, project, repository ? "repository" : "graph"));
</script>

<nav class="graph-breadcrumb" aria-label="Graph breadcrumb" title={crumb.title}>
  <span class="graph-breadcrumb-project">{crumb.project}</span>
  {#each crumb.folders as folder}
    <span class="graph-breadcrumb-sep">/</span>
    <span class="graph-breadcrumb-folder">{folder}</span>
  {/each}
  <span class="graph-breadcrumb-sep">/</span>
  <span class="graph-breadcrumb-leaf">{crumb.leaf}</span>
</nav>
