import {
  DEFAULT_CONFIG,
  type ExtensionApi,
  type ExtensionConfig,
  type SourceLocation,
} from "../api";
import { requestCbm } from "../../lib/cbm-request";
import { JumpClient } from "../../lib/jump/client";
import {
  backendConfig,
  configPaths,
  resolveProjectConfig,
  symbolFilterConfig,
} from "../../lib/config";
import { updateConfigText, type ConfigPatch } from "../../lib/config-write";

/**
 * Standalone `vite dev` host. It keeps the previous behaviour: jump through
 * the local JSON-RPC bridge instead of a real editor API.
 */
const STORAGE_PREFIX = "code-graph.";

function localStore(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function createExtensionApi(): ExtensionApi {
  const jump = new JumpClient();
  const memory = new Map<string, unknown>();
  const warned = new Set<string>();
  return {
    runtime: "browser",
    async getConfig(requestedBackend?: ExtensionConfig["backend"]) {
      const env = import.meta.env;
      const envSource =
        env.VITE_SOURCE === "cbm" || env.VITE_SOURCE === "computed"
          ? env.VITE_SOURCE
          : undefined;
      const envBackend =
        env.VITE_BACKEND === "scip" || env.VITE_BACKEND === "cbm"
          ? env.VITE_BACKEND
          : undefined;
      const workspaceRoot =
        env.VITE_WORKSPACE_ROOT ??
        (typeof __CODE_GRAPH_WORKSPACE_ROOT__ === "string"
          ? __CODE_GRAPH_WORKSPACE_ROOT__
          : "");
      const globalRoot =
        typeof __CODE_GRAPH_GLOBAL_CONFIG__ === "string"
          ? __CODE_GRAPH_GLOBAL_CONFIG__
          : "__global";
      const readConfigFile = async (path: string): Promise<string | null> => {
        const query = new URLSearchParams({ path, optional: "1" });
        const response = await fetch(`/api/file?${query}`, { cache: "no-store" });
        return response.ok ? response.text() : null;
      };
      const resolvedConfig = await resolveProjectConfig(
        workspaceRoot,
        readConfigFile,
        globalRoot,
      );
      const backend =
        requestedBackend ??
        envBackend ??
        resolvedConfig.config.defaults?.backend ??
        DEFAULT_CONFIG.backend;
      const source =
        envSource ??
        resolvedConfig.config.defaults?.source ??
        DEFAULT_CONFIG.source;
      const envProject = env.VITE_PROJECT;
      const projectOverride = envProject
        ? backend === "scip"
          ? env.VITE_SCIP_PROJECT ??
            (envProject.endsWith("-scip") ? envProject : `${envProject}-scip`)
          : envProject
        : undefined;
      const resolvedBackend = backendConfig(resolvedConfig.config, backend);
      for (const warning of resolvedConfig.warnings) {
        if (warned.has(warning)) continue;
        warned.add(warning);
        console.warn(`[code-graph] ${warning}`);
      }
      const paths = resolvedConfig.paths;
      const globalPaths = configPaths(workspaceRoot, globalRoot).global;
      const fileUrl = (path: string, optional = false) => {
        const query = new URLSearchParams({ path });
        if (optional) query.set("optional", "1");
        return `/api/file?${query}`;
      };
      const nodeRendererUrl = fileUrl(paths.renderer);
      const styleUrls = paths.css.map((path) => fileUrl(path, true));
      return {
        backend,
        source,
        cbmBaseUrl:
          env.VITE_CBM_BASE ??
          (typeof location === "undefined" ? DEFAULT_CONFIG.cbmBaseUrl : location.origin),
        project:
          projectOverride ||
          resolvedBackend.project ||
          DEFAULT_CONFIG.project,
        symbolEntry:
          env.VITE_SYMBOL_ENTRY ??
          resolvedBackend.symbolEntry ??
          DEFAULT_CONFIG.symbolEntry,
        workspaceRoot,
        configPath: env.VITE_CONFIG_PATH ?? paths.jsonc,
        cssPath: env.VITE_CSS_PATH ?? paths.workspaceCss,
        nodeRendererPath: paths.renderer,
        globalConfigPath: globalPaths?.jsonc ?? "",
        globalCssPath: globalPaths?.css ?? "",
        globalRendererPath: globalPaths?.renderer ?? "",
        config: resolvedConfig.config,
        styleUrls,
        ignoredConfigPaths: resolvedConfig.ignored,
        configWarnings: resolvedConfig.warnings,
        symbolFilter: symbolFilterConfig(resolvedConfig.config),
        nodeRendererUrl,
      } satisfies ExtensionConfig;
    },
    async writeConfig(path: string, patch: ConfigPatch) {
      // The web e2e suite must not rewrite the checked-in workspace config.
      if (import.meta.env.VITE_CONFIG_WRITE === "0") return;
      const query = new URLSearchParams({ path, optional: "1" });
      const existing = await fetch(`/api/file?${query}`, { cache: "no-store" });
      const text = existing.ok ? await existing.text() : "";
      const response = await fetch("/api/file", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path, content: updateConfigText(text, patch) }),
      });
      if (!response.ok) {
        throw new Error(`write ${path}: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`);
      }
    },
    async fetchCbm(request) {
      const base =
        import.meta.env.VITE_CBM_BASE ??
        (typeof location === "undefined" ? DEFAULT_CONFIG.cbmBaseUrl : location.origin);
      return requestCbm(base, request);
    },
    async openSettings(query) {
      console.info(`[code-graph] open settings: ${query}`);
    },
    async restartCbm() {
      const response = await fetch("/api/restart-cbm", {
        method: "POST",
        headers: { accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`restart cbm-http: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`);
      }
    },
    async openLocation(location: SourceLocation) {
      await jump.send({
        project: location.project ?? DEFAULT_CONFIG.project,
        path: location.path,
        line: Math.max(1, location.line ?? 1),
        column: location.column,
        symbol: location.symbol,
        source: "gui",
      });
    },
    setStatus(message) {
      console.info(`[code-graph] ${message}`);
    },
    async readStorage(key) {
      const store = localStore();
      if (!store) return memory.get(key);
      try {
        const raw = store.getItem(`${STORAGE_PREFIX}${key}`);
        return raw ? (JSON.parse(raw) as unknown) : undefined;
      } catch (cause) {
        console.warn(`[code-graph] storage read failed: ${key}`, cause);
        return undefined;
      }
    },
    async writeStorage(key, value) {
      const store = localStore();
      if (!store) {
        memory.set(key, value);
        return;
      }
      try {
        store.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(value));
      } catch (cause) {
        console.warn(`[code-graph] storage write failed: ${key}`, cause);
      }
    },
  };
}
