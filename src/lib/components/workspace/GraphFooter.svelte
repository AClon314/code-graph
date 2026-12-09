<script lang="ts">
  import type { GraphViewData } from "../../graph/types";
  import type { LoadProgress } from "../../graph/loading";
  import type { NeighborhoodDirection } from "../../graph/neighborhood";
  import type { Depth, GraphRenderer, LayoutAlgorithm } from "../../graph/url-state";
  import type { SettingsFix } from "../../settings-fix";
  import type { GraphGranularity, GraphTreeBy } from "../../graph/projection";
  import type { ViewMode } from "../../graph/view-mode";
  import type { MetricOverlay } from "../../graph/metrics";
  import GraphViewControls from "./GraphViewControls.svelte";

  interface Props {
    error: string;
    errorFix: SettingsFix | null;
    graphError: string;
    graphFix: SettingsFix | null;
    progress: LoadProgress | null;
    loadStatus: string;
    layoutStatus: string;
    graph: GraphViewData | null;
    exportStatus: string;
    copyStatus: string;
    copyError: string;
    actionStatus: string;
    jumpStatus: string;
    jumpError: string;
    depth: Depth;
    direction: NeighborhoodDirection;
    layout: LayoutAlgorithm;
    renderer: GraphRenderer;
    viewMode: ViewMode;
    overlay: MetricOverlay;
    lockPending: boolean;
    granularity: GraphGranularity;
    treeBy: GraphTreeBy;
    labels: string[];
    hiddenLabels: string[];
    treeByAvailable: boolean;
    lockAvailable: boolean;
    fixBusy: boolean;
    ondepth: (event: Event) => void;
    ondirection: (value: string) => void;
    onlayout: (value: string) => void;
    onrenderer: (value: string) => void;
    ongranularity: (value: string) => void;
    ontreeby: (value: string) => void;
    onlabel: (kind: string, visible: boolean) => void;
    onviewmode: (value: string) => void;
    onoverlay: (value: string) => void;
    onopenfix: (fix: SettingsFix | null) => void;
    ondismisserror: () => void;
    ondismissgraph: () => void;
  }

  let {
    error,
    errorFix,
    graphError,
    graphFix,
    progress,
    loadStatus,
    layoutStatus,
    graph,
    exportStatus,
    copyStatus,
    copyError,
    actionStatus,
    jumpStatus,
    jumpError,
    depth,
    direction,
    layout,
    renderer,
    viewMode,
    overlay,
    lockPending,
    granularity,
    treeBy,
    labels,
    hiddenLabels,
    treeByAvailable,
    lockAvailable,
    fixBusy,
    ondepth,
    ondirection,
    onlayout,
    onrenderer,
    ongranularity,
    ontreeby,
    onlabel,
    onviewmode,
    onoverlay,
    onopenfix,
    ondismisserror,
    ondismissgraph,
  }: Props = $props();

  // Keep one transient notice instead of stacking every action result.
  const notice = $derived(copyStatus || jumpStatus || exportStatus || actionStatus);
  const noticeError = $derived(copyError || jumpError);
</script>

{#if error || graphError}
  <div class="canvas-alerts">
    {#if error}
      <div class="canvas-alert" role="alert">
        <p class="error compact">{error}</p>
        {#if errorFix}
          <button
            class="vscode-button secondary fix-button"
            type="button"
            disabled={fixBusy}
            aria-busy={fixBusy}
            onclick={() => onopenfix(errorFix)}
          >{fixBusy ? "Working…" : errorFix.label}</button>
        {/if}
        <button
          class="alert-close"
          type="button"
          aria-label="Dismiss error"
          title="Dismiss (the raw error stays in the browser console)"
          onclick={ondismisserror}
        >×</button>
      </div>
    {/if}
    {#if graphError}
      <div class="canvas-alert" role="alert">
        <p class="error compact">Neighborhood failed: {graphError}</p>
        {#if graphFix}
          <button
            class="vscode-button secondary fix-button"
            type="button"
            disabled={fixBusy}
            aria-busy={fixBusy}
            onclick={() => onopenfix(graphFix)}
          >{fixBusy ? "Working…" : graphFix.label}</button>
        {/if}
        <button
          class="alert-close"
          type="button"
          aria-label="Dismiss graph error"
          title="Dismiss (the raw error stays in the browser console)"
          onclick={ondismissgraph}
        >×</button>
      </div>
    {/if}
  </div>
{/if}

<footer class="statusbar">
  <div class="status-left">
    {#if progress}
      <span class="status-load" role="status" aria-live="polite" title={loadStatus}>
        <progress
          class="load-progress"
          aria-label={progress.label}
          max={progress.total ?? 1}
          value={progress.total === null ? undefined : progress.completed}
        ></progress>
        <span class="status-load-label">{loadStatus}</span>
      </span>
    {:else if layoutStatus}
      <span class="status-load" role="status" title={layoutStatus}>
        <progress class="load-progress" aria-label="Laying out graph"></progress>
        <span class="status-load-label">{layoutStatus}</span>
      </span>
    {/if}
    {#if graph}
      <span>{graph.nodes.length} nodes · {graph.edges.length} edges</span>
      {#if lockPending}
        <span class="badge">lock pending</span>
      {:else if viewMode !== "full"}
        <span class="badge">{viewMode === "lock" ? "locked" : "focus"}</span>
      {/if}
    {:else}
      <span>No graph</span>
    {/if}
    {#if noticeError}
      <span class="status-message status-error" role="status" aria-live="polite" title={noticeError}>{noticeError}</span>
    {:else if notice}
      <span class="status-message" role="status" aria-live="polite" title={notice}>{notice}</span>
    {/if}
  </div>

  <GraphViewControls
    {depth}
    {direction}
    {layout}
    {renderer}
    {viewMode}
    {overlay}
    {granularity}
    {treeBy}
    {labels}
    {hiddenLabels}
    {treeByAvailable}
    {lockAvailable}
    {ondepth}
    {ondirection}
    {onlayout}
    {onrenderer}
    {ongranularity}
    {ontreeby}
    {onlabel}
    {onviewmode}
    {onoverlay}
  />
</footer>
