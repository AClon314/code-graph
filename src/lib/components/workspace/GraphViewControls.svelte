<script lang="ts">
  import { LAYOUT_ALGORITHMS, type Depth, type GraphRenderer, type LayoutAlgorithm } from "../../graph/url-state";
  import type { GraphGranularity, GraphTreeBy } from "../../graph/projection";
  import type { ViewMode } from "../../graph/view-mode";
  import type { MetricOverlay } from "../../graph/metrics";

  interface Props {
    depthCallers: Depth;
    depthCallees: Depth;
    depthSync: boolean;
    layout: LayoutAlgorithm;
    renderer: GraphRenderer;
    viewMode: ViewMode;
    overlay: MetricOverlay;
    granularity: GraphGranularity;
    treeBy: GraphTreeBy;
    labels: string[];
    hiddenLabels: string[];
    treeByAvailable: boolean;
    oncallerdepth: (event: Event) => void;
    oncalleedepth: (event: Event) => void;
    ontoggledepthsync: () => void;
    onlayout: (value: string) => void;
    onrenderer: (value: string) => void;
    ongranularity: (value: string) => void;
    ontreeby: (value: string) => void;
    onlabel: (kind: string, visible: boolean) => void;
    onviewmode: (value: string) => void;
    onoverlay: (value: string) => void;
  }

  let {
    depthCallers,
    depthCallees,
    depthSync,
    layout,
    renderer,
    viewMode,
    overlay,
    granularity,
    treeBy,
    labels,
    hiddenLabels,
    treeByAvailable,
    oncallerdepth,
    oncalleedepth,
    ontoggledepthsync,
    onlayout,
    onrenderer,
    ongranularity,
    ontreeby,
    onlabel,
    onviewmode,
    onoverlay,
  }: Props = $props();

  const LAYOUT_PREFIX: Record<LayoutAlgorithm, string> = {
    layered: "↴",
    force: "🕸",
    grid: "田",
  };
  const OVERLAY_PREFIX: Record<MetricOverlay, string> = {
    none: "",
    traffic: "🚦",
    fragility: "🫧",
    risk: "⚠",
    balance: "⚖",
  };

  const overlayValue = $derived(overlay === "none" ? "" : overlay);
  const modeTitle = $derived(
    viewMode === "lock"
      ? "Locked; click to unlock"
      : "Unlocked; click to lock at the active node",
  );
  const syncTitle = $derived(
    depthSync
      ? "Caller and callee depths are linked; click to set them separately"
      : "Caller and callee depths are separate; click to link them",
  );

  function commit(event: KeyboardEvent): void {
    if (event.key === "Enter") (event.currentTarget as HTMLInputElement).blur();
  }

  function changeOverlay(event: Event): void {
    onoverlay((event.currentTarget as HTMLSelectElement).value || "none");
  }
</script>

