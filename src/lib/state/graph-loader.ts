/**
 * Graph load orchestration: source selection, repository-map cache, symbol
 * bundles, neighborhood BFS and load cancellation.
 *
 * App.svelte owns rendering/projection; this controller owns request identity,
 * abort signals and the wire-level loading state. That keeps the async ladder
 * testable and prevents the UI component from becoming the graph cache.
 */
import type { CbmFetch } from "../cbm-projects";
import { createHostFetch } from "../cbm-host-fetch";
import { DEFAULT_CBM_BASE_URL, discoverCbmEndpoint, formatCbmEndpointError } from "../cbm-endpoint";
import { CbmHttpSource } from "../graph/cbm-http";
import { ComputedSource } from "../graph/computed";
import { bundleForRef } from "../graph/entry";
import { fetchRootsFor, loadProjectNames } from "../graph/loaders";
import { bundleFromGraph, loadNeighborhood, MAX_UNBOUNDED_NODES } from "../graph/neighborhood";
import { rootsOverview } from "../graph/overview";
import { repositorySource } from "../graph/repository-source";
import type { GraphSource, GraphViewData, SymbolBundle } from "../graph/types";
import { setPathToWorkspaceRoot, pathForCandidate } from "./symbol-path-entry";
import { syncGraphUrl } from "./url-sync";
import { ProgressController } from "./progress";
import type { GraphUiState } from "./code-graph";
import { errorMessage } from "../errors";
import { fixFor } from "../settings-fix";

type Direction = GraphUiState["current"]["view"]["direction"];

export interface ReloadGraphOptions {
  /** Lock enters with the anchor's complete calls graph. */
  unbounded?: boolean;
  root?: string;
  direction?: Direction;
  /** Drop the cached repository map (manual reload). */
  refreshRepository?: boolean;
}

export interface GraphLoaderDeps {
  fetchCbm: CbmFetch;
  /** Install an unprojected graph; the caller decides projection. */
  onLoaded(graph: GraphViewData): void;
  onCleared(): void;
  /** Raw graph used to reuse a bundle while reloading. */
  sourceGraph(): GraphViewData | null;
  setNavigationPath(path: string[]): void;
  /** Invalidate any in-flight detail request guarded by App.svelte. */
  invalidateDetail(): void;
}

export class GraphLoader {
  private requestId = 0;
  private graphRequestId = 0;
  private graphAbort: AbortController | null = null;
  private repositoryGraph: GraphViewData | null = null;
  private repositoryProject = "";
  private readonly computedSource = new ComputedSource();
  private readonly hostFetch: ReturnType<typeof createHostFetch>;
  private readonly progress: ProgressController;

  constructor(
    private readonly state: GraphUiState,
    private readonly deps: GraphLoaderDeps,
  ) {
    this.hostFetch = createHostFetch(deps.fetchCbm);
    this.progress = new ProgressController(state.current.load);
  }

  currentSource(): GraphSource {
    return this.state.setup.source === "computed"
      ? this.computedSource
      : new CbmHttpSource({
          baseUrl: this.state.setup.cbmBaseUrl,
          project: this.state.setup.project,
          fetchImpl: this.state.setup.runtime === "webview" ? this.hostFetch : undefined,
        });
  }

  clearRepositoryCache(): void {
    this.repositoryGraph = null;
    this.repositoryProject = "";
  }

  async loadProjects(autoSelect = false): Promise<void> {
    await loadProjectNames(this.state, (request) => this.deps.fetchCbm(request), autoSelect);
  }

