<script lang="ts">
  import type { AiDocument, DetailMode } from "../../ai-context";
  import { renderMarkdown } from "../../markdown";

  interface Props {
    context: AiDocument | null;
    mode: DetailMode;
    loading: boolean;
    error: string;
    page: number;
    pageSize: number | null;
    onmode: (mode: DetailMode) => void;
    onpage: (page: number) => void;
    onpagesize: (pageSize: number | null) => void;
    onclose: () => void;
    onopen: (symbolPath: string) => void;
  }

  let {
    context,
    mode,
    loading,
    error,
    page,
    pageSize,
    onmode,
    onpage,
    onpagesize,
    onclose,
    onopen,
  }: Props = $props();

  const modes: readonly { value: DetailMode; label: string }[] = [
    { value: "preview", label: "Preview" },
    { value: "raw", label: "Raw" },
    { value: "json", label: "JSON" },
  ];

  function updatePage(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const value = Math.floor(Number(input.value));
    if (!Number.isFinite(value) || value < 1) {
      input.value = String(page);
      return;
    }
    onpage(value);
  }

  function updatePageSize(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const raw = input.value.trim();
    if (!raw) {
      onpagesize(null);
      return;
    }
    const value = Math.floor(Number(raw));
    if (!Number.isFinite(value) || value < 1) {
      input.value = pageSize === null ? "" : String(pageSize);
      return;
    }
    onpagesize(value);
  }

  function previewLinks(node: HTMLElement): { destroy: () => void } {
    const handler = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const href = anchor.getAttribute("href") ?? "";
      if (!href || /^(https?:|mailto:)/i.test(href)) return;
      event.preventDefault();
      onopen(href);
    };
    node.addEventListener("click", handler);
    return { destroy: () => node.removeEventListener("click", handler) };
  }
</script>