<!-- Controls follow the graph pipeline: projection -> depth -> mode -> geometry -> renderer. -->
<div class="view-controls" aria-label="View options">
  {#if treeByAvailable}
    <!-- svelte-ignore a11y_label_has_associated_control -->
    <div class="view-control" title="Symbol leaves or file cards">
      <span>nodes</span>
      <button
        type="button"
        class="view-toggle"
        class:active={granularity === "symbol"}
        aria-label="Node granularity"
        aria-pressed={granularity === "symbol"}
        title={granularity === "symbol" ? "Symbol nodes; click for files" : "File cards; click for symbols"}
        onclick={() => ongranularity(granularity === "symbol" ? "file" : "symbol")}
      >
        <span class="toggle-glyph">{granularity === "symbol" ? "f()" : "📄"}</span>
      </button>
    </div>
    <!-- svelte-ignore a11y_label_has_associated_control -->
    <div class="view-control" title="Flat graph or folder containers">
      <span>treeBy</span>
      <button
        type="button"
        class="view-toggle"
        class:active={treeBy === "directory"}
        aria-label="Tree by"
        aria-pressed={treeBy === "directory"}
        title={treeBy === "directory" ? "Folder containers; click to flatten" : "Flat graph; click for folders"}
        onclick={() => ontreeby(treeBy === "directory" ? "none" : "directory")}
      >
        <span class="toggle-glyph">{treeBy === "directory" ? "📂" : "🗁"}</span>
      </button>
    </div>
  {/if}
  {#if labels.length > 0}
    <details class="symbol-filter">
      <summary title="Show or hide cbm node labels">labels{hiddenLabels.length ? ` (${hiddenLabels.length})` : ""}</summary>
      <div class="symbol-filter-menu">
        {#each labels as kind (kind)}
          <label class="symbol-filter-row">
            <input
              type="checkbox"
              checked={!hiddenLabels.includes(kind)}
              onchange={(event: Event) =>
                onlabel(kind, (event.currentTarget as HTMLInputElement).checked)}
            />
            <span>{kind}</span>
          </label>
        {/each}
      </div>
    </details>
  {/if}
  <!-- caller depth / sync link / callee depth as one capsule -->
  <div class="view-control" title="Caller hops / callee hops; empty = ∞">
    <span>depth</span>
    <div class="depth-capsule" class:is-sync={depthSync} class:is-unsync={!depthSync}>
      {#if depthSync}
        <input
          class="depth-input"
          type="number"
          min="1"
          step="1"
          placeholder="∞"
          value={depthCallers ?? ""}
          aria-label="Both depth"
          title="Caller and callee hops (empty = ∞)"
          onchange={oncallerdepth}
          onkeydown={commit}
        />
        <button
          type="button"
          class="depth-sync"
          class:active={depthSync}
          aria-label="Sync depth"
          aria-pressed={depthSync}
          title={syncTitle}
          onclick={ontoggledepthsync}
        >🔗</button>
      {:else}
        <input
          class="depth-input"
          type="number"
          min="1"
          step="1"
          placeholder="∞"
          value={depthCallers ?? ""}
          aria-label="Caller depth"
          title="Who calls me: caller hops (empty = ∞)"
          onchange={oncallerdepth}
          onkeydown={commit}
        />
        <button
          type="button"
          class="depth-sync"
          class:active={depthSync}
          aria-label="Sync depth"
          aria-pressed={depthSync}
          title={syncTitle}
          onclick={ontoggledepthsync}
        >{"{"}</button>
        <input
          class="depth-input"
          type="number"
          min="1"
          step="1"
          placeholder="∞"
          value={depthCallees ?? ""}
          aria-label="Callee depth"
          title="Who I call: callee hops (empty = ∞)"
          onchange={oncalleedepth}
          onkeydown={commit}
        />
      {/if}
    </div>
  </div>
  <!-- svelte-ignore a11y_label_has_associated_control -->
  <div class="view-control">
    <span>mode</span>
    <button
      type="button"
      class="view-toggle"
      class:active={viewMode === "lock"}
      aria-label="View mode"
      aria-pressed={viewMode === "lock"}
      title={modeTitle}
      onclick={() => onviewmode(viewMode === "lock" ? "unlock" : "lock")}
    >
      <span class="toggle-glyph">{viewMode === "lock" ? "🔒" : "🔓"}</span>
    </button>
  </div>
  {#if renderer === "d3"}
    <!-- svelte-ignore a11y_label_has_associated_control -->
    <div class="view-control" title="Secondary-analysis overlay">
      <span>overlay</span>
      <select
        class="overlay-select"
        value={overlayValue}
        aria-label="Metric overlay"
        onchange={changeOverlay}
      >
        <option value=""></option>
        <option value="traffic">{OVERLAY_PREFIX.traffic} traffic</option>
        <option value="fragility">{OVERLAY_PREFIX.fragility} fragility</option>
        <option value="risk">{OVERLAY_PREFIX.risk} risk</option>
        <option value="balance">{OVERLAY_PREFIX.balance} balance</option>
      </select>
    </div>
  {/if}
  {#if renderer === "d3"}
    <!-- svelte-ignore a11y_label_has_associated_control -->
    <div class="view-control" title="ELK layout algorithm">
      <span>layout</span>
      <select
        class="layout-select"
        value={layout}
        aria-label="Layout algorithm"
        onchange={(event: Event) => onlayout((event.currentTarget as HTMLSelectElement).value)}
      >
        {#each LAYOUT_ALGORITHMS as algorithm}
          <option value={algorithm} disabled={algorithm === "grid" && treeBy === "directory"}>
            {LAYOUT_PREFIX[algorithm]} {algorithm}
          </option>
        {/each}
      </select>
    </div>
  {/if}
  <!-- svelte-ignore a11y_label_has_associated_control -->
  <div class="view-control" title="Graph renderer">
    <span>render</span>
    <button
      type="button"
      class="view-toggle wide"
      class:active={renderer === "d3"}
      aria-label="Graph renderer"
      aria-pressed={renderer === "d3"}
      title={renderer === "d3" ? "D3 renderer; click for orchgraph" : "Orchgraph renderer; click for D3"}
      onclick={() => onrenderer(renderer === "d3" ? "orchgraph" : "d3")}
    >
      <span class="toggle-glyph">{renderer === "d3" ? "📊 D3" : "orchgraph"}</span>
    </button>
  </div>
</div>