  async load(): Promise<void> {
    if (this.repositoryProject && this.repositoryProject !== this.state.setup.project) {
      this.clearRepositoryCache();
    }
    const id = ++this.requestId;
    const signal = this.beginGraphSignal();
    const state = this.state;
    this.progress.stop();
    state.current.load.symbol = true;
    state.current.status.error = "";
    state.current.status.errorFix = null;
    state.current.status.graphFix = null;
    state.current.detail.error = "";
    state.current.detail.loading = false;
    this.deps.invalidateDetail();
    state.current.status.jump = "";
    state.current.status.jumpError = "";
    state.current.status.copy = "";
    state.current.status.copyError = "";
    state.current.status.export = "";

    if (state.setup.source === "cbm" && !(await this.ensureCbmEndpoint())) {
      state.current.load.symbol = false;
      state.current.detail.symbol = null;
      this.deps.onCleared();
      state.current.load.graph = false;
      state.current.status.graphError = "";
      state.setup.roots = [];
      syncGraphUrl(state);
      return;
    }
    void this.loadProjects();
    state.setup.refProject = state.setup.project;

    const entry = state.setup.entry.trim();
    if (state.current.view.mode === "unlock") {
      state.current.view.focusArmed = Boolean(entry);
    }
    if (!entry) {
      state.current.load.symbol = false;
      state.current.detail.symbol = null;
      state.current.status.error = "";
      state.current.status.errorFix = null;
      await this.loadOverview(id, signal);
      syncGraphUrl(state);
      return;
    }

    void this.loadRoots();

    this.progress.begin("Loading symbol", null);
    const source = this.currentSource();
    const symbolResult = await source
      .symbol(state.setup.project, state.setup.entry, {
        signal,
      })
      .then(
        (value) => ({ status: "fulfilled" as const, value }),
        (reason: unknown) => ({ status: "rejected" as const, reason }),
      );
    if (signal.aborted || id !== this.requestId) return;

    const problems: string[] = [];

    if (symbolResult.status === "fulfilled") {
      state.current.detail.symbol = symbolResult.value;
      state.current.selection.id = state.current.detail.symbol.node.qualifiedName;
      state.current.selection.node = null;
      if (state.current.view.mode === "lock" && !state.current.view.lockAnchorId) {
        state.current.view.lockAnchorId = state.current.selection.id;
      }
      this.deps.setNavigationPath([state.current.selection.id]);
    } else {
      state.current.detail.symbol = null;
      state.current.selection.id = "";
      state.current.selection.node = null;
      this.deps.setNavigationPath([]);
      problems.push(`symbol: ${errorMessage(symbolResult.reason)}`);
      state.current.status.errorFix = fixFor(symbolResult.reason, state.setup.backend);
    }

    state.current.load.symbol = false;
    state.current.status.error = problems.join("\n");

    if (symbolResult.status === "fulfilled") {
      await this.loadGraph(source, state.setup.entry, id, symbolResult.value, signal);
    } else {
      this.progress.stop();
      this.graphRequestId += 1;
      state.current.load.graph = false;
      this.deps.onCleared();
      state.current.status.graphError = "";
    }
    syncGraphUrl(state);
  }

  async reloadGraph(reuseRootBundle = false, options: ReloadGraphOptions = {}): Promise<void> {
    const state = this.state;
    const root = options.root ?? state.setup.entry;
    if (!root.trim()) {
      await this.loadOverview(this.requestId, this.beginGraphSignal());
      return;
    }
    if (options.refreshRepository) this.clearRepositoryCache();
    const signal = this.beginGraphSignal();
    const depthCallers = options.unbounded ? null : state.current.view.depthCallers;
    const depthCallees = options.unbounded ? null : state.current.view.depthCallees;
    const direction = options.direction ?? state.current.view.direction;
    const currentGraph = this.deps.sourceGraph() ?? state.current.graph;
    const rootBundle =
      bundleForRef(state.current.detail.symbol, root) ??
      (currentGraph ? bundleFromGraph(currentGraph, root) : undefined) ??
      (reuseRootBundle && currentGraph?.root
        ? bundleFromGraph(currentGraph, state.current.selection.id)
        : undefined);
    await this.loadNeighborhood({
      source: this.currentSource(),
      root,
      request: null,
      rootBundle,
      signal,
      depthCallers,
      depthCallees,
      direction,
      clearAtStart: false,
      clearOnError: true,
    });
  }

