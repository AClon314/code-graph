<script lang="ts">
  import type { GraphBackend } from "../../../extension/api";
  import type { SourceKind } from "../../graph/url-state";

  interface Props {
    kind: SourceKind;
    project: string;
    projects?: string[];
    projectsLoading?: boolean;
    runtime: string;
    backend: GraphBackend;
    configPath: string;
    cssPath: string;
    nodeRendererPath: string;
    globalConfigPath: string;
    globalCssPath: string;
    globalRendererPath: string;
    ignoredConfigPaths: string[];
    configWarnings: string[];
    dotPrefix: boolean;
    onsource: (kind: SourceKind) => void;
    onbackend: (backend: GraphBackend) => void;
    onopenconfig: (path: string) => void;
    ondotprefix: (next: boolean) => void;
    onopensettings: () => void;
    ondeleteolder: (days: number) => Promise<void>;
    onclose: () => void;
  }

  let {
    kind,
    project,
    projects = [],
    projectsLoading = false,
    runtime,
    backend,
    configPath,
    cssPath,
    nodeRendererPath,
    globalConfigPath,
    globalCssPath,
    globalRendererPath,
    ignoredConfigPaths = [],
    configWarnings = [],
    dotPrefix = false,
    onsource,
    onbackend,
    onopenconfig,
    ondotprefix,
    onopensettings,
    ondeleteolder,
    onclose,
  }: Props = $props();

  let staleOpen = $state(false);
  let staleDays = $state(30);
  let staleBusy = $state(false);
  let staleError = $state("");
  const canOpenSettings = $derived(runtime === "vscode" || runtime === "webview");

  function basename(path: string): string {
    return path.split(/[/\\]+/).at(-1) || path;
  }

  function withDotPrefix(path: string, dot: boolean): string {
    if (!path) return path;
    const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
    const directory = slash >= 0 ? path.slice(0, slash + 1) : "";
    const name = path.slice(slash + 1);
    if (!name) return path;
    const next = dot ? (name.startsWith(".") ? name : `.${name}`) : name.replace(/^\./, "");
    return `${directory}${next}`;
  }

  function configTarget(path: string, fallback: string): string {
    return withDotPrefix(path || fallback, dotPrefix);
  }

  function configName(path: string, fallback: string): string {
    return basename(configTarget(path, fallback));
  }

  async function deleteOlder(): Promise<void> {
    if (!Number.isInteger(staleDays) || staleDays < 0 || staleBusy) return;
    staleBusy = true;
    staleError = "";
    try {
      await ondeleteolder(staleDays);
      staleOpen = false;
    } catch (cause) {
      staleError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      staleBusy = false;
    }
  }
</script>

