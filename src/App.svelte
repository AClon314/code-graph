<script lang="ts">
  import { onMount, tick } from "svelte";
  import { createGraphUiState } from "./lib/state/code-graph";
  import type { GraphUiState } from "./lib/state/code-graph";

  import GraphView from "./lib/components/GraphView.svelte";
  import OrchgraphView from "./lib/components/OrchgraphView.svelte";
  import MdJsonPanel from "./lib/components/workspace/MdJsonPanel.svelte";
  import GraphFooter from "./lib/components/workspace/GraphFooter.svelte";
  import OperationBar from "./lib/components/workspace/OperationBar.svelte";
  import SearchBar from "./lib/components/workspace/SearchBar.svelte";
  import SetupPanel from "./lib/components/workspace/SetupPanel.svelte";
  import { CbmHttpSource } from "./lib/graph/cbm-http";
  import {
    DEFAULT_CBM_BASE_URL,
    discoverCbmEndpoint,
    formatCbmEndpointError,
  } from "./lib/cbm-endpoint";
  import { ComputedSource } from "./lib/graph/computed";
  import { repositorySource } from "./lib/graph/repository-source";
  import {
    projectGraph,
    type GraphGranularity,
    type GraphTreeBy,
  } from "./lib/graph/projection";
  import { filterGraphByLabels, nodeLabelsIn } from "./lib/graph/symbol-kind";
  import type { MetricOverlay } from "./lib/graph/metrics";
  import { createHostFetch } from "./lib/cbm-host-fetch";
  import {
    graphSearchHits,
    graphSearchResultNodes,
    stepSearchIndex,
  } from "./lib/graph/search";
  import {
    bundleFromGraph,
    loadNeighborhood,
    MAX_UNBOUNDED_NODES,
  } from "./lib/graph/neighborhood";
  import type {
    GraphSource,
    GraphViewData,
    GraphViewNode,
    SymbolBundle,
  } from "./lib/graph/types";
  import { extensionApi } from "./extension/host";
  import type { GraphBackend } from "./extension/api";
  import {
    LAYOUT_ALGORITHMS,
    SOURCE_DEFAULTS,
    type LayoutAlgorithm,
    type SourceKind,
  } from "./lib/graph/url-state";
  import { resolveShortcut } from "./lib/shortcuts";
  import { activeJumpRow, jumpToLocation } from "./lib/actions/symbol";
  import { openConfigPath } from "./lib/actions/config";
  import { applyConfigStyles } from "./lib/config-css";
  import {
    fixFor,
    type SettingsFix,
  } from "./lib/settings-fix";
  import { refForProject } from "./lib/graph/ref-project";
  import { bundleForRef } from "./lib/graph/entry";
  import { fetchRootsFor, loadProjectNames } from "./lib/graph/loaders";
  import { progressLabel } from "./lib/graph/loading";
  import { rootsOverview } from "./lib/graph/overview";
  import {
    navigationTarget,
    rememberNavigationPath,
  } from "./lib/graph/navigation";
  import { ProgressController } from "./lib/state/progress";
  import {
    loadNodeHtmlRenderer,
    type NodeHtmlRenderer,
  } from "./lib/node-renderer";
  import { errorMessage } from "./lib/errors";
  import { applySettingsFix } from "./lib/actions/fix";
  import { buildAiContext, buildRankingContext, type CopyMode } from "./lib/ai-context";
  import { copyGraphMode, copyTargetFor, createCopyFlash } from "./lib/actions/copy";
  import { writeClipboard } from "./lib/clipboard";
  import { saveToolbar } from "./lib/actions/toolbar";
  import {
    applyExtensionConfig,
    commitSetupPath,
    deleteStaleProjects as deleteStaleSetup,
  } from "./lib/actions/setup";
  import {
    applyEntryPath,
    applyGlobalPathToState,
    pathForCandidate,
    pathForGraphNode,
    resolveEntryPath,
    setPathToWorkspaceRoot,
  } from "./lib/state/symbol-path-entry";
  import type { GraphViewHandle } from "./lib/graph/view-handle";
  import { applyGraphUrlToState, syncGraphUrl } from "./lib/state/url-sync";
  import { parseGraphPath } from "./lib/graph/url-state";
  import {
    activateViewNode,
    canLock,
    isFocusPending,
    isLockPending,
    modeForPath,
    setViewMode,
    type ViewMode,
  } from "./lib/graph/view-mode";
  import {
    createUiStatePersistence,
    loadPersistedUiState,
    restoreUiState,
    snapshotUiState,
  } from "./lib/state/persisted";
  import {
    applyConfiguredView,
    configPatchForState,
  } from "./lib/state/config-persist";
  type GraphUiStateDirection = GraphUiState["current"]["view"]["direction"];
  const computedSource = new ComputedSource();
  // One repository-map response powers every focus BFS for the current project.
  let repositoryGraph: GraphViewData | null = null;
  let repositoryProject = "";

  // All low-frequency UI state is one JSON-safe object. Zoom/pan gesture state
  // stays inside GraphView so it never churns this object.
  const codeGraph = $state(
    createGraphUiState({
      runtime: extensionApi.runtime,
      source: "computed",
      project: "demo",
      entry: "",
    }),
  );

  // Expose the low-frequency snapshot in every host's devtools:
  // copy(JSON.stringify(codeGraph)). Gesture state remains inside GraphView.
  if (typeof window !== "undefined") {
    (window as unknown as { codeGraph: typeof codeGraph }).codeGraph = codeGraph;
  }
  let requestId = 0;
  let graphRequestId = 0;
  let detailRequestId = 0;
  let graphAbort: AbortController | null = null;
  let detailAbort: AbortController | null = null;
  /**
   * Deepest W/S branch visited. A/D and direct selection replace it; W/S keeps
   * it so climbing to an ancestor and descending again returns to that branch.
   */
  let navigationPath: string[] = [];
  let graphView = $state<GraphViewHandle>();
  let nodeRender = $state<NodeHtmlRenderer | null>(null);
  /** Raw graph used when switching flat/file tree projections. */
  let symbolGraphSource = $state.raw<GraphViewData | null>(null);
  let searchCursor = $state(-1);
  let focusEpoch = $state(0);
  let copyFlash = $state(0);
  let fixBusy = $state(false);
  /** Held arrow keys drive a requestAnimationFrame pan loop. */
  const heldPanKeys = new Set<string>();
  let panFrame = 0;
  let panLast = 0;
  const heldZoomKeys = new Set<"in" | "out">();
  let zoomFrame = 0;
  let zoomLast = 0;
  const copyFlashController = createCopyFlash(() => (copyFlash += 1));
  const progress = new ProgressController(codeGraph.current.load);
  const persistence = createUiStatePersistence(extensionApi);
  let persistenceReady = $state(false);
  let lastConfigPatch = "";
  let configWrite = Promise.resolve();
  $effect(() => {
    if (!persistenceReady) return;
    snapshotUiState(codeGraph);
    persistence.save(codeGraph);
    const patch = configPatchForState(codeGraph);
    const serialized = JSON.stringify(patch);
    if (serialized === lastConfigPatch) return;
    lastConfigPatch = serialized;
    configWrite = configWrite
      .then(() => extensionApi.writeConfig(codeGraph.setup.configPath, patch))
      .catch((cause) => {
        console.warn("[code-graph] config write failed", cause);
      });
  });

  const selectedNode = $derived(
    codeGraph.current.graph?.nodes.find((node) => node.id === codeGraph.current.selection.id) ?? codeGraph.current.selection.node,
  );

  const selectionBundle = $derived(
    codeGraph.current.graph && selectedNode ? bundleFromGraph(codeGraph.current.graph, selectedNode.id) ?? null : null,
  );
  const activeNode = $derived(selectedNode ?? codeGraph.current.selection.node);
  const aiContext = $derived(
    activeNode
      ? buildAiContext(
          codeGraph.current.detail.symbol ?? selectionBundle,
          activeNode,
          codeGraph.setup.workspaceRoot,
          codeGraph.setup.project,
        )
      : buildRankingContext(
          codeGraph.current.graph,
          codeGraph.setup.workspaceRoot,
          codeGraph.setup.project,
          {
            overlay: codeGraph.current.view.overlay,
            page: codeGraph.current.ui.mdPage,
            pageSize: codeGraph.current.ui.mdPageSize,
          },
        ),
  );
  const copyTarget = $derived(copyTargetFor(
    codeGraph.current.graph,
    activeNode,
    selectionBundle,
    codeGraph.setup.workspaceRoot,
    codeGraph.setup.project,
    {
      overlay: codeGraph.current.view.overlay,
      page: codeGraph.current.ui.mdPage,
      pageSize: codeGraph.current.ui.mdPageSize,
    },
  ));

  const lockAvailable = $derived(
    codeGraph.current.view.mode === "lock" ||
      canLock(codeGraph.current.view, codeGraph.current.selection.id),
  );
  const searchHits = $derived(graphSearchHits(codeGraph.current.graph, codeGraph.current.ui.search));
  const searchResults = $derived(graphSearchResultNodes(codeGraph.current.graph, searchHits));
  const searchCurrent = $derived(
    searchCursor >= 0 && searchCursor < searchResults.length ? searchCursor + 1 : 0,
  );
  $effect(() => {
    if (searchCursor >= searchResults.length) searchCursor = -1;
  });
  const loadStatus = $derived(
    codeGraph.current.load.progress
      ? progressLabel(codeGraph.current.load.progress)
      : "",
  );
  const layoutStatus = $derived(
    codeGraph.current.load.layout ? "Laying out graph…" : "",
  );
  const hostFetch = createHostFetch(extensionApi.fetchCbm);
  const treeByAvailable = $derived(Boolean(symbolGraphSource));
  const availableLabels = $derived(nodeLabelsIn(symbolGraphSource));

  function setLoadedGraph(raw: GraphViewData): void {
    symbolGraphSource = raw;
    reproject();
  }

  function clearLoadedGraph(): void {
    symbolGraphSource = null;
    codeGraph.current.graph = null;
  }

  function currentSource(): GraphSource {
    return codeGraph.setup.source === "computed"
      ? computedSource
      : new CbmHttpSource({
          baseUrl: codeGraph.setup.cbmBaseUrl,
          project: codeGraph.setup.project,
          fetchImpl: codeGraph.setup.runtime === "webview" ? hostFetch : undefined,
        });
  }

  function clearRepositoryCache(): void {
    repositoryGraph = null;
    repositoryProject = "";
  }

  function rememberRepository(project: string, repository: GraphViewData): void {
    repositoryGraph = repository;
    repositoryProject = project;
  }

  /**
   * Prefer the one-shot repository map over per-symbol `/api/symbol` calls.
   * The fallback keeps computed sources and a failed map on the old path.
   */
  async function neighborhoodSource(
    source: GraphSource,
    root: string,
    signal?: AbortSignal,
  ): Promise<GraphSource> {
    if (!source.repository) return source;
    const project = codeGraph.setup.project;
    const cached = repositoryGraph && repositoryProject === project
      ? repositorySource(repositoryGraph)
      : null;
    if (cached?.has(root)) return cached;
    try {
      const repository = await source.repository(project, { signal });
      if (signal?.aborted) throw abortError();
      if (repository.nodes.length > 0) {
        rememberRepository(project, repository);
        const local = repositorySource(repository);
        if (local.has(root)) return local;
        console.warn(`[code-graph] repository map has no root ${root}; using symbol BFS`);
      }
    } catch (cause) {
      if (signal?.aborted) throw cause;
      console.warn("[code-graph] repository neighborhood unavailable", cause);
    }
    return source;
  }

  async function openFix(fix: SettingsFix | null): Promise<void> {
    if (!fix || fixBusy) return;
    if (fix.action === "config") {
      openConfigFile(codeGraph.setup.configPath);
      return;
    }
    const restart = fix.action === "restart-cbm";
    fixBusy = true;
    if (restart) codeGraph.current.status.action = "Restarting cbm-http…";
    try {
      const reload = await applySettingsFix(fix, extensionApi, codeGraph.current.status);
      if (reload) {
        codeGraph.current.status.action = "cbm-http restarted";
        await reloadGraph();
      } else if (restart) {
        codeGraph.current.status.action = "Restart failed";
      }
    } finally {
      fixBusy = false;
    }
  }

  function abortError(): Error {
    const error = new Error("graph load aborted");
    error.name = "AbortError";
    return error;
  }

  function beginGraphSignal(): AbortSignal {
    graphAbort?.abort();
    graphAbort = new AbortController();
    return graphAbort.signal;
  }

  async function load(): Promise<void> {
    if (repositoryProject && repositoryProject !== codeGraph.setup.project) {
      clearRepositoryCache();
    }
    const id = ++requestId;
    const signal = beginGraphSignal();
    progress.stop();
    codeGraph.current.load.symbol = true;
    codeGraph.current.status.error = "";
    codeGraph.current.status.errorFix = null;
    codeGraph.current.status.graphFix = null;
    codeGraph.current.detail.error = "";
    codeGraph.current.detail.loading = false;
    detailRequestId += 1;
    codeGraph.current.status.jump = "";
    codeGraph.current.status.jumpError = "";
    codeGraph.current.status.copy = "";
    codeGraph.current.status.copyError = "";
    codeGraph.current.status.export = "";

    if (codeGraph.setup.source === "cbm" && !(await ensureCbmEndpoint())) {
      codeGraph.current.load.symbol = false;
      codeGraph.current.detail.symbol = null;
      clearLoadedGraph();
      codeGraph.current.load.graph = false;
      codeGraph.current.status.graphError = "";
      codeGraph.setup.roots = [];
      syncGraphUrl(codeGraph);
      return;
    }
    void loadProjects();
    codeGraph.setup.refProject = codeGraph.setup.project;

    const entry = codeGraph.setup.entry.trim();
    if (!entry) {
      codeGraph.current.load.symbol = false;
      codeGraph.current.detail.symbol = null;
      codeGraph.current.status.error = "";
      codeGraph.current.status.errorFix = null;
      await loadOverview(id, signal);
      syncGraphUrl(codeGraph);
      return;
    }

    void loadRoots();

    progress.begin("Loading symbol", null);
    const source = currentSource();
    const symbolResult = await source.symbol(
      codeGraph.setup.project,
      codeGraph.setup.entry,
      { signal },
    ).then(
      (value) => ({ status: "fulfilled" as const, value }),
      (reason: unknown) => ({ status: "rejected" as const, reason }),
    );
    if (signal.aborted || id !== requestId) return;

    const problems: string[] = [];

    if (symbolResult.status === "fulfilled") {
      codeGraph.current.detail.symbol = symbolResult.value;
      codeGraph.current.selection.id = codeGraph.current.detail.symbol.node.qualifiedName;
      codeGraph.current.selection.node = null;
      navigationPath = [codeGraph.current.selection.id];
    } else {
      codeGraph.current.detail.symbol = null;
      codeGraph.current.selection.id = "";
      codeGraph.current.selection.node = null;
      navigationPath = [];
      problems.push(`symbol: ${errorMessage(symbolResult.reason)}`);
      codeGraph.current.status.errorFix = fixFor(symbolResult.reason, codeGraph.setup.backend);
    }

    codeGraph.current.load.symbol = false;
    codeGraph.current.status.error = problems.join("\n");

    if (symbolResult.status === "fulfilled") {
      await loadGraph(source, codeGraph.setup.entry, id, symbolResult.value, signal);
    } else {
      progress.stop();
      graphRequestId += 1;
      codeGraph.current.load.graph = false;
      clearLoadedGraph();
      codeGraph.current.status.graphError = "";
    }
    syncGraphUrl(codeGraph);
  }

  async function loadOverview(request: number, signal?: AbortSignal): Promise<void> {
    const id = ++graphRequestId;
    if (codeGraph.current.view.granularity !== "file") setPathToWorkspaceRoot(codeGraph);
    codeGraph.current.load.graph = true;
    codeGraph.current.status.graphError = "";
    codeGraph.current.status.graphFix = null;
    codeGraph.current.status.error = "";
    codeGraph.current.status.errorFix = null;
    clearLoadedGraph();
    codeGraph.current.selection.id = "";
    codeGraph.current.selection.node = null;
    navigationPath = [];
    progress.begin("Loading repository", null);
    try {
      const source = currentSource();
      let repository: GraphViewData | null = null;
      if (source.repository) {
        try {
          repository = await source.repository(codeGraph.setup.project, { signal });
        } catch (cause) {
          if (signal?.aborted) return;
          console.warn("[code-graph] repository map unavailable", cause);
        }
      }
      if (signal?.aborted || id !== graphRequestId || request !== requestId) return;
      if (repository && repository.nodes.length > 0) {
        rememberRepository(codeGraph.setup.project, repository);
        setLoadedGraph(repository);
        return;
      }
      await loadRoots();
      if (signal?.aborted || id !== graphRequestId || request !== requestId) return;
      const roots = codeGraph.setup.roots;
      if (roots.length === 0) {
        codeGraph.current.status.graphError =
          codeGraph.setup.source === "cbm"
            ? "No entry roots found for this project."
            : "No entry roots configured for this source.";
        clearLoadedGraph();
        return;
      }
      setLoadedGraph(rootsOverview(roots));
    } finally {
      if (id === graphRequestId) {
        codeGraph.current.load.graph = false;
        progress.stop();
      }
    }
  }

  async function loadRoots(): Promise<void> {
    codeGraph.setup.loading.roots = true;
    try {
      codeGraph.setup.roots = await fetchRootsFor(
        codeGraph.setup.source,
        codeGraph.setup.cbmBaseUrl,
        codeGraph.setup.project,
        codeGraph.setup.runtime === "webview" ? hostFetch : undefined,
      );
    } catch (cause) {
      console.warn("[code-graph] could not load root entries", cause);
      codeGraph.setup.roots = [];
    } finally {
      codeGraph.setup.loading.roots = false;
    }
  }

  async function loadProjects(autoSelect = false): Promise<void> {
    await loadProjectNames(codeGraph, (request) => extensionApi.fetchCbm(request), autoSelect);
  }

  async function ensureCbmEndpoint(): Promise<boolean> {
    // Browser web uses Vite's same-origin /api proxy; there is no node-side
    // port discovery to run there.
    if (codeGraph.setup.runtime === "webview" || codeGraph.setup.runtime === "browser") return true;
    try {
      const result = await discoverCbmEndpoint({
        candidates: [codeGraph.setup.cbmBaseUrl, DEFAULT_CBM_BASE_URL],
      });
      codeGraph.setup.cbmBaseUrl = result.baseUrl;
      return true;
    } catch (cause) {
      console.error("[code-graph] cbm endpoint discovery failed", cause);
      codeGraph.current.status.error = formatCbmEndpointError(cause);
      codeGraph.current.status.errorFix = fixFor(cause, codeGraph.setup.backend);
      return false;
    }
  }

  async function loadGraph(
    source: GraphSource,
    root: string,
    request: number,
    rootBundle?: SymbolBundle,
    signal?: AbortSignal,
  ): Promise<void> {
    const id = ++graphRequestId;
    codeGraph.current.load.graph = true;
    codeGraph.current.status.graphError = "";
    codeGraph.current.status.graphFix = null;
    clearLoadedGraph();
    progress.begin("Loading graph", null);

    try {
      const key = progress.key(codeGraph.setup.project, root, codeGraph.current.view.depth, codeGraph.current.view.direction);
      const localSource = await neighborhoodSource(source, root, signal);
      const next = await loadNeighborhood(localSource, codeGraph.setup.project, root, {
        depth: codeGraph.current.view.depth,
        direction: codeGraph.current.view.direction,
        maxNodes: codeGraph.current.view.depth === null ? MAX_UNBOUNDED_NODES : undefined,
        rootBundle,
        knownTotal: progress.knownTotal(key),
        onProgress: (update) => progress.update(update, key),
        signal,
      });
      if (signal?.aborted || id !== graphRequestId || request !== requestId) return;
      setLoadedGraph(next);
      if (!next.nodes.some((node) => node.id === codeGraph.current.selection.id)) {
        const rootNode = next.nodes[0];
        codeGraph.current.selection.id = rootNode?.id ?? next.root;
        codeGraph.current.selection.node = null;
        navigationPath = codeGraph.current.selection.id
          ? [codeGraph.current.selection.id]
          : [];
      }
      const chosen = next.nodes.find((node) => node.id === codeGraph.current.selection.id) ?? next.nodes[0];
      if (chosen) codeGraph.setup.path = pathForCandidate(chosen, codeGraph.setup.workspaceRoot, codeGraph.setup.project);
    } catch (cause) {
      if (signal?.aborted || id !== graphRequestId || request !== requestId) return;
      codeGraph.current.status.graphError = errorMessage(cause);
      codeGraph.current.status.graphFix = fixFor(cause, codeGraph.setup.backend);
      console.error("[code-graph] graph load failed", cause);
    } finally {
      if (id === graphRequestId) {
        codeGraph.current.load.graph = false;
        progress.stop();
      }
    }
  }

  interface ReloadGraphOptions {
    /** Lock enters with the anchor's complete calls graph. */
    unbounded?: boolean;
    root?: string;
    direction?: GraphUiStateDirection;
    /** Drop the cached repository map (manual reload). */
    refreshRepository?: boolean;
  }

  async function reloadGraph(
    reuseRootBundle = false,
    options: ReloadGraphOptions = {},
  ): Promise<void> {
    const root = options.root ?? codeGraph.setup.entry;
    if (!root.trim()) {
      await loadOverview(requestId, beginGraphSignal());
      return;
    }
    if (options.refreshRepository) clearRepositoryCache();
    const signal = beginGraphSignal();
    const depth = options.unbounded ? null : codeGraph.current.view.depth;
    const direction = options.direction ?? codeGraph.current.view.direction;
    const id = ++graphRequestId;
    codeGraph.current.load.graph = true;
    codeGraph.current.status.graphError = "";
    codeGraph.current.status.graphFix = null;
    codeGraph.current.status.export = "";
    progress.begin("Loading graph", null);

    try {
      const source = currentSource();
      const currentGraph = symbolGraphSource ?? codeGraph.current.graph;
      const rootBundle =
        bundleForRef(codeGraph.current.detail.symbol, root) ??
        (currentGraph ? bundleFromGraph(currentGraph, root) : undefined) ??
        (reuseRootBundle && currentGraph?.root
          ? bundleFromGraph(currentGraph, codeGraph.current.selection.id)
          : undefined);
      const key = progress.key(codeGraph.setup.project, root, depth, direction);
      const localSource = await neighborhoodSource(source, root, signal);
      const next = await loadNeighborhood(localSource, codeGraph.setup.project, root, {
        depth,
        direction,
        maxNodes: depth === null ? MAX_UNBOUNDED_NODES : undefined,
        rootBundle,
        knownTotal: progress.knownTotal(key),
        onProgress: (update) => progress.update(update, key),
        signal,
      });
      if (signal.aborted || id !== graphRequestId) return;
      setLoadedGraph(next);
      if (!next.nodes.some((node) => node.id === codeGraph.current.selection.id)) {
        const rootNode = next.nodes[0];
        codeGraph.current.selection.id = rootNode?.id ?? next.root;
        codeGraph.current.selection.node = null;
        navigationPath = codeGraph.current.selection.id
          ? [codeGraph.current.selection.id]
          : [];
      }
      const chosen = next.nodes.find((node) => node.id === codeGraph.current.selection.id) ?? next.nodes[0];
      if (chosen) codeGraph.setup.path = pathForCandidate(chosen, codeGraph.setup.workspaceRoot, codeGraph.setup.project);
    } catch (cause) {
      if (signal.aborted || id !== graphRequestId) return;
      clearLoadedGraph();
      codeGraph.current.status.graphError = errorMessage(cause);
      codeGraph.current.status.graphFix = fixFor(cause, codeGraph.setup.backend);
      console.error("[code-graph] graph load failed", cause);
    } finally {
      if (id === graphRequestId) {
        codeGraph.current.load.graph = false;
        progress.stop();
      }
    }
  }

  onMount(() => {
    let disposed = false;

    void (async () => {
      const stored = await loadPersistedUiState(extensionApi);
      try {
        const config = await extensionApi.getConfig();
        if (disposed) return;
        codeGraph.setup.runtime = extensionApi.runtime;
        applyExtensionConfig(codeGraph, config);
        if (stored) restoreUiState(codeGraph, stored);
        applyConfiguredView(codeGraph, config.config);
        if (config.config.labels?.hide !== undefined) {
          codeGraph.current.view.hiddenLabels = [...config.labelFilter.hide];
        } else if (!stored) {
          codeGraph.current.view.hiddenLabels = [...config.labelFilter.hide];
        }
        applyConfigStyles(config.styleUrls);
        nodeRender = await loadNodeHtmlRenderer(config.nodeRendererUrl);
        if (disposed) return;
        if (config.project) codeGraph.setup.project = config.project;
        if (!stored?.path && config.symbolEntry) codeGraph.setup.entry = config.symbolEntry;
      } catch (cause) {
        console.error("[code-graph] config load failed", cause);
        codeGraph.current.status.error = formatCbmEndpointError(cause);
        codeGraph.current.status.errorFix = fixFor(cause, codeGraph.setup.backend);
        return;
      }

      if (disposed) return;
      const urlPath = typeof window === "undefined" ? null : parseGraphPath(window.location.search);
      if (codeGraph.setup.source === "cbm") {
        await loadProjects(!urlPath && !stored?.path);
      }
      if (disposed) return;
      if (stored?.path) applyGlobalPathToState(codeGraph, stored.path);
      applyGraphUrlToState(codeGraph, window.location.search);
      persistenceReady = true;
      void load();
    })();

    window.addEventListener("popstate", onPopState);
    window.addEventListener("keydown", onGlobalKeydown);
    window.addEventListener("keyup", onGlobalKeyup);
    window.addEventListener("blur", clearHeldInput);
    return () => {
      disposed = true;
      graphAbort?.abort();
      detailAbort?.abort();
      progress.stop();
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("keydown", onGlobalKeydown);
      window.removeEventListener("keyup", onGlobalKeyup);
      window.removeEventListener("blur", clearHeldInput);
      stopPanLoop();
      stopZoomLoop();
    };
  });

  function onPopState(): void {
    applyGraphUrlToState(codeGraph, window.location.search);
    void load();
  }

  async function setKind(next: SourceKind): Promise<void> {
    codeGraph.setup.source = next;
    if (next === "computed") {
      const defaults = SOURCE_DEFAULTS.computed;
      codeGraph.setup.project = defaults.project;
      codeGraph.setup.entry = defaults.symbol;
    } else {
      try {
        const config = await extensionApi.getConfig(codeGraph.setup.backend);
        codeGraph.setup.project = config.project;
        codeGraph.setup.entry = config.symbolEntry;
      } catch (cause) {
        codeGraph.current.status.error = `Backend setup failed: ${errorMessage(cause)}`;
        return;
      }
      codeGraph.setup.path = codeGraph.setup.workspaceRoot;
      await loadProjects(true);
    }
    await load();
  }

  async function setBackend(next: GraphBackend): Promise<void> {
    if (next === codeGraph.setup.backend) return;
    codeGraph.setup.backend = next;
    if (codeGraph.setup.source !== "cbm") return;
    try {
      const config = await extensionApi.getConfig(next);
      if (codeGraph.setup.runtime === "browser") {
        // The web shell has no per-backend project settings. Preserve the
        // project the user is looking at and apply the cbm/scip suffix.
        const base = codeGraph.setup.project.endsWith("-scip") ? codeGraph.setup.project.slice(0, -5) : codeGraph.setup.project;
        const nextProject = next === "scip" ? `${base}-scip` : base;
        codeGraph.setup.entry = refForProject(codeGraph.setup.entry, codeGraph.setup.refProject, nextProject);
        codeGraph.setup.refProject = nextProject;
        codeGraph.setup.project = nextProject;
      } else {
        codeGraph.setup.project = config.project;
        codeGraph.setup.entry = config.symbolEntry;
        codeGraph.setup.refProject = config.project;
      }
      codeGraph.setup.cbmBaseUrl = config.cbmBaseUrl;
      codeGraph.setup.workspaceRoot = config.workspaceRoot;
      codeGraph.setup.path = config.workspaceRoot;
      await load();
    } catch (cause) {
      codeGraph.current.status.error = `Backend switch failed: ${errorMessage(cause)}`;
    }
  }

  function openConnection(value: string): void {
    const resolved = resolveEntryPath(codeGraph, value);
    if (!resolved?.qualifiedName) {
      codeGraph.current.status.error = `No symbol matches ${value}`;
      return;
    }
    codeGraph.setup.entry = resolved.qualifiedName;
    codeGraph.setup.path = pathForCandidate(resolved, codeGraph.setup.workspaceRoot, codeGraph.setup.project);
    leaveLockForPath();
    codeGraph.current.ui.inspectorOpen = true;
    syncGraphUrl(codeGraph);
    void load();
  }

  function changeViewMode(value: string): void {
    if (value !== "full" && value !== "focus" && value !== "lock") return;
    const next = setViewMode(
      codeGraph.current.view,
      value as ViewMode,
      codeGraph.current.selection.id,
    );
    if (next === codeGraph.current.view) return;
    const enteringLock = next.mode === "lock" && codeGraph.current.view.mode !== "lock";
    codeGraph.current.view.mode = next.mode;
    codeGraph.current.view.focusArmed = next.focusArmed;
    codeGraph.current.view.lockAnchorId = next.lockAnchorId;
    if (enteringLock && next.lockAnchorId) lockGraphAt(next.lockAnchorId);
    syncGraphUrl(codeGraph);
  }

  /** Lock promises the anchor's complete calls graph, not a depth slice. */
  function lockGraphAt(anchor: string): void {
    // Do not overwrite the user's depth/direction controls: the initial lock
    // load is explicitly unbounded, while the status bar keeps its memory.
    if (codeGraph.current.graph?.repository) return;
    void reloadGraph(false, { root: anchor, unbounded: true, direction: "both" });
  }

  /** Path commits leave lock the same way URL navigation does. */
  function leaveLockForPath(): void {
    if (codeGraph.current.view.mode !== "lock") return;
    const mode = modeForPath({
      nodeExists: Boolean(codeGraph.setup.entry.trim()),
      projectExists: true,
    });
    if (!mode) return;
    codeGraph.current.view.mode = mode;
    codeGraph.current.view.focusArmed = mode === "focus";
    codeGraph.current.view.lockAnchorId = undefined;
    syncGraphUrl(codeGraph);
  }

  function resetProjectionState(): void {
    codeGraph.current.selection.id = "";
    codeGraph.current.selection.node = null;
    navigationPath = [];
    codeGraph.current.detail.symbol = null;
    codeGraph.current.detail.error = "";
    codeGraph.current.view.mode = "full";
    codeGraph.current.view.focusArmed = false;
    codeGraph.current.view.lockAnchorId = undefined;
    focusEpoch += 1;
  }

  function reproject(): void {
    if (!symbolGraphSource) return;
    const filtered = filterGraphByLabels(
      symbolGraphSource,
      new Set(codeGraph.current.view.hiddenLabels),
    );
    const projected = projectGraph(
      filtered,
      {
        granularity: codeGraph.current.view.granularity,
        treeBy: codeGraph.current.view.treeBy,
      },
      codeGraph.setup.project,
    );
    if (projected.fileLevel || projected.compound) {
      codeGraph.current.view.renderer = "d3";
    }
    codeGraph.current.graph = projected;
  }

  function changeGranularity(value: string): void {
    if (value !== "symbol" && value !== "file") return;
    if (codeGraph.current.view.granularity === value) return;
    codeGraph.current.view.granularity = value as GraphGranularity;
    resetProjectionState();
    reproject();
    if (value === "file") {
      codeGraph.current.view.renderer = "d3";
      if (symbolGraphSource?.repository) {
        codeGraph.setup.entry = "";
        codeGraph.setup.path = codeGraph.setup.project
          ? `${codeGraph.setup.project}//`
          : codeGraph.setup.workspaceRoot;
      }
    }
    syncGraphUrl(codeGraph);
  }

  function changeTreeBy(value: string): void {
    if (value !== "none" && value !== "directory") return;
    if (codeGraph.current.view.treeBy === value) return;
    codeGraph.current.view.treeBy = value as GraphTreeBy;
    resetProjectionState();
    reproject();
    if (value === "directory") {
      codeGraph.current.view.renderer = "d3";
      if (codeGraph.current.view.layout === "grid") {
        codeGraph.current.view.layout = "layered";
      }
    }
    syncGraphUrl(codeGraph);
  }

  function changeNodeLabel(kind: string, visible: boolean): void {
    const hidden = new Set(codeGraph.current.view.hiddenLabels);
    if (visible) hidden.delete(kind);
    else hidden.add(kind);
    codeGraph.current.view.hiddenLabels = [...hidden].sort();
    resetProjectionState();
    reproject();
    syncGraphUrl(codeGraph);
  }

  function toggleFolder(folderId: string): void {
    const current = codeGraph.current.view.collapsedFolders;
    codeGraph.current.view.collapsedFolders = current.includes(folderId)
      ? current.filter((id) => id !== folderId)
      : [...current, folderId];
  }

  function changeRenderer(value: string): void {
    if (value !== "d3" && value !== "orchgraph") return;
    codeGraph.current.view.renderer = value;
    syncGraphUrl(codeGraph);
  }

  function changeOverlay(value: string): void {
    if (value !== "none" && value !== "traffic" && value !== "fragility" && value !== "risk") return;
    codeGraph.current.view.overlay = value as MetricOverlay;
    codeGraph.current.ui.mdPage = 1;
  }

  function changeMdPage(value: number): void {
    codeGraph.current.ui.mdPage = Math.max(1, Math.floor(value));
  }

  function changeMdPageSize(value: number | null): void {
    codeGraph.current.ui.mdPageSize = value;
    codeGraph.current.ui.mdPage = 1;
  }

  function onDepthChange(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    if (input.validity.badInput) {
      input.value = String(codeGraph.current.view.depth ?? "");
      return;
    }
    const text = input.value.trim();
    if (!text) {
      codeGraph.current.view.depth = null;
      syncGraphUrl(codeGraph);
      void reloadGraph();
      return;
    }
    const next = Number(text);
    if (!Number.isInteger(next) || next < 1) {
      input.value = String(codeGraph.current.view.depth ?? "");
      return;
    }
    const reuseRootBundle = codeGraph.current.view.depth === null;
    codeGraph.current.view.depth = next;
    syncGraphUrl(codeGraph);
    void reloadGraph(reuseRootBundle);
  }

  function changeLayout(value: string): void {
    if (!(LAYOUT_ALGORITHMS as readonly string[]).includes(value)) return;
    codeGraph.current.view.layout = value as LayoutAlgorithm;
    syncGraphUrl(codeGraph);
  }

  function changeDirection(value: string): void {
    if (value !== "both" && value !== "callers" && value !== "callees") return;
    const reuseRootBundle = codeGraph.current.view.depth === null;
    codeGraph.current.view.direction = value;
    syncGraphUrl(codeGraph);
    void reloadGraph(reuseRootBundle);
  }

  function openConfigFile(path: string): void {
    openConfigPath(
      path,
      codeGraph.setup.runtime,
      extensionApi,
      codeGraph.current.status,
      codeGraph.setup.workspaceRoot,
    );
  }

  function clearSelection(): void {
    if (!codeGraph.current.selection.id && !codeGraph.current.selection.node) return;
    detailAbort?.abort();
    navigationPath = [];
    codeGraph.current.selection.id = "";
    codeGraph.current.selection.node = null;
    codeGraph.current.detail.symbol = null;
    codeGraph.current.detail.error = "";
    codeGraph.current.ui.inspectorOpen = false;
    syncGraphUrl(codeGraph);
  }

  async function selectGraphNode(
    node: GraphViewNode,
    options: { preservePath?: boolean } = {},
  ): Promise<void> {
    if (!options.preservePath) navigationPath = [node.id];
    const pendingLock = isLockPending(codeGraph.current.view);
    const locked = codeGraph.current.view.mode === "lock";
    codeGraph.current.selection.id = node.id;
    codeGraph.current.selection.node = node;
    // A node selected in the full repository view is a focus target, not a
    // new BFS root; keep reload on the whole repository until the path bar
    // explicitly enters a symbol.
    if ((!locked || pendingLock) && !codeGraph.current.graph?.repository) {
      codeGraph.setup.entry = node.qualifiedName || node.id;
    }
    if (!locked || pendingLock) {
      codeGraph.setup.path = pathForGraphNode(node, codeGraph.setup.workspaceRoot, codeGraph.setup.project);
    }
    if (pendingLock) {
      codeGraph.current.view.lockAnchorId = activateViewNode(codeGraph.current.view, node.id).lockAnchorId;
      lockGraphAt(node.id);
    } else if (isFocusPending(codeGraph.current.view)) {
      codeGraph.current.view.focusArmed = activateViewNode(codeGraph.current.view, node.id).focusArmed;
      focusEpoch += 1;
    }
    syncGraphUrl(codeGraph);
    if (codeGraph.current.ui.inspectorOpen) {
      await loadDetail(node);
    } else {
      codeGraph.current.detail.symbol = null;
      codeGraph.current.detail.error = "";
      codeGraph.current.detail.loading = false;
    }
  }

  async function loadDetail(node: GraphViewNode): Promise<void> {
    // File/folder cards are aggregates, not cbm symbols. The graph snapshot
    // already supplies their caller/callee bundle to the MDjson panel.
    codeGraph.current.detail.symbol = null;
    codeGraph.current.detail.error = "";
    codeGraph.current.detail.loading = false;
    if (node.kind === "file" || node.kind === "folder") {
      detailRequestId += 1;
      detailAbort?.abort();
      return;
    }
    codeGraph.current.detail.loading = true;
    codeGraph.current.status.jump = "";
    codeGraph.current.status.jumpError = "";
    codeGraph.current.status.copy = "";
    codeGraph.current.status.copyError = "";
    codeGraph.current.status.export = "";

    const id = ++detailRequestId;
    detailAbort?.abort();
    detailAbort = new AbortController();
    try {
      const bundle = await currentSource().symbol(
        codeGraph.setup.project,
        node.qualifiedName || node.id,
        { signal: detailAbort.signal },
      );
      if (detailAbort.signal.aborted || id !== detailRequestId) return;
      codeGraph.current.detail.symbol = bundle;
    } catch (cause) {
      if (detailAbort.signal.aborted || id !== detailRequestId) return;
      console.error("[code-graph] symbol detail failed", cause);
      codeGraph.current.detail.symbol = null;
      codeGraph.current.detail.error = `Could not load symbol details: ${errorMessage(cause)}`;
    } finally {
      if (id === detailRequestId) codeGraph.current.detail.loading = false;
    }
  }

  async function onEntryCommit(value: string): Promise<string | null> {
    const wasLocked = codeGraph.current.view.mode === "lock";
    const before = `${codeGraph.setup.project}\u0000${codeGraph.setup.entry}\u0000${codeGraph.setup.path}`;
    const error = await commitSetupPath(
      codeGraph,
      value,
      (request) => extensionApi.fetchCbm(request),
      async () => {
        await loadProjects();
        await load();
      },
    );
    if (error) {
      // Rejected paths keep lock and its graph; do not fall back to full.
      codeGraph.current.status.error = error;
      return error;
    }
    const after = `${codeGraph.setup.project}\u0000${codeGraph.setup.entry}\u0000${codeGraph.setup.path}`;
    if (wasLocked && before !== after) leaveLockForPath();
    return null;
  }

  function toggleSetup(): void {
    codeGraph.current.ui.setupOpen = !codeGraph.current.ui.setupOpen;
    if (codeGraph.current.ui.setupOpen) {
      if (codeGraph.setup.source === "cbm" && codeGraph.setup.projects.length === 0) {
        void loadProjects();
      }
    }
  }

  function toggleInspector(): void {
    codeGraph.current.ui.inspectorOpen = !codeGraph.current.ui.inspectorOpen;
    if (codeGraph.current.ui.inspectorOpen) {
      const node = selectedNode;
      if (
        node &&
        !codeGraph.current.detail.loading &&
        codeGraph.current.detail.symbol?.node.qualifiedName !== node.qualifiedName
      ) {
        void loadDetail(node);
      }
    }
  }

  function focusSearch(): void {
    document.querySelector<HTMLInputElement>('input[aria-label="Search graph"]')?.focus();
  }

  function hasTextSelection(): boolean {
    const selection = document.getSelection();
    return Boolean(selection && selection.rangeCount > 0 && !selection.isCollapsed);
  }

  function onGlobalKeydown(event: KeyboardEvent): void {
    const action = resolveShortcut(event, {
      setupOpen: codeGraph.current.ui.setupOpen,
      inspectorOpen: codeGraph.current.ui.inspectorOpen,
      hasSelection: Boolean(selectedNode),
      hasTextSelection: hasTextSelection(),
    });
    if (!action) return;
    event.preventDefault();

    if (isPanAction(action)) {
      heldPanKeys.add(event.key);
      // The rAF loop supplies every pixel of movement; a keydown must not add
      // an extra fixed jump before the first frame.
      startPanLoop();
      return;
    }
    const zoom = zoomDirectionFor(action);
    if (zoom) {
      heldZoomKeys.add(zoom);
      startZoomLoop();
      return;
    }

    switch (action) {
      case "search":
        void openSearch();
        break;
      case "reload":
        void reloadGraph(false, { refreshRepository: true });
        break;
      case "toggle-details":
        toggleInspector();
        break;
      case "toggle-setup":
        toggleSetup();
        break;
      case "fit":
        graphView?.fit();
        break;
      case "nav-callers":
        navigateGraph("callers");
        break;
      case "nav-callees":
        navigateGraph("callees");
        break;
      case "nav-prev-sibling":
        navigateGraph("sibling", -1);
        break;
      case "nav-next-sibling":
        navigateGraph("sibling", 1);
        break;
      case "copy-relative":
        void copyWithMode("relative");
        break;
      case "copy-mode":
        void copyWithMode(codeGraph.current.ui.copyMode);
        break;
      case "copy-relative-or-svg":
        void copyWithMode(activeJumpRow(codeGraph.current.selection.node, codeGraph.current.detail.symbol) ? "relative" : "svg");
        break;
      case "close-setup":
        codeGraph.current.ui.setupOpen = false;
        break;
      case "close-details":
        codeGraph.current.ui.inspectorOpen = false;
        break;
    }
  }

  function isPanAction(action: string): boolean {
    return (
      action === "pan-up" ||
      action === "pan-down" ||
      action === "pan-left" ||
      action === "pan-right"
    );
  }

  function zoomDirectionFor(action: string): "in" | "out" | null {
    if (action === "zoom-in") return "in";
    if (action === "zoom-out") return "out";
    return null;
  }

  function zoomDirectionForKey(key: string): "in" | "out" | null {
    if (key === "+" || key === "=") return "in";
    if (key === "-" || key === "_") return "out";
    return null;
  }

  const PAN_SPEED = 480; // screen pixels per second
  /** Pan by the currently held arrow axes, so ←+↓ moves diagonally. */
  function panHeld(distance: number): void {
    const dx =
      (heldPanKeys.has("ArrowLeft") ? distance : 0) +
      (heldPanKeys.has("ArrowRight") ? -distance : 0);
    const dy =
      (heldPanKeys.has("ArrowUp") ? distance : 0) +
      (heldPanKeys.has("ArrowDown") ? -distance : 0);
    if (dx !== 0 || dy !== 0) graphView?.panScreen?.(dx, dy);
  }

  function startPanLoop(): void {
    if (panFrame || typeof requestAnimationFrame !== "function") return;
    // The first frame only establishes the clock; it must not include the
    // keydown-to-frame delay as a one-off camera jump.
    panLast = 0;
    const tick = (now: number): void => {
      if (heldPanKeys.size === 0) {
        panFrame = 0;
        panLast = 0;
        return;
      }
      if (panLast === 0) {
        panLast = now;
        panFrame = requestAnimationFrame(tick);
        return;
      }
      // Cap a background-tab gap so returning to the tab does not teleport.
      const dt = Math.min((now - panLast) / 1000, 0.05);
      panLast = now;
      panHeld(PAN_SPEED * dt);
      panFrame = requestAnimationFrame(tick);
    };
    panFrame = requestAnimationFrame(tick);
  }

  function stopPanLoop(): void {
    if (panFrame) cancelAnimationFrame(panFrame);
    panFrame = 0;
    panLast = 0;
  }

  const ZOOM_SPEED = 1.5; // exponential zoom factor per second
  function zoomHeld(dt: number): void {
    const direction =
      (heldZoomKeys.has("in") ? 1 : 0) + (heldZoomKeys.has("out") ? -1 : 0);
    if (direction === 0) return;
    graphView?.zoomBy?.(Math.exp(direction * ZOOM_SPEED * dt));
  }

  function startZoomLoop(): void {
    if (zoomFrame || typeof requestAnimationFrame !== "function") return;
    // Match pan: the first frame only establishes the clock.
    zoomLast = 0;
    const tick = (now: number): void => {
      if (heldZoomKeys.size === 0) {
        zoomFrame = 0;
        zoomLast = 0;
        return;
      }
      if (zoomLast === 0) {
        zoomLast = now;
        zoomFrame = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min((now - zoomLast) / 1000, 0.05);
      zoomLast = now;
      zoomHeld(dt);
      zoomFrame = requestAnimationFrame(tick);
    };
    zoomFrame = requestAnimationFrame(tick);
  }

  function stopZoomLoop(): void {
    if (zoomFrame) cancelAnimationFrame(zoomFrame);
    zoomFrame = 0;
    zoomLast = 0;
  }

  function onGlobalKeyup(event: KeyboardEvent): void {
    if (event.key.startsWith("Arrow")) {
      heldPanKeys.delete(event.key);
      if (heldPanKeys.size === 0) stopPanLoop();
      return;
    }
    const zoom = zoomDirectionForKey(event.key);
    if (!zoom) return;
    heldZoomKeys.delete(zoom);
    if (heldZoomKeys.size === 0) stopZoomLoop();
  }

  function clearHeldInput(): void {
    heldPanKeys.clear();
    heldZoomKeys.clear();
    stopPanLoop();
    stopZoomLoop();
  }

  function navigateGraph(direction: "callers" | "callees" | "sibling", offset = 1): void {
    const graph = codeGraph.current.graph;
    const current = selectedNode;
    if (!graph || !current) return;
    const next = navigationTarget(graph, current.id, direction, offset, navigationPath);
    if (!next) return;
    navigationPath =
      direction === "sibling"
        ? [next.id]
        : rememberNavigationPath(navigationPath, current.id, next.id, direction);
    void selectGraphNode(next, { preservePath: true });
    graphView?.focusNode?.(next.id);
  }

  async function openSearch(): Promise<void> {
    codeGraph.current.ui.searchOpen = true;
    await tick();
    focusSearch();
  }

  function closeSearch(): void {
    codeGraph.current.ui.searchOpen = false;
    codeGraph.current.ui.search = "";
    searchCursor = -1;
  }

  function toggleSearch(): void {
    if (codeGraph.current.ui.searchOpen) closeSearch();
    else void openSearch();
  }

  function onSearchInput(value: string): void {
    codeGraph.current.ui.search = value;
    searchCursor = -1;
  }

  function stepSearch(delta: number): void {
    if (searchResults.length === 0) return;
    searchCursor = stepSearchIndex(searchCursor, searchResults.length, delta);
    const node = searchResults[searchCursor];
    if (!node) return;
    void selectGraphNode(node);
    graphView?.focusNode?.(node.id);
  }

  function onSearchKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      stepSearch(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeSearch();
    }
  }

  function jumpFromNode(node: GraphViewNode): void {
    codeGraph.current.status.copy = "";
    codeGraph.current.status.copyError = "";
    codeGraph.current.status.export = "";
    codeGraph.current.status.action = "";
    codeGraph.current.selection.id = node.id;
    codeGraph.current.selection.node = node;
    if (!codeGraph.current.graph?.repository) {
      codeGraph.setup.entry = node.qualifiedName || node.id;
    }
    codeGraph.setup.path = pathForGraphNode(node, codeGraph.setup.workspaceRoot, codeGraph.setup.project);
    syncGraphUrl(codeGraph);
    void jumpToLocation(node, codeGraph.setup.project, extensionApi, codeGraph.current.status);
  }

  async function copySelection(): Promise<boolean> {
    const text = document.getSelection()?.toString() ?? "";
    if (!text) return false;
    codeGraph.current.status.jump = "";
    codeGraph.current.status.jumpError = "";
    codeGraph.current.status.action = "";
    codeGraph.current.status.copy = "";
    codeGraph.current.status.copyError = "";
    try {
      await writeClipboard(text);
      codeGraph.current.status.copy = `Copied ${text.length} selected character${text.length === 1 ? "" : "s"}`;
      copyFlashController.success();
      return true;
    } catch (cause) {
      codeGraph.current.status.copyError = `Copy failed: ${errorMessage(cause)}`;
      return false;
    }
  }

  async function copyWithMode(mode: CopyMode): Promise<boolean> {
    codeGraph.current.status.jump = "";
    codeGraph.current.status.jumpError = "";
    codeGraph.current.status.action = "";
    return copyGraphMode({
      mode,
      aiFormat: codeGraph.current.ui.detailMode === "json" ? "json" : "markdown",
      view: graphView,
      renderer: codeGraph.current.view.renderer,
      target: copyTarget,
      workspaceRoot: codeGraph.setup.workspaceRoot,
      status: codeGraph.current.status,
      flash: copyFlashController,
    });
  }