  dispose(): void {
    this.graphAbort?.abort();
    this.graphAbort = null;
    this.progress.stop();
  }

  private async loadOverview(request: number, signal?: AbortSignal): Promise<void> {
    const state = this.state;
    const id = ++this.graphRequestId;
    if (state.current.view.granularity !== "file") setPathToWorkspaceRoot(state);
    state.current.load.graph = true;
    if (state.current.view.mode === "unlock") state.current.view.focusArmed = false;
    state.current.status.graphError = "";
    state.current.status.graphFix = null;
    state.current.status.error = "";
    state.current.status.errorFix = null;
    this.deps.onCleared();
    state.current.selection.id = "";
    state.current.selection.node = null;
    this.deps.setNavigationPath([]);
    this.progress.begin("Loading repository", null);
    try {
      const source = this.currentSource();
      let repository: GraphViewData | null = null;
      if (source.repository) {
        try {
          repository = await source.repository(state.setup.project, { signal });
        } catch (cause) {
          if (signal?.aborted) return;
          console.warn("[code-graph] repository map unavailable", cause);
        }
      }
      if (signal?.aborted || id !== this.graphRequestId || request !== this.requestId) return;
      if (repository && repository.nodes.length > 0) {
        // A repository load is the full view; a stale local lock anchor must
        // not clip it when the mode is still locked.
        state.current.view.lockAnchorId = undefined;
        this.rememberRepository(state.setup.project, repository);
        this.deps.onLoaded(repository);
        return;
      }
      await this.loadRoots();
      if (signal?.aborted || id !== this.graphRequestId || request !== this.requestId) return;
      const roots = state.setup.roots;
      if (roots.length === 0) {
        state.current.status.graphError =
          state.setup.source === "cbm"
            ? "No entry roots found for this project."
            : "No entry roots configured for this source.";
        this.deps.onCleared();
        return;
      }
      state.current.view.lockAnchorId = undefined;
      this.deps.onLoaded(rootsOverview(roots));
    } finally {
      if (id === this.graphRequestId) {
        state.current.load.graph = false;
        this.progress.stop();
      }
    }
  }

  private async loadRoots(): Promise<void> {
    const state = this.state;
    state.setup.loading.roots = true;
    try {
      state.setup.roots = await fetchRootsFor(
        state.setup.source,
        state.setup.cbmBaseUrl,
        state.setup.project,
        state.setup.runtime === "webview" ? this.hostFetch : undefined,
      );
    } catch (cause) {
      console.warn("[code-graph] could not load root entries", cause);
      state.setup.roots = [];
    } finally {
      state.setup.loading.roots = false;
    }
  }

  private async ensureCbmEndpoint(): Promise<boolean> {
    const state = this.state;
    // Browser web uses Vite's same-origin /api proxy; there is no node-side
    // port discovery to run there.
    if (state.setup.runtime === "webview" || state.setup.runtime === "browser") return true;
    try {
      const result = await discoverCbmEndpoint({
        candidates: [state.setup.cbmBaseUrl, DEFAULT_CBM_BASE_URL],
      });
      state.setup.cbmBaseUrl = result.baseUrl;
      return true;
    } catch (cause) {
      console.error("[code-graph] cbm endpoint discovery failed", cause);
      state.current.status.error = formatCbmEndpointError(cause);
      state.current.status.errorFix = fixFor(cause, state.setup.backend);
      return false;
    }
  }

  private async loadGraph(
    source: GraphSource,
    root: string,
    request: number,
    rootBundle?: SymbolBundle,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.loadNeighborhood({
      source,
      root,
      request,
      rootBundle,
      signal,
      depthCallers: this.state.current.view.depthCallers,
      depthCallees: this.state.current.view.depthCallees,
      direction: this.state.current.view.direction,
      clearAtStart: true,
      clearOnError: false,
    });
  }

