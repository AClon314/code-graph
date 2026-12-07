<script lang="ts">
  import { LAYOUT_ALGORITHMS, type Depth, type GraphRenderer, type LayoutAlgorithm } from "../../graph/url-state";
  import type { NeighborhoodDirection } from "../../graph/neighborhood";
  import type { GraphTreeBy } from "../../graph/projection";
  import type { ViewMode } from "../../graph/view-mode";

  interface Props {
    depth: Depth;
    direction: NeighborhoodDirection;
    layout: LayoutAlgorithm;
    renderer: GraphRenderer;
    viewMode: ViewMode;
    treeBy: GraphTreeBy;
    treeByAvailable: boolean;
    lockAvailable: boolean;
    ondepth: (event: Event) => void;
    ondirection: (value: string) => void;
    onlayout: (value: string) => void;
    onrenderer: (value: string) => void;
    ontreeby: (value: string) => void;
    onviewmode: (value: string) => void;
  }

  let {
    depth,
    direction,
    layout,
    renderer,
    viewMode,
    treeBy,
    treeByAvailable,
    lockAvailable,
    ondepth,
    ondirection,
    onlayout,
    onrenderer,
    ontreeby,
    onviewmode,
  }: Props = $props();
</script>

<!-- Controls follow the graph pipeline: treeBy -> region -> mode -> geometry -> renderer. -->
<div class="view-controls" aria-label="View options">
  {#if treeByAvailable}
    <!-- svelte-ignore a11y_label_has_associated_control -->
    <label class="view-control" title="Flat symbol graph or file/folder tree">
      <span>treeBy</span>
      <select
        class="treeby-select"
        value={treeBy}
        aria-label="Tree by"
        onchange={(event: Event) => ontreeby((event.currentTarget as HTMLSelectElement).value)}
      >
        <option value="none">none</option>
        <option value="file">files</option>
      </select>
    </label>
  {/if}
  <!-- svelte-ignore a11y_label_has_associated_control -->
  <label class="view-control" title="Neighborhood depth">
    <span>depth</span>
    <input
      class="depth-input"
      type="number"
      min="1"
      step="1"
      placeholder="∞"
      value={depth ?? ""}
      aria-label="Neighborhood depth"
      title="Neighborhood depth (empty = full graph)"
      onchange={ondepth}
      onkeydown={(event: KeyboardEvent) => {
        if (event.key === "Enter") (event.currentTarget as HTMLInputElement).blur();
      }}
    />
  </label>
  <!-- svelte-ignore a11y_label_has_associated_control -->
  <label class="view-control" title="Edge direction">
    <span>edges</span>
    <select
      class="direction-select"
      value={direction}
      aria-label="Edge direction"
      onchange={(event: Event) => ondirection((event.currentTarget as HTMLSelectElement).value)}
    >
      <option value="both">both</option>
      <option value="callers">callers</option>
      <option value="callees">callees</option>
    </select>
  </label>
  <!-- svelte-ignore a11y_label_has_associated_control -->
  <label class="view-control" title="Full, focus on the selected paths, or lock the current anchor">
    <span>mode</span>
    <select
      class="mode-select"
      value={viewMode}
      aria-label="View mode"
      onchange={(event: Event) => onviewmode((event.currentTarget as HTMLSelectElement).value)}
    >
      <option value="full">full</option>
      <option value="focus">focus</option>
      <option value="lock" disabled={!lockAvailable}>lock</option>
    </select>
  </label>
  {#if renderer === "d3"}
    <!-- svelte-ignore a11y_label_has_associated_control -->
    <label class="view-control" title="ELK layout algorithm">
      <span>layout</span>
      <select
        class="layout-select"
        value={layout}
        aria-label="Layout algorithm"
        onchange={(event: Event) => onlayout((event.currentTarget as HTMLSelectElement).value)}
      >
        {#each LAYOUT_ALGORITHMS as algorithm}
          <option value={algorithm}>{algorithm}</option>
        {/each}
      </select>
    </label>
  {/if}
  <!-- svelte-ignore a11y_label_has_associated_control -->
  <label class="view-control" title="Graph renderer">
    <span>render</span>
    <select
      class="renderer-select"
      value={renderer}
      aria-label="Graph renderer"
      onchange={(event: Event) => onrenderer((event.currentTarget as HTMLSelectElement).value)}
    >
      <option value="d3">D3</option>
      <option value="orchgraph">orchgraph</option>
    </select>
  </label>
</div>
