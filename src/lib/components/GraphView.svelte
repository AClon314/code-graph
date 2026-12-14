<script lang="ts">
  import { onMount } from "svelte";
  import { pointer, select } from "d3-selection";
  import {
    zoom,
    zoomIdentity,
    zoomTransform,
    type ZoomBehavior,
    type ZoomTransform,
  } from "d3-zoom";

  import {
    gridLayout,
    layoutGraphView,
    type GraphLayout,
    type LayoutAlgorithm,
  } from "../graph/layout";
  import { ELK_WORKER_URL } from "../graph/layout-worker";
  import {
    focusSubgraph,
    nodeRelation,
    nodeRelationshipClass,
    selectionRelation,
  } from "../graph/selection";
  import { edgeBatchMode, nearestEdge, partitionEdges } from "../graph/edge-layer";
  import { clickEdge, revealedEndpoint } from "../graph/interaction";
  import {
    CARD_HARD_LIMIT,
    budgetCards,
    nearestNode,
    visibleCardCount,
  } from "../graph/card-layer";
  import { renderGraphLayoutSvg } from "../graph/svg";
  import {
    boundsForNodes,
    centerOnNode,
    clampCameraToBounds,
    edgeRevealTarget,
    expandRect,
    fitRect,
    panBy,
    zoomAt,
  } from "../graph/camera";
  import { collapseFileGraph } from "../graph/collapse";
  import { kindClass } from "../graph/markup";
  import CanvasEdgeLayer from "./CanvasEdgeLayer.svelte";
  import MetricLayer from "./MetricLayer.svelte";
  import EdgeLayer from "./EdgeLayer.svelte";
  import NodeCardLayer from "./NodeCardLayer.svelte";
  import NodeLodLayer from "./NodeLodLayer.svelte";
  import {
    buildNodeRenderContext,
    type NodeHtmlRenderer,
  } from "../node-renderer";
  import type { GraphViewData, GraphViewNode } from "../graph/types";
  import type { ViewMode } from "../graph/view-mode";
  import {
    computeGraphMetrics,
    EMPTY_METRICS,
    metricLabel,
    type MetricOverlay,
  } from "../graph/metrics";

  interface Props {
    data: GraphViewData;
    selectedId?: string;
    layoutAlgorithm?: LayoutAlgorithm;
    searchHits?: Set<string>;
    viewMode?: ViewMode;
    focusArmed?: boolean;
    lockAnchorId?: string;
    /** The loaded graph is the full repository/overview, not a local focus. */
    fullView?: boolean;
    /** Increments only when a pending focus is activated, forcing one re-layout. */
    focusEpoch?: number;
    collapsedFolders?: string[];
    /** Secondary-analysis overlay; computed from the visible graph. */
    overlay?: MetricOverlay;
    oncollapse?: (folderId: string) => void;
    project?: string;
    nodeRender?: NodeHtmlRenderer;
    onselect: (node: GraphViewNode) => void;
    onjump?: (node: GraphViewNode) => void;
    onlayoutstatus?: (loading: boolean) => void;
    /** A background click (not a pan/drag) clears the selection. */
    onclear?: () => void;
  }

  let {
    data,
    selectedId = "",
    layoutAlgorithm = "layered",
    searchHits = new Set<string>(),
    viewMode = "unlock",
    focusArmed = false,
    lockAnchorId = "",
    fullView = false,
    focusEpoch = 0,
    collapsedFolders = [],
    overlay = "none",
    project = "",
    nodeRender,
    onselect,
    onjump,
    onlayoutstatus,
    onclear,
    oncollapse,
  }: Props = $props();

  let svgEl = $state<SVGSVGElement | null>(null);
  let layout = $state<GraphLayout | null>(null);
  let layoutError = $state("");
  let transform = $state<ZoomTransform>(zoomIdentity);
  let zoomReady = $state(false);
  let zoomBehavior: ZoomBehavior<SVGSVGElement, unknown> | null = null;
  let userAdjusted = false;
  let resizeFrame = 0;
  let pointerStart: { x: number; y: number } | null = null;
  let dragged = false;
  let fitCycle = $state<{ id: string; stage: 1 | 2 }>({ id: "", stage: 1 });
  let viewportSize = $state({ width: 800, height: 500 });
  let selectedEdgeId = $state("");

  /** The camera centre may wander one full node-bbox width/height past it. */
  const cameraBounds = $derived.by(() => {
    if (!layout) return null;
    const bounds = boundsForNodes(layout.nodes);
    return bounds ? expandRect(bounds, 1) : null;
  });

  const markerId = "orchgraph-arrow";
  // Focus mode re-layouts only the selected connected component. Keeping this
  // as a derived snapshot means the full graph is still available for undo.
  const focusId = $derived(
    fullView
      ? ""
      : viewMode === "lock"
        ? lockAnchorId
        : focusArmed
          ? selectedId
          : "",
  );
  let cachedFocusSource: GraphViewData | null = null;
  let cachedFocusId = "";
  let cachedFocusEpoch = -1;
  let cachedFocusData: GraphViewData | null = null;
  function focusedData(source: GraphViewData): GraphViewData {
    if (!focusId) return source;
    if (
      cachedFocusData &&
      cachedFocusSource === source &&
      cachedFocusId === focusId &&
      cachedFocusEpoch === focusEpoch
    ) {
      return cachedFocusData;
    }
    cachedFocusSource = source;
    cachedFocusId = focusId;
    cachedFocusEpoch = focusEpoch;
    cachedFocusData = focusSubgraph(source, focusId);
    return cachedFocusData;
  }
  const baseData = $derived.by(() =>
    collapsedFolders.length > 0
      ? collapseFileGraph(data, new Set(collapsedFolders))
      : data,
  );
  const displayData = $derived.by(() =>
    focusId ? focusedData(baseData) : baseData,
  );
  // Keep this derived separate from the layout effect. Toggling lock/unlock
  // must not re-run the worker when the effective display data is unchanged;
  // reading `viewMode` directly in the effect made every toggle rebuild the
  // layout and reset the camera.
  const progressiveLayout = $derived(
    viewMode === "unlock" &&
      !focusArmed &&
      !displayData.compound &&
      displayData.nodes.length > 0,
  );
  const nodeById = $derived(new Map(displayData.nodes.map((node) => [node.id, node])));
  const edgeById = $derived(new Map(displayData.edges.map((edge) => [edge.id, edge])));
  const related = $derived(
    selectedId && displayData.nodes.some((node) => node.id === selectedId)
      ? selectionRelation(displayData, selectedId)
      : null,
  );
  const hasSelection = $derived(Boolean(related));
  const projectName = $derived(project || displayData.root.split(".")[0] || "");
  const graphTitle = $derived(
    displayData.repository ? "repository" : displayData.root || "all entries",
  );
  const culled = $derived(Boolean(layout && displayData.nodes.length > 600));
  const cardCandidates = $derived.by(() => {
    if (!layout) return [];
    return layout.nodes.filter((positioned) => {
      const node = nodeById.get(positioned.id);
      return node && node.kind !== "folder";
    });
  });
  const cardLod = $derived(
    Boolean(layout) &&
      visibleCardCount(cardCandidates, transform, viewportSize) > CARD_HARD_LIMIT,
  );
  const lodNodes = $derived.by(() =>
    cardLod ? cardCandidates.filter((node) => nodeIntersectsViewport(node)) : [],
  );
  const visibleCards = $derived.by(() => {
    if (!layout || cardLod) return [];
    const visible = budgetCards(cardCandidates, transform, viewportSize, {
      selection: related,
      selectedId,
    });
    return visible.flatMap((positioned) => {
      const node = nodeById.get(positioned.id);
      return node ? [{ positioned, node }] : [];
    });
  });
  const metrics = $derived(
    overlay === "none" ? EMPTY_METRICS : computeGraphMetrics(displayData),
  );
  const metricNodes = $derived.by(() =>
    cardLod ? lodNodes : visibleCards.map((card) => card.positioned),
  );
  const visibleEdges = $derived.by(() => {
    if (!layout) return [];
    if (!culled) return layout.edges;
    return layout.edges.filter((edge) => edgeIntersectsViewport(edge));
  });
  const edgePartition = $derived(partitionEdges(visibleEdges, related, selectedEdgeId));
  const canvasMode = $derived(edgeBatchMode(visibleEdges.length) === "canvas");
  const visibleFolders = $derived.by(() => {
    const folders = layout?.folders ?? [];
    if (!culled) return folders;
    return folders.filter((folder) => nodeIntersectsViewport(folder));
  });

  $effect(() => {
    // A new selection starts the fit cycle over; changing the graph does not
    // move the camera by itself (layout fit handles that separately).
    if (fitCycle.id !== selectedId) fitCycle = { id: selectedId, stage: 1 };
  });

  $effect(() => {
    const current = displayData;
    let cancelled = false;
    const controller = new AbortController();
    layoutError = "";
    onlayoutstatus?.(true);

    // In the unlocked root the whole repository should be usable immediately.
    // Paint a deterministic grid, then replace it with the selected ELK
    // algorithm when the worker finishes. Focus/lock keep blocking layout.
    const progressive = progressiveLayout;
    if (progressive) layout = gridLayout(current.nodes, current.edges);
    else layout = null;

    if (progressive && layoutAlgorithm === "grid") {
      onlayoutstatus?.(false);
      return () => {
        cancelled = true;
        controller.abort();
      };
    }

    void layoutGraphView(current, "DOWN", layoutAlgorithm, {
      signal: controller.signal,
      workerUrl: ELK_WORKER_URL,
    })
      .then((next) => {
        if (!cancelled) layout = next;
      })
      .catch((cause: unknown) => {
        if (cancelled || (cause instanceof Error && cause.name === "AbortError")) return;
        if (!progressive) layout = null;
        layoutError = cause instanceof Error ? cause.message : String(cause);
      })
      .finally(() => {
        if (!cancelled) onlayoutstatus?.(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
      onlayoutstatus?.(false);
    };
  });

  $effect(() => {
    if (!layout || !zoomReady) return;
    const frame = requestAnimationFrame(() => fitWhole());
    return () => cancelAnimationFrame(frame);
  });

  function nodeIntersectsViewport(node: {
    x: number;
    y: number;
    width: number;
    height: number;
  }): boolean {
    const [x0, y0] = transform.invert([0, 0]);
    const [x1, y1] = transform.invert([viewportSize.width, viewportSize.height]);
    const margin = 160;
    return (
      node.x + node.width >= x0 - margin &&
      node.x <= x1 + margin &&
      node.y + node.height >= y0 - margin &&
      node.y <= y1 + margin
    );
  }

  function edgeIntersectsViewport(edge: {
    points: Array<{ x: number; y: number }>;
  }): boolean {
    const [x0, y0] = transform.invert([0, 0]);
    const [x1, y1] = transform.invert([viewportSize.width, viewportSize.height]);
    const margin = 160;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of edge.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    return maxX >= x0 - margin && minX <= x1 + margin && maxY >= y0 - margin && minY <= y1 + margin;
  }

  function updateViewport(): void {
    if (!svgEl) return;
    viewportSize = {
      width: svgEl.clientWidth || 800,
      height: svgEl.clientHeight || 500,
    };
  }

  onMount(() => {
    if (!svgEl) return;
    updateViewport();
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.08, 4])
      .filter((event: MouseEvent | TouchEvent) => {
        if (event.type === "wheel" || event.type === "touchstart") return true;
        if (!(event instanceof MouseEvent)) return true;
        // Middle drag pans anywhere; left drag only starts on blank canvas so
        // text selection inside cards and edge/node clicks stay native.
        if (event.button === 1) return true;
        if (event.button !== 0 || event.ctrlKey) return false;
        return isPannableTarget(event.target);
      })
      // d3's default is 0px: one pixel of hand jitter suppresses the click.
      .clickDistance(4)
      .extent(() => {
        // clientWidth/Height are local CSS px; getBoundingClientRect would
        // include the host's DPI zoom and make fit() over-shrink the graph.
        return [
          [0, 0],
          [svgEl?.clientWidth || 800, svgEl?.clientHeight || 500],
        ];
      })
      .on("zoom", (event) => {
        let next = event.transform;
        if (cameraBounds) {
          next = constrainedTransform(next);
          if (next !== event.transform) {
            select(svgEl!).call(behavior.transform, next);
          }
        }
        transform = next;
        if (event.sourceEvent) {
          userAdjusted = true;
          // d3 zoom emits for every mousemove; only a gesture beyond the same
          // 4px threshold as `onPointerMove` should suppress the click.
          const source = event.sourceEvent as MouseEvent;
          if (
            pointerStart &&
            typeof source.clientX === "number" &&
            (source.type === "mousemove" || source.type === "pointermove") &&
            Math.hypot(source.clientX - pointerStart.x, source.clientY - pointerStart.y) > 4
          ) {
            dragged = true;
          }
        }
      });

    zoomBehavior = behavior;
    const selection = select(svgEl);
    selection.call(behavior);
    // Double-click on a node means "jump", not "zoom in".
    selection.on("dblclick.zoom", null);
    // A mouse wheel always zooms. Trackpads send the same wheel events for
    // two-finger gestures, so there is no separate pan branch; panning is
    // available through dragging and the keyboard.
    selection.on("wheel.zoom", (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!svgEl) return;
      const current = zoomTransform(svgEl);
      const step =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const deltaY = event.deltaY * step;
      const [x, y] = pointer(event, svgEl);
      const next = zoomAt(current, Math.exp(-deltaY * 0.0018), { x, y });
      userAdjusted = true;
      applyCamera(zoomIdentity.translate(next.x, next.y).scale(next.k));
    });

    // Side panels change the canvas size. Keep an untouched graph fitted;
    // never override a viewport the user has already panned or zoomed.
    // A drag can end outside the SVG; clear the start point anyway.
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    const resizeObserver = new ResizeObserver(() => {
      updateViewport();
      if (!layout || !zoomBehavior || userAdjusted) return;
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => fitWhole());
    });
    resizeObserver.observe(svgEl);
    zoomReady = true;

    return () => {
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      resizeObserver.disconnect();
      cancelAnimationFrame(resizeFrame);
      selection.on(".zoom", null);
      zoomBehavior = null;
      zoomReady = false;
    };
  });

  function constrainedTransform(current: ZoomTransform): ZoomTransform {
    if (!cameraBounds) return current;
    const next = clampCameraToBounds(current, viewportSize, cameraBounds);
    if (next.x === current.x && next.y === current.y && next.k === current.k) return current;
    return zoomIdentity.translate(next.x, next.y).scale(next.k);
  }

  /** Apply one camera transform after enforcing the expanded-node bounds. */
  function applyCamera(next: ZoomTransform): void {
    if (!svgEl || !zoomBehavior) return;
    select(svgEl).call(zoomBehavior.transform, constrainedTransform(next));
  }

  /** Fit the whole graph, or cycle related/direct-neighbour views when selected. */
  export function fit(): void {
    if (!svgEl || !layout || !zoomBehavior) return;
    if (layout.nodes.length === 0) {
      select(svgEl).call(zoomBehavior.transform, zoomIdentity);
      return;
    }

    const width = svgEl.clientWidth || 800;
    const height = svgEl.clientHeight || 500;
    if (width <= 0 || height <= 0) return;

    const selected = selectedId && layout.nodes.some((node) => node.id === selectedId);
    if (!selected) {
      fitWhole();
      return;
    }

    if (fitCycle.id !== selectedId) fitCycle = { id: selectedId, stage: 1 };
    const ids = new Set<string>();
    if (fitCycle.stage === 1) {
      for (const id of related?.nodes ?? []) ids.add(id);
    } else {
      ids.add(selectedId);
      for (const edge of displayData.edges) {
        if (edge.source === selectedId) ids.add(edge.target);
        if (edge.target === selectedId) ids.add(edge.source);
      }
    }
    const nodes = layout.nodes.filter((node) => ids.has(node.id));
    fitNodes(nodes.length > 0 ? nodes : layout.nodes);
    fitCycle = { id: selectedId, stage: fitCycle.stage === 1 ? 2 : 1 };
  }

  /** Pan the camera by screen pixels without changing scale. */
  export function panScreen(dx: number, dy: number): void {
    if (!svgEl || !zoomBehavior) return;
    const current = zoomTransform(svgEl);
    userAdjusted = true;
    const next = panBy(current, dx, dy);
    applyCamera(zoomIdentity.translate(next.x, next.y).scale(next.k));
  }

  /** Linear zoom around the viewport center. */
  export function zoomBy(factor: number): void {
    if (!svgEl || !zoomBehavior) return;
    const current = zoomTransform(svgEl);
    const anchor = {
      x: (svgEl.clientWidth || 800) / 2,
      y: (svgEl.clientHeight || 500) / 2,
    };
    userAdjusted = true;
    const next = zoomAt(current, factor, anchor);
    applyCamera(zoomIdentity.translate(next.x, next.y).scale(next.k));
  }

  /** Center one node without changing scale. */
  export function focusNode(id: string): void {
    if (!svgEl || !layout || !zoomBehavior) return;
    const node = layout.nodes.find((candidate) => candidate.id === id);
    if (!node) return;
    const current = zoomTransform(svgEl);
    const next = centerOnNode(
      node,
      { width: svgEl.clientWidth || 800, height: svgEl.clientHeight || 500 },
      current.k,
    );
    userAdjusted = true;
    applyCamera(zoomIdentity.translate(next.x, next.y).scale(next.k));
  }

  function fitWhole(): void {
    if (!layout) return;
    fitNodes(layout.nodes);
  }

  function fitNodes(nodes: Array<{ x: number; y: number; width: number; height: number }>): void {
    if (!svgEl || !zoomBehavior) return;
    const bounds = boundsForNodes(nodes);
    if (!bounds) return;
    const width = svgEl.clientWidth || 800;
    const height = svgEl.clientHeight || 500;
    const next = fitRect(bounds, { width, height });
    userAdjusted = false;
    applyCamera(zoomIdentity.translate(next.x, next.y).scale(next.k));
  }

  function onEdgeClick(event: MouseEvent, edge: { id: string; source: string; target: string }): void {
    event.preventDefault();
    event.stopPropagation();
    if (!svgEl) return;
    if (dragged) {
      dragged = false;
      return;
    }
    const activation = clickEdge(selectedEdgeId, edge.id);
    selectedEdgeId = activation.selectedEdgeId;

    // First click only activates the edge. Re-clicking the already active edge
    // keeps the original reveal behavior: centre a missing endpoint without
    // changing the zoom level.
    if (!activation.reveal) return;
    const source = layout?.nodes.find((node) => node.id === edge.source);
    const target = layout?.nodes.find((node) => node.id === edge.target);
    if (!source || !target) return;
    const viewport = {
      width: svgEl.clientWidth || 800,
      height: svgEl.clientHeight || 500,
    };
    const reveal = edgeRevealTarget(source, target, zoomTransform(svgEl), viewport);
    if (!reveal) return;
    const focusId = revealedEndpoint(edge, reveal);
    const focus = nodeById.get(focusId);
    if (!focus) return;
    focusNode(focusId);
    onselect(focus);
  }

  function edgeAtPointer(event: MouseEvent): ReturnType<typeof nearestEdge> {
    if (!svgEl) return null;
    const [x, y] = pointer(event, svgEl);
    const current = zoomTransform(svgEl);
    const [graphX, graphY] = current.invert([x, y]);
    return nearestEdge(
      visibleEdges,
      { x: graphX, y: graphY },
      14 / Math.max(current.k, 0.08),
    );
  }

  /** Return a full-graph, unzoomed SVG snapshot for copy or download. */
  export function snapshotSvg(): SVGSVGElement | null {
    if (!layout) return null;
    const markup = renderGraphLayoutSvg(displayData, layout, {
      project: projectName,
      selection: related,
      selectedId,
      selectedEdgeId,
      nodeHtml: nodeRender
        ? (node) => nodeRender(buildNodeRenderContext(node, displayData, projectName))
        : undefined,
      includeStyle: false,
    });
    const parsed = new DOMParser().parseFromString(markup, "image/svg+xml");
    const root = parsed.documentElement;
    return root?.nodeName.toLowerCase() === "svg" ? (root as unknown as SVGSVGElement) : null;
  }

  function isPannableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return !target.closest(
      ".code-graph-node, .code-graph-edge, .code-graph-folder-toggle, .code-graph-folder-label, .code-graph-folder-count, [role='button'], button, a, input, textarea, select",
    );
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.pointerType === "mouse") {
      if (event.button === 1) {
        pointerStart = { x: event.clientX, y: event.clientY };
        dragged = false;
        return;
      }
      if (event.button !== 0 || !isPannableTarget(event.target)) return;
    }
    pointerStart = { x: event.clientX, y: event.clientY };
    dragged = false;
  }

  function onPointerMove(event: PointerEvent): void {
    if (!pointerStart) return;
    if (Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 4) {
      dragged = true;
    }
  }

  function onPointerUp(): void {
    pointerStart = null;
    // d3 suppresses the click after a real drag. Clear the marker after the
    // click phase so the next keyboard activation is not swallowed.
    requestAnimationFrame(() => {
      dragged = false;
    });
  }

  function activateNode(node: GraphViewNode): void {
    if (dragged) {
      dragged = false;
      return;
    }
    selectedEdgeId = "";
    onselect(node);
  }

  function nodeAtPointer(event: MouseEvent): GraphViewNode | null {
    if (!svgEl || !cardLod) return null;
    const [x, y] = pointer(event, svgEl);
    const current = zoomTransform(svgEl);
    const [graphX, graphY] = current.invert([x, y]);
    const hit = nearestNode(
      lodNodes,
      { x: graphX, y: graphY },
      14 / Math.max(current.k, 0.08),
    );
    return hit ? nodeById.get(hit.id) ?? null : null;
  }

  function onBackgroundClick(event: MouseEvent): void {
    const target = event.target;
    if (target instanceof Element && target.closest(".code-graph-node")) return;
    if (cardLod) {
      const node = nodeAtPointer(event);
      if (node) {
        activateNode(node);
        return;
      }
    }
    if (dragged) {
      dragged = false;
      return;
    }
    const edge = edgeAtPointer(event);
    if (edge) {
      onEdgeClick(event, edge);
      return;
    }
    selectedEdgeId = "";
    onclear?.();
  }