  private async loadNeighborhood({
    source,
    root,
    request,
    rootBundle,
    signal,
    depthCallers,
    depthCallees,
    direction,
    clearAtStart,
    clearOnError,
  }: {
    source: GraphSource;
    root: string;
    request: number | null;
    rootBundle?: SymbolBundle;
    signal?: AbortSignal;
    depthCallers: number | null;
    depthCallees: number | null;
    direction: Direction;
    clearAtStart: boolean;
    clearOnError: boolean;
  }): Promise<void> {
    const state = this.state;
    const id = ++this.graphRequestId;
    state.current.load.graph = true;
    state.current.status.graphError = "";
    state.current.status.graphFix = null;
    state.current.status.export = "";
    if (clearAtStart) this.deps.onCleared();
    this.progress.begin("Loading graph", null);

    try {
      const key = this.progress.key(
        state.setup.project,
        root,
        direction,
        depthCallers,
        depthCallees,
      );
      const localSource = await this.neighborhoodSource(source, root, signal);
      const next = await loadNeighborhood(localSource, state.setup.project, root, {
        depth: null,
        depthCallers,
        depthCallees,
        direction,
        maxNodes:
          depthCallers === null && depthCallees === null
            ? MAX_UNBOUNDED_NODES
            : undefined,
        rootBundle,
        knownTotal: this.progress.knownTotal(key),
        onProgress: (update) => this.progress.update(update, key),
        signal,
      });
      if (
        signal?.aborted ||
        id !== this.graphRequestId ||
        (request !== null && request !== this.requestId)
      ) {
        return;
      }
      this.deps.onLoaded(next);
      if (!next.nodes.some((node) => node.id === state.current.selection.id)) {
        const rootNode = next.nodes[0];
        state.current.selection.id = rootNode?.id ?? next.root;
        state.current.selection.node = null;
        this.deps.setNavigationPath(state.current.selection.id ? [state.current.selection.id] : []);
      }
      const chosen =
        next.nodes.find((node) => node.id === state.current.selection.id) ?? next.nodes[0];
      if (chosen) {
        state.setup.path = pathForCandidate(chosen, state.setup.workspaceRoot, state.setup.project);
      }
    } catch (cause) {
      if (
        signal?.aborted ||
        id !== this.graphRequestId ||
        (request !== null && request !== this.requestId)
      ) {
        return;
      }
      if (clearOnError) this.deps.onCleared();
      state.current.status.graphError = errorMessage(cause);
      state.current.status.graphFix = fixFor(cause, state.setup.backend);
      console.error("[code-graph] graph load failed", cause);
    } finally {
      if (id === this.graphRequestId) {
        state.current.load.graph = false;
        this.progress.stop();
      }
    }
  }

  /**
   * Prefer the one-shot repository map over per-symbol `/api/symbol` calls.
   * The fallback keeps computed sources and a failed map on the old path.
   */
  private async neighborhoodSource(
    source: GraphSource,
    root: string,
    signal?: AbortSignal,
  ): Promise<GraphSource> {
    if (!source.repository) return source;
    const project = this.state.setup.project;
    const cached =
      this.repositoryGraph && this.repositoryProject === project
        ? repositorySource(this.repositoryGraph)
        : null;
    if (cached?.has(root)) return cached;
    try {
      const repository = await source.repository(project, { signal });
      if (signal?.aborted) throw this.abortError();
      if (repository.nodes.length > 0) {
        this.rememberRepository(project, repository);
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

  private rememberRepository(project: string, repository: GraphViewData): void {
    this.repositoryGraph = repository;
    this.repositoryProject = project;
  }

  private beginGraphSignal(): AbortSignal {
    this.graphAbort?.abort();
    this.graphAbort = new AbortController();
    return this.graphAbort.signal;
  }

  private abortError(): Error {
    const error = new Error("graph load aborted");
    error.name = "AbortError";
    return error;
  }
}