<aside class="edge-panel inspector-panel" aria-label="MDjson">
  <div class="inspector-body ai-body">
    {#if error}
      <p class="error compact">{error}</p>
    {/if}

    {#if context}
      {#if mode === "preview"}
        <div class="ai-preview" use:previewLinks>
          {@html renderMarkdown(context.markdown)}
        </div>
      {:else if mode === "json"}
        <pre class="ai-raw">{JSON.stringify(context.json, null, 2)}</pre>
      {:else}
        <pre class="ai-raw">{context.markdown}</pre>
      {/if}
    {:else if loading}
      <p class="inspector-empty" role="status">Loading symbol context…</p>
    {:else}
      <p class="inspector-empty">
        No active node. Load a graph to rank its nodes, or select a node to build its
        global symbol path and call context.
      </p>
    {/if}

  </div>

  {#if context?.kind === "ranking"}
    <div class="ai-pager" aria-label="MDjson pagination">
      <label>
        <span>page</span>
        <input
          type="number"
          min="1"
          step="1"
          value={page}
          disabled={pageSize === null}
          aria-label="MDjson page"
          oninput={updatePage}
        />
      </label>
      <label>
        <span>page size</span>
        <input
          type="number"
          min="1"
          step="1"
          value={pageSize ?? ""}
          placeholder="∞"
          aria-label="MDjson page size"
          oninput={updatePageSize}
        />
      </label>
      <span class="ai-total">{context.total} nodes</span>
    </div>
  {/if}

  <div class="panel-head">
    <h2 class="panel-title">MDjson</h2>
    <div class="panel-head-actions">
      <div class="ai-modes" role="group" aria-label="MDjson format">
        {#each modes as item (item.value)}
          <button
            class="ai-tab"
            class:active={mode === item.value}
            type="button"
            aria-pressed={mode === item.value}
            onclick={() => onmode(item.value)}
          >{item.label}</button>
        {/each}
      </div>
      <button class="icon-button" type="button" aria-label="Close MDjson" onclick={onclose}>×</button>
    </div>
  </div>
</aside>

<style>
  .ai-body {
    gap: 0.45lh;
  }

  .ai-pager {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45lh 1ch;
    padding: 0.45lh 0.75ch;
    border-top: 1px solid var(--line);
    color: var(--muted);
    font-size: 0.7rem;
  }

  .ai-pager label {
    display: inline-flex;
    align-items: center;
    gap: 0.5ch;
  }

  .ai-pager input {
    width: 7ch;
    padding: 0.15lh 0.35ch;
    border: 1px solid var(--vscode-input-border, var(--line));
    border-radius: 0.25rem;
    background: var(--vscode-input-background, var(--bg));
    color: var(--text);
    font-family: var(--font-code);
    font-size: 0.7rem;
  }

  .ai-pager input:disabled {
    opacity: 0.55;
  }

  .ai-total {
    margin-left: auto;
    white-space: nowrap;
  }

  .panel-head {
    align-items: center;
  }

  .panel-head-actions {
    display: flex;
    align-items: center;
    gap: 0.75ch;
  }

  .ai-modes {
    display: inline-flex;
    box-sizing: border-box;
    block-size: var(--cg-touch-target);
    overflow: hidden;
    width: fit-content;
    border: 1px solid var(--vscode-input-border, var(--line));
    border-radius: var(--cg-control-radius);
  }

  .ai-tab {
    min-width: 7ch;
    block-size: 100%;
    padding: 0 0.4875ch;    border: 0;
    border-right: 1px solid var(--vscode-input-border, var(--line));
    background: transparent;
    color: var(--text);
    font-size: 0.72rem;
    line-height: 1;
    cursor: pointer;
  }

  .ai-tab:last-child {
    border-right: 0;
  }

  .ai-tab:hover,
  .ai-tab:focus-visible {
    background: var(--vscode-toolbar-hoverBackground, color-mix(in srgb, var(--text) 10%, transparent));
    outline: none;
  }

  .ai-tab.active {
    background: var(--vscode-button-background, #0e639c);
    color: var(--vscode-button-foreground, #ffffff);
  }

  .ai-raw {
    flex: 1;
    min-height: 12lh;
    margin: 0;    padding: 0.45lh 0.6ch;    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 0.35rem;
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-code);
    font-size: 0.74rem;
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .ai-preview {
    flex: 1;
    min-height: 12lh;
    padding: 0.15lh 0.15ch 0.75lh;    overflow: auto;
    color: var(--text);
    font-size: 0.8rem;
    line-height: 1.55;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .ai-preview :global(h1),
  .ai-preview :global(h2),
  .ai-preview :global(h3),
  .ai-preview :global(h4) {
    margin: 0.525lh 0 0.1875lh;    font-family: var(--font-code);
    line-height: 1.3;
  }

  .ai-preview :global(h1) {
    font-size: 1rem;
  }

  .ai-preview :global(h2) {
    font-size: 0.9rem;
  }

  .ai-preview :global(h3) {
    font-size: 0.84rem;
  }

  .ai-preview :global(h4) {
    margin-top: 0.75lh;    color: var(--muted);
    font-size: 0.72rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .ai-preview :global(p) {
    margin: 0.225lh 0;  }

  .ai-preview :global(ul),
  .ai-preview :global(ol) {
    margin: 0.225lh 0;
    padding-left: 1.5ch;
  }

  .ai-preview :global(li) {
    margin: 0.09lh 0;  }

  .ai-preview :global(a) {
    color: var(--vscode-textLink-foreground, var(--accent));
    text-decoration: none;
  }

  .ai-preview :global(a:hover) {
    text-decoration: underline;
  }

  .ai-preview :global(code) {
    padding: 0.0375lh 0.2625ch;    border-radius: 0.2rem;
    background: color-mix(in srgb, var(--text) 8%, transparent);
    font-family: var(--font-code);
    font-size: 0.92em;
  }

  .ai-preview :global(pre) {
    overflow: auto;
    padding: 0.375lh 0.525ch;    border: 1px solid var(--line);
    border-radius: 0.3rem;
    background: var(--bg);
    font-family: var(--font-code);
    font-size: 0.74rem;
  }

  .ai-preview :global(pre code) {
    padding: 0;    background: transparent;
  }

  .ai-preview :global(blockquote) {
    margin: 0.3lh 0;    padding-left: 0.75ch;    border-left: 2px solid var(--line);
    color: var(--muted);
  }
</style>
