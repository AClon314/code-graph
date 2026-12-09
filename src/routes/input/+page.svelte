<script lang="ts">
  import { onMount, tick } from "svelte";
  import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
  import { javascript } from "@codemirror/lang-javascript";
  import { json } from "@codemirror/lang-json";
  import { EditorState } from "@codemirror/state";
  import {
    EditorView,
    highlightActiveLine,
    keymap,
    lineNumbers,
  } from "@codemirror/view";

  import { extensionApi } from "../../extension/host";
  import { playFlash } from "../../lib/actions/flash";
  import { applyConfigStyles } from "../../lib/config-css";
  import { configTemplateForPath } from "../../lib/config-templates";

  let host = $state<HTMLDivElement | null>(null);
  let editor: EditorView | null = null;
  type BusyAction = "load" | "save" | "create" | "delete";

  let filePath = $state("");
  let canClose = $state(false);
  let missing = $state(false);
  let content = $state("");
  let status = $state("Loading…");
  let error = $state("");
  let busy = $state<BusyAction | null>("load");
  let createButton = $state<HTMLButtonElement>();
  let saveButton = $state<HTMLButtonElement>();
  let copyButton = $state<HTMLButtonElement>();
  let downloadButton = $state<HTMLButtonElement>();
  let deleteButton = $state<HTMLButtonElement>();
  let closeButton = $state<HTMLButtonElement>();

  const isScript = $derived(/\.m?js$/i.test(filePath));
  const fileName = $derived(filePath.split(/[\\/]/).at(-1) || filePath);
  const directory = $derived.by(() => {
    const raw = filePath.replace(/[\\/][^\\/]*$/, "") || ".";
    const base = raw.replace(/[\\/]+$/, "");
    return base ? `${base}/` : "/";
  });
  const showStatus = $derived(
    status !== "" &&
      busy !== "load" &&
      !/^(File does not exist|Empty file|Error|Could not load file)$/.test(status) &&
      !/^\d+ lines?$/.test(status),
  );

  onMount(() => {
    const params = new URLSearchParams(window.location.search);
    const root =
      typeof __CODE_GRAPH_WORKSPACE_ROOT__ === "string"
        ? __CODE_GRAPH_WORKSPACE_ROOT__.replace(/[\\/]+$/, "")
        : "";
    const requested = params.get("path") || (root ? `${root}/code-graph.config.jsonc` : "code-graph.config.jsonc");
    canClose = Boolean(window.opener);
    filePath = requested;
    document.title = `${fileName} · Code Graph`;
    void extensionApi
      .getConfig()
      .then((config) => applyConfigStyles(config.styleUrls))
      .catch((cause) => console.warn("[code-graph] config styles failed", cause));
    void load(requested);
    return () => {
      editor?.destroy();
      editor = null;
    };
  });

  async function load(path: string): Promise<void> {
    busy = "load";
    status = "Loading…";
    error = "";
    missing = false;
    editor?.destroy();
    editor = null;
    try {
      if (path.includes("..")) {
        error = "Path must stay inside the workspace.";
        status = "Error";
        return;
      }
      let response = await fetch(
        `/api/file?path=${encodeURIComponent(path)}`,
        { cache: "no-store" },
      );
      if (!response.ok && !path.startsWith("/")) {
        // Static hosting may not provide the dev/preview endpoint. Absolute
        // paths must not fall through to the SPA index fallback, and an HTML
        // 200 means the SPA answered for a missing file rather than the file.
        const fallback = await fetch(`/${path.replace(/^\/+/, "")}`, { cache: "no-store" });
        const html = fallback.headers.get("content-type")?.includes("text/html");
        if (!fallback.ok || !html) response = fallback;
      }
      if (response.status === 404) {
        content = "";
        missing = true;
        status = "File does not exist";
        return;
      }
      if (!response.ok) throw new Error(await responseError(response));
      const text = await response.text();
      content = text;
      const lines = text ? text.split("\n").length : 0;
      status = lines === 0 ? "Empty file" : `${lines} line${lines === 1 ? "" : "s"}`;
      await tick();
      createEditor();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
      status = "Could not load file";
    } finally {
      if (busy === "load") busy = null;
    }
  }

  function createEditor(): void {
    if (!host) return;
    editor?.destroy();
    const language = isScript
      ? javascript({ jsx: false, typescript: false })
      : filePath.endsWith(".json") || filePath.endsWith(".jsonc")
        ? json()
        : [];
    editor = new EditorView({
      state: EditorState.create({
        doc: content,
        extensions: [
          lineNumbers(),
          history(),
          highlightActiveLine(),
          keymap.of([
            ...defaultKeymap,
            ...historyKeymap,
            { key: "Mod-s", run: () => { void saveContent(); return true; } },
          ]),
          EditorView.lineWrapping,
          EditorView.theme({
            "&": {
              height: "100%",
              backgroundColor: "transparent",
              color: "var(--cg-text)",
              fontFamily: "var(--cg-font-mono)",
              fontSize: "0.86rem",
            },
            ".cm-scroller": { overflow: "auto", lineHeight: "1.45" },
            ".cm-content": {
              padding: "1lh 0",
              caretColor: "var(--cg-text)",
            },
            ".cm-cursor": { borderLeftColor: "var(--cg-text)" },
            ".cm-line": { padding: "0 1ch" },
            ".cm-gutters": {
              backgroundColor: "var(--cg-panel)",
              color: "var(--cg-muted)",
              borderRight: "1px solid var(--cg-line)",
            },
            ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--cg-text) 5%, transparent)" },
            ".cm-activeLineGutter": { backgroundColor: "color-mix(in srgb, var(--cg-text) 7%, transparent)" },
          }),
          language,
        ],
      }),
      parent: host,
    });
    editor.focus();
  }

  async function responseError(response: Response): Promise<string> {
    const text = await response.text().catch(() => "");
    try {
      const parsed = JSON.parse(text) as { error?: unknown };
      if (typeof parsed.error === "string" && parsed.error) return parsed.error;
    } catch {
      // Plain-text endpoints (static fallbacks) have no JSON envelope.
    }
    return text || `HTTP ${response.status}`;
  }

  async function writeContent(next: string): Promise<void> {
    const response = await fetch("/api/file", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: filePath, content: next }),
    });
    if (!response.ok) throw new Error(await responseError(response));
  }

  async function saveContent(): Promise<void> {
    if (!editor || missing || busy) return;
    busy = "save";
    error = "";
    const next = editor.state.doc.toString();
    try {
      await writeContent(next);
      content = next;
      status = "Saved";
      playFlash(saveButton, "ok");
    } catch (cause) {
      error = `Save failed: ${cause instanceof Error ? cause.message : String(cause)}`;
      status = "Could not save file";
      playFlash(saveButton, "error");
    } finally {
      busy = null;
    }
  }

  async function createFile(): Promise<void> {
    if (!missing || busy) return;
    busy = "create";
    error = "";
    const next = configTemplateForPath(filePath);
    try {
      await writeContent(next);
      missing = false;
      content = next;
      status = "Created";
      await tick();
      createEditor();
      playFlash(host, "ok");
    } catch (cause) {
      error = `Create failed: ${cause instanceof Error ? cause.message : String(cause)}`;
      status = "Could not create file";
      playFlash(createButton, "error");
    } finally {
      busy = null;
    }
  }

  async function deleteFile(): Promise<void> {
    if (missing || busy) return;
    if (!window.confirm(`Delete ${filePath}?`)) return;
    busy = "delete";
    error = "";
    try {
      const query = new URLSearchParams({ path: filePath });
      const response = await fetch(`/api/file?${query}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await responseError(response));
      missing = true;
      content = "";
      editor?.destroy();
      editor = null;
      status = "Deleted";
      playFlash(deleteButton, "ok");
    } catch (cause) {
      error = `Delete failed: ${cause instanceof Error ? cause.message : String(cause)}`;
      status = "Could not delete file";
      playFlash(deleteButton, "error");
    } finally {
      busy = null;
    }
  }

  async function copyContent(): Promise<void> {
    if (missing || busy) return;
    try {
      await navigator.clipboard.writeText(editor?.state.doc.toString() ?? content);
      status = "Copied to clipboard";
      playFlash(copyButton, "ok");
    } catch (cause) {
      status = `Copy failed: ${cause instanceof Error ? cause.message : String(cause)}`;
      playFlash(copyButton, "error");
    }
  }

  function closePage(): void {
    window.close();
    window.setTimeout(() => {
      if (!window.closed) {
        status = "This tab cannot be closed by script; use the browser tab bar.";
        playFlash(closeButton, "error");
      }
    }, 120);
  }

  function downloadContent(): void {
    if (missing || busy) return;
    try {
      const blob = new Blob([editor?.state.doc.toString() ?? content], {
        type: isScript ? "text/javascript" : "text/plain",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName || "code-graph.config.jsonc";
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status = "Downloaded";
      playFlash(downloadButton, "ok");
    } catch (cause) {
      status = `Download failed: ${cause instanceof Error ? cause.message : String(cause)}`;
      playFlash(downloadButton, "error");
    }
  }
</script>

<main class="config-page">
  {#if missing}
    <div class="config-missing">
      <button
        class="config-create"
        type="button"
        aria-label="Create file"
        aria-busy={busy === "create"}
        title={busy === "create" ? "Creating…" : `Create ${filePath}`}
        disabled={busy === "create"}
        bind:this={createButton}
        onclick={() => void createFile()}
      >
        {#if busy === "create"}
          <span class="config-spinner" aria-hidden="true"></span>
        {:else}
          +
        {/if}
      </button>
      <p class="config-missing-hint">
        This path does not exist. Click + to create the file.
      </p>
      {#if error}<p class="error compact" role="alert">{error}</p>{/if}
    </div>
  {:else if error}
    <p class="error compact">{error}</p>
  {:else}
    <div class="config-workbench">
      <div class="config-editor" bind:this={host} aria-label={`Editor for ${fileName}`}></div>
    </div>
  {/if}

  <header class="config-head">
    <div>
      <p class="config-dir" title={filePath}>{directory}</p>
      <h1 title={filePath}>{fileName || "Config"}</h1>
      {#if showStatus}
        <p class="config-status-inline" role="status">{status}</p>
      {/if}
    </div>
    <div class="config-actions">
      <button
        class="vscode-button secondary config-icon"
        type="button"
        aria-label="Save"
        aria-keyshortcuts="Control+S Meta+S"
        aria-busy={busy === "save"}
        title={busy === "save" ? "Saving…" : "Save on the code-graph host (Ctrl+S)"}
        disabled={missing || busy !== null}
        bind:this={saveButton}
        onclick={() => void saveContent()}
      >
        {#if busy === "save"}<span class="config-spinner" aria-hidden="true"></span>{:else}💾{/if}
      </button>
      <button
        class="vscode-button secondary config-icon"
        type="button"
        aria-label="Copy"
        title="Copy to clipboard"
        disabled={missing || busy !== null}
        bind:this={copyButton}
        onclick={() => void copyContent()}
      >📋</button>
      <button
        class="vscode-button secondary config-icon"
        type="button"
        aria-label="Download"
        title="Download this file"
        disabled={missing || busy !== null}
        bind:this={downloadButton}
        onclick={downloadContent}
      >📥</button>
      <button
        class="vscode-button secondary config-icon"
        type="button"
        aria-label="Delete"
        aria-busy={busy === "delete"}
        title={busy === "delete" ? "Deleting…" : "Delete this file"}
        disabled={missing || busy !== null}
        bind:this={deleteButton}
        onclick={() => void deleteFile()}
      >
        {#if busy === "delete"}<span class="config-spinner" aria-hidden="true"></span>{:else}🗑{/if}
      </button>
      {#if canClose}
        <button
          class="vscode-button secondary config-icon"
          type="button"
          aria-label="Close"
          title="Close this tab"
          bind:this={closeButton}
          onclick={closePage}
        >×</button>
      {/if}
    </div>
  </header>

</main>
