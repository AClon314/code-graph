import {
  DEFAULT_CONFIG,
  type ExtensionApi,
  type ExtensionConfig,
  type SourceLocation,
} from "../api";
import { requestCbm } from "../../lib/cbm-request";
import { NODE_RENDERER_FILE } from "../../lib/node-renderer";
import {
  CSS_CONFIG_FILE,
  TEAM_CONFIG_FILE,
  backendConfig,
  resolveProjectConfig,
  symbolFilterConfig,
} from "../../lib/config";
import { updateConfigText, type ConfigPatch } from "../../lib/config-write";

interface FreshEditor {
  openFile(path: string, line: number, column: number): void;
  readFile?(path: string): string | null;
  writeFile?(path: string, content: string): void;
  setStatus(message: string): void;
}

declare function getEditor(): FreshEditor;

type FreshGlobals = {
  CODE_NAV_ROOT?: string;
  CODE_NAV_BACKEND?: "cbm" | "scip";
  CODE_NAV_PROJECT?: string;
  CODE_NAV_SYMBOL_ENTRY?: string;
  CODE_NAV_SOURCE?: ExtensionConfig["source"];
  CODE_NAV_CONFIG?: string;
  CODE_NAV_GLOBAL_CONFIG?: string;
  CODE_NAV_GLOBAL_CSS?: string;
  CODE_NAV_GLOBAL_RENDERER?: string;
  CODE_NAV_CBM_BASE?: string;
  CODE_NAV_UI_STATE?: string;
};

/**
 * Fresh/QuickJS implementation. The plugin is bundled to a single file; this
 * module is the only host included in that bundle.
 */
export function createExtensionApi(): ExtensionApi {
  let cache: Record<string, unknown> | null = null;
  const memory = new Map<string, unknown>();
  const warned = new Set<string>();
  const readFile = (path: string): string | null => {
    try {
      return getEditor().readFile?.(path) ?? null;
    } catch {
      return null;
    }
  };
  return {
    runtime: "fresh",
    async getConfig(requestedBackend?: ExtensionConfig["backend"]) {
      const globals = globalThis as unknown as FreshGlobals;
      const root = globals.CODE_NAV_ROOT ?? "";
      const globalConfig = globals.CODE_NAV_GLOBAL_CONFIG ?? "";
      const globalRoot = globalConfig.replace(/[\\/][^\\/]*$/, "");
      const resolvedConfig = root
        ? await resolveProjectConfig(root, readFile, globalRoot || undefined)
        : null;
      const backend =
        requestedBackend ??
        globals.CODE_NAV_BACKEND ??
        resolvedConfig?.config.defaults?.backend ??
        DEFAULT_CONFIG.backend;
      for (const warning of resolvedConfig?.warnings ?? []) {
        if (warned.has(warning)) continue;
        warned.add(warning);
        console.warn(`[code-graph] ${warning}`);
      }
      const resolvedBackend = resolvedConfig
        ? backendConfig(resolvedConfig.config, backend)
        : null;
      const paths = resolvedConfig?.paths;
      return {
        backend,
        source:
          globals.CODE_NAV_SOURCE ??
          resolvedConfig?.config.defaults?.source ??
          DEFAULT_CONFIG.source,
        cbmBaseUrl: cbmBase(),
        project:
          resolvedBackend?.project ||
          globals.CODE_NAV_PROJECT ||
          DEFAULT_CONFIG.project,
        symbolEntry:
          resolvedBackend?.symbolEntry ||
          globals.CODE_NAV_SYMBOL_ENTRY ||
          DEFAULT_CONFIG.symbolEntry,
        config: resolvedConfig?.config ?? {},
        workspaceRoot: root,
        configPath: globals.CODE_NAV_CONFIG ?? paths?.jsonc ?? TEAM_CONFIG_FILE,
        cssPath: paths?.workspaceCss ?? CSS_CONFIG_FILE,
        nodeRendererPath: paths?.renderer ?? NODE_RENDERER_FILE,
        globalConfigPath: globals.CODE_NAV_GLOBAL_CONFIG ?? "",
        globalCssPath: globals.CODE_NAV_GLOBAL_CSS ?? "",
        globalRendererPath: globals.CODE_NAV_GLOBAL_RENDERER ?? "",
        styleUrls: [],
        ignoredConfigPaths: resolvedConfig?.ignored ?? [],
        configWarnings: resolvedConfig?.warnings ?? [],
        symbolFilter: symbolFilterConfig(resolvedConfig?.config ?? {}),
        nodeRendererUrl: "",
      };
    },
    async writeConfig(path: string, patch: ConfigPatch) {
      const editor = getEditor();
      if (!editor.writeFile) throw new Error("editor cannot write config");
      editor.writeFile(path, updateConfigText(readFile(path) ?? "", patch));
    },
    async fetchCbm(request) {
      return requestCbm(cbmBase(), request);
    },
    async openSettings(query) {
      getEditor().setStatus("Code Graph: configure " + query + " in your settings");
    },
    async restartCbm() {
      throw new Error("restart cbm-http from the terminal in Fresh");
    },
    async openLocation(location) {
      const target = resolvePath(location);
      getEditor().openFile(
        target,
        Math.max(1, Math.trunc(location.line ?? 1)),
        Math.max(1, Math.trunc(location.column ?? 1)),
      );
    },
    setStatus(message) {
      getEditor().setStatus(message);
    },
    async readStorage(key) {
      const values = await readStateFile();
      return values ? values[key] : memory.get(key);
    },
    async writeStorage(key, value) {
      const values = (await readStateFile()) ?? {};
      values[key] = value;
      cache = values;
      memory.set(key, value);
      writeStateFile(values);
    },
  };

  function statePath(): string {
    const globals = globalThis as unknown as FreshGlobals;
    if (globals.CODE_NAV_UI_STATE) return globals.CODE_NAV_UI_STATE;
    if (globals.CODE_NAV_GLOBAL_CONFIG) {
      return globals.CODE_NAV_GLOBAL_CONFIG.replace(/[^/\\]+$/, "ui-state.json");
    }
    const root = globals.CODE_NAV_ROOT;
    return root ? `${root.replace(/\/+$/, "")}/.code-graph-ui.json` : ".code-graph-ui.json";
  }

  async function readStateFile(): Promise<Record<string, unknown> | null> {
    if (cache) return cache;
    try {
      const text = getEditor().readFile?.(statePath());
      if (!text) return null;
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
      cache = parsed as Record<string, unknown>;
      return cache;
    } catch (cause) {
      console.debug("[code-graph] storage read failed", cause);
      return null;
    }
  }

  function writeStateFile(values: Record<string, unknown>): void {
    const editor = getEditor();
    if (!editor.writeFile) return;
    try {
      editor.writeFile(statePath(), JSON.stringify(values, null, 2) + "\n");
    } catch (cause) {
      console.debug("[code-graph] storage write failed", cause);
    }
  }
}

function cbmBase(): string {
  const globals = globalThis as unknown as FreshGlobals;
  return globals.CODE_NAV_CBM_BASE || DEFAULT_CONFIG.cbmBaseUrl;
}

function resolvePath(location: SourceLocation): string {
  if (location.path.startsWith("/")) return location.path;
  const globals = globalThis as unknown as FreshGlobals;
  const root = globals.CODE_NAV_ROOT;
  if (!root) return location.path;
  return `${root.replace(/\/+$/, "")}/${location.path}`;
}