<aside class="edge-panel setup-panel" aria-label="Setup">
  <div class="setup-body">
    <div class="field">
      <span class="field-label">Source</span>
      <div class="segmented" role="group" aria-label="Graph source">
        <button
          class="segmented-button"
          class:active={kind === "computed"}
          type="button"
          aria-pressed={kind === "computed"}
          onclick={() => onsource("computed")}
        >Computed</button>
        <button
          class="segmented-button"
          class:active={kind === "cbm"}
          type="button"
          aria-pressed={kind === "cbm"}
          onclick={() => onsource("cbm")}
        >cbm</button>
      </div>
    </div>

    {#if kind === "cbm"}
      <div class="field">
        <span class="field-label">Backend</span>
        <div class="segmented" role="group" aria-label="Graph backend">
          <button
            class="segmented-button"
            class:active={backend === "cbm"}
            type="button"
            aria-pressed={backend === "cbm"}
            onclick={() => onbackend("cbm")}
          >cbm</button>
          <button
            class="segmented-button"
            class:active={backend === "scip"}
            type="button"
            aria-pressed={backend === "scip"}
            onclick={() => onbackend("scip")}
          >SCIP</button>
        </div>
      </div>
    {/if}

    <div class="field">
      <span class="field-label">Project</span>
      <span class="setup-meta">{project || "auto from cwd"}</span>
      {#if projectsLoading}
        <span class="hint">loading project names…</span>
      {:else if projects.length > 0}
        <span class="hint">
          {kind === "computed"
            ? "computed sample project"
            : `${projects.length} indexed project${projects.length === 1 ? "" : "s"} · auto-selected from cwd`}
        </span>
      {/if}
    </div>

    <section class="setup-section" aria-labelledby="setup-config-title">
      <h3 id="setup-config-title" class="setup-section-title">Config</h3>
      <div class="config-group">
        <h4 class="config-group-title">Project Config</h4>
        <label class="config-dot-prefix" title="Use .code-graph.config.* instead of code-graph.config.*">
          <input
            type="checkbox"
            checked={dotPrefix}
            onchange={(event: Event) => ondotprefix((event.currentTarget as HTMLInputElement).checked)}
          />
          <span>Use dot-prefixed filenames</span>
        </label>
        <div class="config-links">
          <button
            class="link"
            type="button"
            disabled={!configPath}
            title={configTarget(configPath, "code-graph.config.jsonc") || "Config file unavailable"}
            onclick={() => onopenconfig(configTarget(configPath, "code-graph.config.jsonc"))}
          >{configName(configPath, "code-graph.config.jsonc")}</button>
          <button
            class="link"
            type="button"
            disabled={!cssPath}
            title={configTarget(cssPath, "code-graph.config.css") || "Style config unavailable"}
            onclick={() => onopenconfig(configTarget(cssPath, "code-graph.config.css"))}
          >{configName(cssPath, "code-graph.config.css")}</button>
          <button
            class="link"
            type="button"
            disabled={!nodeRendererPath}
            title={configTarget(nodeRendererPath, "code-graph.config.mjs") || "Node renderer unavailable"}
            onclick={() => onopenconfig(configTarget(nodeRendererPath, "code-graph.config.mjs"))}
          >{configName(nodeRendererPath, "code-graph.config.mjs")}</button>
        </div>
      </div>
      {#if globalConfigPath || globalCssPath || globalRendererPath}
        <div class="config-group">
          <h4 class="config-group-title">Global Config</h4>
          <div class="config-links">
            {#if globalConfigPath}
              <button
                class="link"
                type="button"
                title={globalConfigPath}
                onclick={() => onopenconfig(globalConfigPath)}
              >{basename(globalConfigPath)}</button>
            {/if}
            {#if globalCssPath}
              <button
                class="link"
                type="button"
                title={globalCssPath}
                onclick={() => onopenconfig(globalCssPath)}
              >{basename(globalCssPath)}</button>
            {/if}
            {#if globalRendererPath}
              <button
                class="link"
                type="button"
                title={globalRendererPath}
                onclick={() => onopenconfig(globalRendererPath)}
              >{basename(globalRendererPath)}</button>
            {/if}
          </div>
          <span class="hint">Global &lt; Workspace; hidden replaces visible.</span>
        </div>
      {/if}
      {#if ignoredConfigPaths.length > 0}
        <span class="hint">
          Ignored: {ignoredConfigPaths.map((path) => basename(path)).join(", ")}
        </span>
      {/if}
      {#if configWarnings.length > 0}
        <span class="hint" title={configWarnings.join("\n")}>Config warning</span>
      {/if}
      {#if canOpenSettings}
        <button class="link" type="button" onclick={onopensettings}>
          Open extension settings…
        </button>
      {/if}
    </section>

    {#if kind === "cbm"}
      <section class="setup-section" aria-labelledby="setup-actions-title">
        <h3 id="setup-actions-title" class="setup-section-title">Actions</h3>
        <button
          class="link"
          type="button"
          aria-expanded={staleOpen}
          onclick={() => {
            staleOpen = !staleOpen;
            staleError = "";
          }}
        >Delete stale projects…</button>
        {#if staleOpen}
          <div class="stale-form">
            <label class="field-label" for="stale-days">Older than (days)</label>
            <div class="stale-row">
              <input
                id="stale-days"
                class="search-input stale-days"
                type="number"
                min="0"
                step="1"
                bind:value={staleDays}
                aria-label="Delete projects older than days"
              />
              <button
                class="vscode-button"
                type="button"
                disabled={staleBusy || !Number.isInteger(staleDays) || staleDays < 0}
                onclick={() => void deleteOlder()}
              >{staleBusy ? "Deleting…" : "Delete"}</button>
              <button
                class="vscode-button secondary"
                type="button"
                disabled={staleBusy}
                onclick={() => (staleOpen = false)}
              >Cancel</button>
            </div>
            <span class="hint">0 = all; larger keeps newer indexes.</span>
          </div>
        {/if}
        {#if staleError}<p class="error compact" role="alert">{staleError}</p>{/if}
      </section>
    {/if}

    <p class="setup-meta">{runtime} · {kind === "computed" ? "computed" : backend}</p>
    <p class="hint">
      Computed works offline. Use <code>project//</code> or a folder path to
      switch/index.
    </p>
  </div>

  <div class="panel-head">
    <button class="icon-button" type="button" aria-label="Close setup" onclick={onclose}>×</button>
    <div>
      <h2>Setup</h2>
      <span class="sub">Source, config &amp; actions</span>
    </div>
  </div>
</aside>