</script>

<div class="graph-board">
  {#if canvasMode}
    <CanvasEdgeLayer
      edges={edgePartition.batch}
      {transform}
      dimmed={Boolean(related)}
    />
  {/if}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <svg
    bind:this={svgEl}
    class:has-search-hits={searchHits.size > 0}
    class:has-selection={hasSelection}
    class="graph-svg code-graph-view"
    class:is-focus-only={viewMode === "unlock" && focusArmed}
    class:is-locked={viewMode === "lock"}
    class:is-file-level={displayData.fileLevel}
    role="group"
    aria-label={`Call graph for ${graphTitle}: ${displayData.nodes.length} nodes, ${displayData.edges.length} edges`}
    preserveAspectRatio="xMidYMid meet"
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    onpointercancel={onPointerUp}
    onclick={onBackgroundClick}
  >
    <title>Call graph for {graphTitle}</title>
    <defs>
      <marker
        id={markerId}
        markerWidth="11"
        markerHeight="11"
        refX="10"
        refY="5.5"
        orient="auto-start-reverse"
        markerUnits="userSpaceOnUse"
      >
        <path class="orchgraph-arrow" d="M0,0 L11,5.5 L0,11 z" />
      </marker>
      <marker
        id={`${markerId}-selected`}
        markerWidth="11"
        markerHeight="11"
        refX="10"
        refY="5.5"
        orient="auto-start-reverse"
        markerUnits="userSpaceOnUse"
      >
        <path class="orchgraph-arrow is-selected" d="M0,0 L11,5.5 L0,11 z" />
      </marker>
      <marker
        id={`${markerId}-direct`}
        markerWidth="11"
        markerHeight="11"
        refX="10"
        refY="5.5"
        orient="auto-start-reverse"
        markerUnits="userSpaceOnUse"
      >
        <path class="orchgraph-arrow is-direct" d="M0,0 L11,5.5 L0,11 z" />
      </marker>
      <marker
        id={`${markerId}-dot`}
        markerWidth="8"
        markerHeight="8"
        refX="4"
        refY="4"
        orient="auto"
        markerUnits="userSpaceOnUse"
      >
        <circle class="orchgraph-edge-dot" cx="4" cy="4" r="3" />
      </marker>
    </defs>

    {#if layout}
      <g class="graph-viewport" transform={transform.toString()}>
        {#if visibleFolders.length > 0}
          <g class="orchgraph-folders code-graph-folders">
            {#each visibleFolders as folder (folder.id)}
              {@const folderNode = nodeById.get(folder.id)}
              <g class="code-graph-folder" data-folder-id={folder.id} data-depth={folder.depth}>
                <rect
                  class="code-graph-folder-box"
                  x={folder.x}
                  y={folder.y}
                  width={folder.width}
                  height={folder.height}
                  rx="14"
                  aria-hidden="true"
                />
                <text
                  class="code-graph-folder-label"
                  x={folder.x + 14}
                  y={folder.y + 23}
                  aria-hidden="true"
                >{folderNode?.name ?? folder.id}</text>
                {#if folderNode?.symbolCount}
                  <text
                    class="code-graph-folder-count"
                    x={folder.x + folder.width - 34}
                    y={folder.y + 23}
                    text-anchor="end"
                    aria-hidden="true"
                  >{folderNode.symbolCount}</text>
                {/if}
                {#if oncollapse}
                  {@const expanded = !collapsedFolders.includes(folder.id)}
                  <g
                    class="code-graph-folder-toggle"
                    role="button"
                    tabindex="0"
                    aria-label={`${expanded ? "Collapse" : "Expand"} ${folderNode?.name ?? folder.id}`}
                    onclick={(event) => {
                      event.stopPropagation();
                      oncollapse(folder.id);
                    }}
                    onkeydown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        event.stopPropagation();
                        oncollapse(folder.id);
                      }
                    }}
                  >
                    <rect
                      class="code-graph-folder-toggle-box"
                      x={folder.x + folder.width - 27}
                      y={folder.y + 8}
                      width="18"
                      height="18"
                      rx="5"
                    />
                    <text
                      class="code-graph-folder-toggle-text"
                      x={folder.x + folder.width - 18}
                      y={folder.y + 21}
                      text-anchor="middle"
                    >{expanded ? "−" : "+"}</text>
                  </g>
                {/if}
              </g>
            {/each}
          </g>
        {/if}

        <EdgeLayer
          edges={edgePartition.individual}
          batchEdges={edgePartition.batch}
          {canvasMode}
          {edgeById}
          selection={related}
          {selectedEdgeId}
          {markerId}
        />

        {#if nodeRender}
          <g class="orchgraph-nodes code-graph-nodes">
            {#each visibleCards as { positioned, node } (node.id)}
              {@const selected = selectedId === node.id}
              {@const hit = searchHits.has(node.id)}
              {@const relation = related ? nodeRelation(node.id, related) : null}
              {@const directRole = relation === "direct" ? related?.directRoles.get(node.id) : undefined}
              <g
                class={`orchgraph-node code-graph-node kind-${kindClass(node.label)}${selected ? " is-selected" : ""}${hit ? " is-search-hit" : ""}${related ? ` ${nodeRelationshipClass(node, related)}` : ""}`}
                data-node-id={node.id}
                data-kind={node.label}
                data-related={related ? related.nodes.has(node.id) : undefined}
                data-relation={relation ?? undefined}
                data-hop={relation === "active" ? 0 : relation === "direct" ? 1 : relation === "path" ? 2 : undefined}
                data-role={directRole}
                role="button"
                tabindex="0"
                aria-pressed={selected}
                aria-label={`${node.name}, ${node.label}, ${node.qualifiedName}`}
                onclick={(event) => {
                  event.stopPropagation();
                  activateNode(node);
                }}
                ondblclick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onjump?.(node);
                }}
                onkeydown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onselect(node);
                  }
                }}
              >
                <title>{node.name} — {node.qualifiedName}</title>
                {#if selected}
                  <rect
                    class="orchgraph-node-glow code-graph-node-glow"
                    x={positioned.x}
                    y={positioned.y}
                    width={positioned.width}
                    height={positioned.height}
                    rx="10"
                    aria-hidden="true"
                  />
                {/if}
                <rect
                  class="code-graph-node-card"
                  x={positioned.x}
                  y={positioned.y}
                  width={positioned.width}
                  height={positioned.height}
                  rx="10"
                />
                <foreignObject
                  class="code-graph-node-foreign"
                  x={positioned.x}
                  y={positioned.y}
                  width={positioned.width}
                  height={positioned.height}
                >
                  <div xmlns="http://www.w3.org/1999/xhtml" class="code-graph-node-html">
                    {@html nodeRender(buildNodeRenderContext(node, displayData, projectName))}
                  </div>
                </foreignObject>
              </g>
            {/each}
          </g>
        {:else if cardLod}
          <NodeLodLayer nodes={lodNodes} selection={related} {searchHits} />
        {:else}
          <foreignObject
            class="code-graph-node-layer-foreign"
            x="0"
            y="0"
            width={layout.width}
            height={layout.height}
          >
            <NodeCardLayer
              cards={visibleCards}
              selection={related}
              {selectedId}
              {searchHits}
              project={projectName}
              metric={overlay}
              {metrics}
              onactivate={activateNode}
              onjump={(node) => onjump?.(node)}
            />
          </foreignObject>
        {/if}
        <MetricLayer nodes={metricNodes} {metrics} metric={overlay} />
      </g>
    {/if}
  </svg>

  {#if overlay !== "none"}
    <div class="graph-metric-legend" aria-live="polite">
      <strong>{metricLabel(overlay)}</strong>
      <span>{overlay === "traffic"
        ? "ring width = callers + callees"
        : overlay === "fragility"
          ? "solid = stable · dashed = unstable"
          : overlay === "balance"
            ? "thin = balanced · long dash = deep · dotted = flat"
            : "dashed = cycle · dotted = dead candidate"}</span>
    </div>
  {/if}

  {#if layoutError}
    <p class="graph-overlay error compact">Layout failed: {layoutError}</p>
  {:else if !layout}
    <p class="graph-overlay">Laying out graph…</p>
  {:else if layout.nodes.length === 0}
    <p class="graph-overlay">No nodes in this neighborhood.</p>
  {/if}
</div>