</script>

<main class="app">
  <div class="workbench">
    {#if codeGraph.current.ui.setupOpen}
      <SetupPanel
        kind={codeGraph.setup.source}
        project={codeGraph.setup.project}
        projects={codeGraph.setup.projects}
        projectsLoading={codeGraph.setup.loading.projects}
        runtime={codeGraph.setup.runtime}
        backend={codeGraph.setup.backend}
        configPath={codeGraph.setup.configPath}
        cssPath={codeGraph.setup.cssPath}
        nodeRendererPath={codeGraph.setup.nodeRendererPath}
        globalConfigPath={codeGraph.setup.globalConfigPath}
        globalCssPath={codeGraph.setup.globalCssPath}
        globalRendererPath={codeGraph.setup.globalRendererPath}
        ignoredConfigPaths={codeGraph.setup.ignoredConfigPaths}
        configWarnings={codeGraph.setup.configWarnings}
        dotPrefix={codeGraph.current.ui.dotPrefix}
        ondotprefix={(next) => (codeGraph.current.ui.dotPrefix = next)}
        onsource={setKind}
        onbackend={setBackend}
        onopensettings={() => void extensionApi.openSettings("@ext:code-graph.code-graph")}
        ondeleteolder={(days) =>
          deleteStaleSetup(
            codeGraph,
            (request) => extensionApi.fetchCbm(request),
            days,
            async () => {
              clearRepositoryCache();
              await loadProjects(true);
              await load();
            },
          )}
        onopenconfig={openConfigFile}
        onclose={() => (codeGraph.current.ui.setupOpen = false)}
      />
    {/if}

    <section
      class="graph-stage"
      aria-label="Call graph"
      aria-busy={codeGraph.current.load.graph || codeGraph.current.load.layout}
    >
      <div class="graph-frame">
        {#if codeGraph.current.graph}
          {#if codeGraph.current.view.renderer === "orchgraph"}
            <OrchgraphView
              bind:this={graphView}
              data={codeGraph.current.graph}
              selectedId={codeGraph.current.selection.id}
              {searchHits}
              viewMode={codeGraph.current.view.mode}
              focusArmed={codeGraph.current.view.focusArmed}
              lockAnchorId={codeGraph.current.view.lockAnchorId}
              {focusEpoch}
              onselect={(node) => void selectGraphNode(node)}
              onjump={jumpFromNode}
              onlayoutstatus={(value) => (codeGraph.current.load.layout = value)}
              onclear={clearSelection}
            />
          {:else}
            <GraphView
              bind:this={graphView}
              data={codeGraph.current.graph}
              selectedId={codeGraph.current.selection.id}
              {searchHits}
              layoutAlgorithm={codeGraph.current.view.layout}
              viewMode={codeGraph.current.view.mode}
              focusArmed={codeGraph.current.view.focusArmed}
              lockAnchorId={codeGraph.current.view.lockAnchorId}
              {focusEpoch}
              collapsedFolders={codeGraph.current.view.collapsedFolders}
              overlay={codeGraph.current.view.overlay}
              oncollapse={toggleFolder}
              project={codeGraph.setup.project}
              nodeRender={nodeRender ?? undefined}
              onselect={(node) => void selectGraphNode(node)}
              onjump={jumpFromNode}
              onlayoutstatus={(value) => (codeGraph.current.load.layout = value)}
              onclear={clearSelection}
            />
          {/if}
        {:else}
          <div class="graph-empty">
            <p class="graph-empty-title">
              {codeGraph.current.load.graph || codeGraph.current.load.symbol ? "Loading neighborhood…" : "No graph loaded"}
            </p>
            <p class="sub">Choose a path in the path bar below, or open Setup to pick a source.</p>
          </div>
        {/if}
      </div>

      {#if codeGraph.current.ui.searchOpen}
        <SearchBar
          value={codeGraph.current.ui.search}
          current={searchCurrent}
          total={searchResults.length}
          oninput={onSearchInput}
          onkeydown={onSearchKeydown}
          onprevious={() => stepSearch(-1)}
          onnext={() => stepSearch(1)}
        />
      {/if}

      <GraphFooter
        error={codeGraph.current.status.error}
        errorFix={codeGraph.current.status.errorFix}
        graphError={codeGraph.current.status.graphError}
        graphFix={codeGraph.current.status.graphFix}
        progress={codeGraph.current.load.progress}
        {loadStatus}
        {layoutStatus}
        graph={codeGraph.current.graph}
        exportStatus={codeGraph.current.status.export}
        copyStatus={codeGraph.current.status.copy}
        copyError={codeGraph.current.status.copyError}
        actionStatus={codeGraph.current.status.action}
        jumpStatus={codeGraph.current.status.jump}
        jumpError={codeGraph.current.status.jumpError}
        depth={codeGraph.current.view.depth}
        direction={codeGraph.current.view.direction}
        layout={codeGraph.current.view.layout}
        renderer={codeGraph.current.view.renderer}
        viewMode={codeGraph.current.view.mode}
        overlay={codeGraph.current.view.overlay}
        lockPending={isLockPending(codeGraph.current.view)}
        treeBy={codeGraph.current.view.treeBy}
        granularity={codeGraph.current.view.granularity}
        labels={availableLabels}
        hiddenLabels={codeGraph.current.view.hiddenLabels}
        {treeByAvailable}
        {lockAvailable}
        {fixBusy}
        ondepth={onDepthChange}
        ondirection={changeDirection}
        onlayout={changeLayout}
        onrenderer={changeRenderer}
        ontreeby={changeTreeBy}
        ongranularity={changeGranularity}
        onlabel={changeNodeLabel}
        onviewmode={changeViewMode}
        onoverlay={changeOverlay}
        onopenfix={(fix) => void openFix(fix)}
        ondismisserror={() => {
          codeGraph.current.status.error = "";
          codeGraph.current.status.errorFix = null;
        }}
        ondismissgraph={() => {
          codeGraph.current.status.graphError = "";
          codeGraph.current.status.graphFix = null;
        }}
      />

      <OperationBar
        bind:entry={codeGraph.setup.path}
        bind:copyMode={codeGraph.current.ui.copyMode}
        bind:saveMode={codeGraph.current.ui.saveMode}
        cwd={codeGraph.setup.workspaceRoot}
        setupOpen={codeGraph.current.ui.setupOpen}
        inspectorOpen={codeGraph.current.ui.inspectorOpen}
        searchOpen={codeGraph.current.ui.searchOpen}
        renderer={codeGraph.current.view.renderer}
        graphLoaded={Boolean(codeGraph.current.graph)}
        projects={codeGraph.setup.projectRows}
        projectNames={codeGraph.setup.projects}
        symbols={(codeGraph.current.graph?.nodes ?? []).filter(
          (node) => node.kind !== "file" && node.kind !== "folder",
        )}
        fetchCbm={(request) => extensionApi.fetchCbm(request)}
        indexing={codeGraph.current.status.action.startsWith("Indexing ")}
        ontogglesearch={toggleSearch}
        ontogglesetup={toggleSetup}
        ontoggledetails={toggleInspector}
        onfit={() => graphView?.fit()}
        copyFlash={copyFlash}
        oncopy={() => void copyWithMode(codeGraph.current.ui.copyMode)}
        oncopyselection={() => void copySelection()}
        onsave={() => {
          void saveToolbar({
            mode: codeGraph.current.ui.saveMode,
            view: graphView,
            entry: codeGraph.setup.entry,
            status: codeGraph.current.status,
          });
        }}
        onentrycommit={onEntryCommit}
        onindex={(folder) => {
          clearRepositoryCache();
          return commitSetupPath(codeGraph, `${folder}//`, (request) => extensionApi.fetchCbm(request), async () => {
            await loadProjects();
            await load();
          });
        }}
      />
    </section>

    {#if codeGraph.current.ui.inspectorOpen}
      <MdJsonPanel
        context={aiContext}
        mode={codeGraph.current.ui.detailMode}
        loading={codeGraph.current.detail.loading}
        error={codeGraph.current.detail.error}
        page={codeGraph.current.ui.mdPage}
        pageSize={codeGraph.current.ui.mdPageSize}
        onmode={(mode) => (codeGraph.current.ui.detailMode = mode)}
        onpage={changeMdPage}
        onpagesize={changeMdPageSize}
        onclose={() => (codeGraph.current.ui.inspectorOpen = false)}
        onopen={openConnection}
      />
    {/if}
  </div>
</main>
