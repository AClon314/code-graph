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
  import { formatCbmEndpointError } from "./lib/cbm-endpoint";
  import { nodeLabelsIn } from "./lib/graph/node-kind";
  import {
    graphSearchHits,
    graphSearchResultNodes,
    stepSearchIndex,
  } from "./lib/graph/search";
  import { bundleFromGraph } from "./lib/graph/neighborhood";
  import type { GraphViewData, GraphViewNode } from "./lib/graph/types";
  import { extensionApi } from "./extension/host";
  import type { GraphBackend } from "./extension/api";
  import { SOURCE_DEFAULTS, type SourceKind } from "./lib/graph/url-state";
  import { resolveShortcut } from "./lib/shortcuts";
  import { createViewportInput } from "./lib/actions/viewport-input";
  import { activeJumpRow, jumpToLocation } from "./lib/actions/symbol";
  import { openConfigPath } from "./lib/actions/config";
  import { applyConfigStyles } from "./lib/config-css";
  import {
    fixFor,
    type SettingsFix,
  } from "./lib/settings-fix";
  import { refForProject } from "./lib/graph/ref-project";
  import { progressLabel } from "./lib/graph/loading";
  import {
    navigationTarget,
    rememberNavigationPath,
  } from "./lib/graph/navigation";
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
  } from "./lib/state/symbol-path-entry";
  import type { GraphViewHandle } from "./lib/graph/view-handle";
  import { applyGraphUrlToState, syncGraphUrl } from "./lib/state/url-sync";
  import { parseGraphPath } from "./lib/graph/url-state";
  import { anchorForLock, isFullGraph, isLockPending } from "./lib/graph/view-mode";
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
  import { GraphLoader, type ReloadGraphOptions } from "./lib/state/graph-loader";
  import { createViewControls } from "./lib/state/view-controls";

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
  let detailRequestId = 0;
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
  const viewportInput = createViewportInput({
    panScreen: (dx, dy) => graphView?.panScreen?.(dx, dy),
    zoomBy: (factor) => graphView?.zoomBy?.(factor),
  });
  const copyFlashController = createCopyFlash(() => (copyFlash += 1));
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

  const fullView = $derived(
    isFullGraph(codeGraph.current.graph) && !codeGraph.setup.entry.trim(),
  );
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
  const treeByAvailable = $derived(Boolean(symbolGraphSource));
  const availableLabels = $derived(nodeLabelsIn(symbolGraphSource));

  const viewControls = createViewControls({
    state: codeGraph,
    reloadGraph: (reuse, options) => reloadGraph(reuse, options),
    sourceGraph: () => symbolGraphSource,
    resetNavigationPath: () => {
      navigationPath = [];
    },
    resetFocus: () => {
      focusEpoch += 1;
    },
  });
  const {
    reproject,
    changeViewMode,
    lockGraphAt,
    leaveLockForPath,
    changeGranularity,
    changeTreeBy,
    changeNodeLabel,
    toggleFolder,
    changeRenderer,
    changeOverlay,
    changeMdPage,
    changeMdPageSize,
    onCallerDepthChange,
    onCalleeDepthChange,
    toggleDepthSync,
    changeLayout,
  } = viewControls;

  const loader = new GraphLoader(codeGraph, {
    fetchCbm: (request) => extensionApi.fetchCbm(request),
    onLoaded: (graph) => setLoadedGraph(graph),
    onCleared: () => clearLoadedGraph(),
    sourceGraph: () => symbolGraphSource,
    setNavigationPath: (path) => {
      navigationPath = path;
    },
    invalidateDetail: () => {
      detailRequestId += 1;
    },
  });

  function clearRepositoryCache(): void {
    loader.clearRepositoryCache();
  }

  function setLoadedGraph(raw: GraphViewData): void {
    symbolGraphSource = raw;
    reproject();
  }

  function clearLoadedGraph(): void {
    symbolGraphSource = null;
    codeGraph.current.graph = null;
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

  function loadProjects(autoSelect = false): Promise<void> {
    return loader.loadProjects(autoSelect);
  }

  function load(): Promise<void> {
    return loader.load();
  }

  function reloadGraph(
    reuseRootBundle = false,
    options: ReloadGraphOptions = {},
  ): Promise<void> {
    return loader.reloadGraph(reuseRootBundle, options);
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
      loader.dispose();
      detailAbort?.abort();
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("keydown", onGlobalKeydown);
      window.removeEventListener("keyup", onGlobalKeyup);
      window.removeEventListener("blur", clearHeldInput);
      viewportInput.clear();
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
    if (codeGraph.current.view.mode === "lock") leaveLockForPath();
    else codeGraph.current.view.focusArmed = true;
    codeGraph.current.ui.inspectorOpen = true;
    syncGraphUrl(codeGraph);
    void load();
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

    // Unlock without an active node is the full graph. Clear the focused
    // symbol path and, if the current graph was a neighborhood, reload the
    // project root. A repository graph already contains the full view.
    if (codeGraph.current.view.mode === "unlock") {
      const wasFocused = codeGraph.current.view.focusArmed;
      codeGraph.current.view.focusArmed = false;
      codeGraph.setup.path = codeGraph.setup.project
        ? `${codeGraph.setup.project}//`
        : codeGraph.setup.workspaceRoot;
      if (wasFocused && codeGraph.setup.entry.trim()) {
        codeGraph.setup.entry = "";
        syncGraphUrl(codeGraph);
        void load();
        return;
      }
    }
    syncGraphUrl(codeGraph);
  }

  async function selectGraphNode(
    node: GraphViewNode,
    options: { preservePath?: boolean } = {},
  ): Promise<void> {
    if (!options.preservePath) navigationPath = [node.id];
    // Lock on the full repository/overview keeps the full graph. Only a loaded
    // local graph has a lock anchor; activating a node in full view is just a
    // selection and must not clip the graph to that node's neighborhood.
    const full = fullView;
    const pendingLock = !full && isLockPending(codeGraph.current.view);
    const locked = codeGraph.current.view.mode === "lock";
    codeGraph.current.selection.id = node.id;
    codeGraph.current.selection.node = node;
    // A node selected in the repository view is a focus target, not a new BFS
    // root; keep reload on the repository until the path bar enters a symbol.
    if (!locked || pendingLock) {
      if (!codeGraph.current.graph?.repository) {
        codeGraph.setup.entry = node.qualifiedName || node.id;
      }
      codeGraph.setup.path = pathForGraphNode(node, codeGraph.setup.workspaceRoot, codeGraph.setup.project);
      if (!locked) codeGraph.current.view.focusArmed = true;
    }
    if (pendingLock) {
      codeGraph.current.view.lockAnchorId = anchorForLock(codeGraph.current.view, node.id);
      lockGraphAt(node.id);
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
      const bundle = await loader.currentSource().symbol(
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
      // Rejected paths keep lock and its graph.
      codeGraph.current.status.error = error;
      return error;
    }
    const after = `${codeGraph.setup.project}\u0000${codeGraph.setup.entry}\u0000${codeGraph.setup.path}`;
    if (wasLocked && before !== after) leaveLockForPath();
    else if (codeGraph.current.view.mode === "unlock") {
      codeGraph.current.view.focusArmed = Boolean(codeGraph.setup.entry.trim());
    }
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

    if (viewportInput.isPanAction(action)) {
      viewportInput.startPan(event.key);
      return;
    }
    if (viewportInput.startZoom(action)) return;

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

  function onGlobalKeyup(event: KeyboardEvent): void {
    viewportInput.endKey(event.key);
  }

  function clearHeldInput(): void {
    viewportInput.clear();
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
              {fullView}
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
              {fullView}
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
        depthCallers={codeGraph.current.view.depthCallers}
        depthCallees={codeGraph.current.view.depthCallees}
        depthSync={codeGraph.current.view.depthSync}
        layout={codeGraph.current.view.layout}
        renderer={codeGraph.current.view.renderer}
        viewMode={codeGraph.current.view.mode}
        overlay={codeGraph.current.view.overlay}
        treeBy={codeGraph.current.view.treeBy}
        granularity={codeGraph.current.view.granularity}
        labels={availableLabels}
        hiddenLabels={codeGraph.current.view.hiddenLabels}
        {treeByAvailable}
        {fixBusy}
        oncallerdepth={onCallerDepthChange}
        oncalleedepth={onCalleeDepthChange}
        ontoggledepthsync={toggleDepthSync}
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
