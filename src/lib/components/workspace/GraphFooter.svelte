<script lang="ts">
  import type { GraphViewData } from "../../graph/types";
  import type { LoadProgress } from "../../graph/loading";
  import type { NeighborhoodDirection } from "../../graph/neighborhood";
  import type { Depth, GraphRenderer, LayoutAlgorithm } from "../../graph/url-state";
  import type { SettingsFix } from "../../settings-fix";
  import type { GraphProjection } from "../../graph/projection";
  import type { ViewMode } from "../../graph/view-mode";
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
    runtime: string;
    sourceLabel: string;
    depth: Depth;
    direction: NeighborhoodDirection;
    layout: LayoutAlgorithm;
    renderer: GraphRenderer;
    viewMode: ViewMode;
    projection: GraphProjection;
    projectionAvailable: boolean;
    lockAvailable: boolean;
    ondepth: (event: Event) => void;
    ondirection: (value: string) => void;
    onlayout: (value: string) => void;
    onrenderer: (value: string) => void;
    onprojection: (value: string) => void;
    onviewmode: (value: string) => void;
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
    runtime,
    sourceLabel,
    depth,
    direction,
    layout,
    renderer,
    viewMode,
    projection,
    projectionAvailable,
    lockAvailable,
    ondepth,
    ondirection,
    onlayout,
    onrenderer,
    onprojection,
    onviewmode,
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
            onclick={() => onopenfix(errorFix)}
          >{errorFix.label}</button>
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
            onclick={() => onopenfix(graphFix)}
          >{graphFix.label}</button>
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
      {#if graph.repository}
        <span class="badge">repository</span>
        {#if graph.fileLevel}<span class="badge">files</span>{/if}
        <span class="badge">{graph.truncated ? "truncated" : "full"}</span>
        {#if graph.nodesTruncated}<span class="badge">nodes truncated</span>{/if}
        {#if graph.edgesTruncated}<span class="badge">edges truncated</span>{/if}
      {:else if graph.truncated}
        <span class="badge">truncated</span>
      {/if}
      {#if viewMode !== "full"}
        <span class="badge">{viewMode === "lock" ? "locked" : "focus"}</span>
      {/if}
    {:else}
      <span>No graph</span>
    {/if}
  </div>

  <GraphViewControls
    {depth}
    {direction}
    {layout}
    {renderer}
    {viewMode}
    {projection}
    {projectionAvailable}
    {lockAvailable}
    {ondepth}
    {ondirection}
    {onlayout}
    {onrenderer}
    {onprojection}
    {onviewmode}
  />

  <div class="status-right">
    {#if noticeError}
      <span class="status-message status-error" title={noticeError}>{noticeError}</span>
    {:else if notice}
      <span class="status-message" title={notice}>{notice}</span>
    {/if}
    <span class="runtime" title={`${runtime} · ${sourceLabel}`}>{sourceLabel}</span>
  </div>
</footer>
