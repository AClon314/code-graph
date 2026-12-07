/**
 * Layered configuration shared by the VS Code host, Fresh plugin, web host and
 * Bun-side scripts.
 *
 * Layer order (lowest to highest):
 *   global config dir        `$XDG_CONFIG_HOME/code-graph/` (Linux default)
 *   workspace config         `<workspace>/code-graph.config.*`
 *                            or `<workspace>/.code-graph.config.*`
 *
 * The visible and hidden workspace files are alternatives at the same level:
 * when both exist only the hidden file is read. JSONC merges global + that one
 * workspace file; CSS loads global + the chosen workspace file; the renderer
 * uses hidden > visible > global. The result is never written back. When no
 * workspace JSONC exists, the visible config, CSS and default renderer are
 * created.
 */

import { DEFAULT_NODE_RENDERER, NODE_RENDERER_FILE } from "./node-renderer";
import { symbolKindOf } from "./graph/symbol-kind";
import type { GraphGranularity, GraphTreeBy } from "./graph/projection";
import type { GraphRenderer, LayoutAlgorithm } from "./graph/url-state";
import type { NeighborhoodDirection } from "./graph/neighborhood";
import type { CopyMode, DetailMode, SaveMode } from "./ai-context";

export type ConfigBackend = "cbm" | "scip";
export type ConfigLayer = "global" | "workspace";

export interface BackendConfig {
  project?: string;
  symbolEntry?: string;
}

export interface DefaultsConfig {
  backend?: ConfigBackend;
  source?: "computed" | "cbm";
}

export interface SymbolFilterConfig {
  /** Canonical symbol kinds to hide; unknown labels stay visible. */
  hide?: string[];
  includeUnknown?: boolean;
}

export interface GraphConfig {
  /** Omit for the full reachable graph. */
  depth?: number;
  direction?: NeighborhoodDirection;
  layout?: LayoutAlgorithm;
  renderer?: GraphRenderer;
  granularity?: GraphGranularity;
  treeBy?: GraphTreeBy;
}

export interface UiConfig {
  copyMode?: CopyMode;
  saveMode?: SaveMode;
  detailMode?: DetailMode;
}

export interface ProjectConfig {
  /** Schema version for future migrations; absent means v1. */
  version?: number;
  defaults?: DefaultsConfig;
  backends?: Partial<Record<ConfigBackend, BackendConfig>>;
  graph?: GraphConfig;
  symbols?: SymbolFilterConfig;
  ui?: UiConfig;
}

export interface ConfigSource {
  path: string;
  layer: ConfigLayer;
  found: boolean;
}

export interface LoadedProjectConfig {
  config: ProjectConfig;
  sources: ConfigSource[];
  /** Files that exist but lost the visible/hidden workspace decision. */
  ignored: string[];
  /** Human-readable diagnostics; hosts decide where to log them. */
  warnings: string[];
}

export interface ResolvedProjectConfig extends LoadedProjectConfig {
  paths: {
    /** Effective workspace JSONC (hidden when present, otherwise visible). */
    jsonc: string;
    /** Existing stylesheets in cascade order: global, then workspace. */
    css: string[];
    /** Effective workspace CSS path; may not exist yet. */
    workspaceCss: string;
    /** Effective renderer (hidden > visible > global). */
    renderer: string;
  };
}

export interface ConfigPathSet {
  jsonc: string;
  css: string;
  renderer: string;
}

export interface ConfigPaths {
  global: ConfigPathSet | null;
  visible: ConfigPathSet;
  hidden: ConfigPathSet;
}

export const CONFIG_BASENAME = "code-graph.config";
export const TEAM_CONFIG_FILE = `${CONFIG_BASENAME}.jsonc`;
export const PERSONAL_CONFIG_FILE = `.${CONFIG_BASENAME}.jsonc`;
export const CSS_CONFIG_FILE = `${CONFIG_BASENAME}.css`;
export const PERSONAL_CSS_CONFIG_FILE = `.${CONFIG_BASENAME}.css`;
export const PERSONAL_RENDERER_FILE = `.${CONFIG_BASENAME}.mjs`;
export const GLOBAL_CONFIG_DIR_NAME = "code-graph";

export const TEAM_CONFIG_TEMPLATE = `{
  "version": 1,
  "defaults": {
    "backend": "cbm",
    "source": "cbm"
  },
  "backends": {
    // "cbm": { "project": "my-cbm-project" },
    // "scip": { "project": "my-scip-project" }
  },
  "symbols": {
    "hide": [],
    "includeUnknown": true
  }
}
`;

export const CSS_CONFIG_TEMPLATE = `/*
 * Code Graph style overrides. Spacing and typography have separate knobs:
 *
 * :root {
 *   --code-graph-ui-scale: 1;       // spacing / chrome (normalized default)
 *   --code-graph-font-size: 17px;   // text only
 * }
 */
`;

export class ProjectConfigError extends Error {
  readonly path: string;

  constructor(path: string, message: string, cause?: unknown) {
    super(`${path}: ${message}`, { cause });
    this.name = "ProjectConfigError";
    this.path = path;
  }
}

function joinPath(root: string, name: string): string {
  const base = root.replace(/[/\\]+$/, "");
  return `${base}/${name}`;
}

function pathSet(root: string): ConfigPathSet {
  return {
    jsonc: joinPath(root, TEAM_CONFIG_FILE),
    css: joinPath(root, CSS_CONFIG_FILE),
    renderer: joinPath(root, NODE_RENDERER_FILE),
  };
}

function hiddenPathSet(root: string): ConfigPathSet {
  return {
    jsonc: joinPath(root, PERSONAL_CONFIG_FILE),
    css: joinPath(root, PERSONAL_CSS_CONFIG_FILE),
    renderer: joinPath(root, PERSONAL_RENDERER_FILE),
  };
}

/** Global config directory, without touching `node:os` in the browser bundle. */
export function globalConfigRoot(
  env: Record<string, string | undefined>,
  platform = "linux",
): string {
  const home = env.HOME || env.USERPROFILE || "";
  let base: string;
  if (platform === "darwin") {
    base = joinPath(home, "Library/Application Support");
  } else if (platform === "win32") {
    base = env.APPDATA || joinPath(home, "AppData/Roaming");
  } else {
    base = env.XDG_CONFIG_HOME || joinPath(home, ".config");
  }
  return joinPath(base, GLOBAL_CONFIG_DIR_NAME);
}

/** Canonical global + workspace paths. */
export function configPaths(root: string, globalRoot?: string): ConfigPaths {
  return {
    global: globalRoot ? pathSet(globalRoot) : null,
    visible: pathSet(root),
    hidden: hiddenPathSet(root),
  };
}

/** Project-only paths, kept for callers that only need the workspace pair. */
export function projectConfigPaths(root: string): { visible: string; hidden: string } {
  const paths = configPaths(root);
  return { visible: paths.visible.jsonc, hidden: paths.hidden.jsonc };
}

/** Absolute path of the canonical renderer for a workspace. */
export function nodeRendererPath(root: string): string {
  return joinPath(root, NODE_RENDERER_FILE);
}

/** Pick the effective renderer: hidden > visible > global. */
export async function resolveNodeRendererPath(
  root: string,
  readFile: (path: string) => string | null | Promise<string | null>,
  globalRoot?: string,
): Promise<string> {
  const paths = configPaths(root, globalRoot);
  const candidates = [
    paths.hidden.renderer,
    paths.visible.renderer,
    paths.global?.renderer,
  ].filter((path): path is string => Boolean(path));

  for (const path of candidates) {
    try {
      const text = await readFile(path);
      if (text !== null && text.trim() !== "") return path;
    } catch {
      // An unreadable candidate behaves like a missing one.
    }
  }
  return paths.visible.renderer;
}

function isNonEmpty(text: string | null): text is string {
  return text !== null && text.trim() !== "";
}

function addIgnored(
  ignored: string[],
  warnings: string[],
  ignoredPath: string,
  selectedPath: string,
): void {
  if (!ignored.includes(ignoredPath)) ignored.push(ignoredPath);
  const warning = `ignoring ${ignoredPath} because ${selectedPath} exists`;
  if (!warnings.includes(warning)) warnings.push(warning);
}

async function readText(
  readFile: (path: string) => string | null | Promise<string | null>,
  path: string | undefined,
): Promise<string | null> {
  if (!path) return null;
  try {
    return await readFile(path);
  } catch {
    return null;
  }
}

/**
 * Load global + one workspace JSONC layer.
 *
 * The visible `code-graph.config.jsonc` and hidden `.code-graph.config.jsonc`
 * are alternatives at the same level, not two layers: when both exist only
 * the hidden file is read. There is no cross-file merge between them.
 */
export async function loadProjectConfig(
  root: string,
  readFile: (path: string) => string | null | Promise<string | null>,
  globalRoot?: string,
): Promise<LoadedProjectConfig> {
  const paths = configPaths(root, globalRoot);
  const sources: ConfigSource[] = [];
  const ignored: string[] = [];
  const warnings: string[] = [];
  let merged: ProjectConfig = {};

  const parse = async (path: string, text: string): Promise<ProjectConfig> => {
    let parsed: unknown;
    try {
      parsed = parseJsonc(text);
    } catch (cause) {
      throw new ProjectConfigError(path, "invalid JSONC", cause);
    }
    if (!isRecord(parsed)) {
      throw new ProjectConfigError(path, "top-level value must be an object");
    }
    return parsed as ProjectConfig;
  };

  if (paths.global) {
    const text = await readText(readFile, paths.global.jsonc);
    sources.push({ path: paths.global.jsonc, layer: "global", found: isNonEmpty(text) });
    if (isNonEmpty(text)) merged = mergeValue(merged, await parse(paths.global.jsonc, text)) as ProjectConfig;
  }

  const visible = await readText(readFile, paths.visible.jsonc);
  const hidden = await readText(readFile, paths.hidden.jsonc);
  const useHidden = isNonEmpty(hidden);
  const useVisible = !useHidden && isNonEmpty(visible);
  const workspacePath = useHidden ? paths.hidden.jsonc : paths.visible.jsonc;

  if (useHidden && isNonEmpty(visible)) {
    addIgnored(ignored, warnings, paths.visible.jsonc, paths.hidden.jsonc);
  }
  sources.push({
    path: workspacePath,
    layer: "workspace",
    found: useHidden || useVisible,
  });

  if (useHidden) {
    merged = mergeValue(merged, await parse(paths.hidden.jsonc, hidden)) as ProjectConfig;
  } else if (useVisible) {
    merged = mergeValue(merged, await parse(paths.visible.jsonc, visible)) as ProjectConfig;
  }

  return { config: merged, sources, ignored, warnings };
}

/** Resolve JSONC, CSS and renderer together with one workspace decision per file type. */
export async function resolveProjectConfig(
  root: string,
  readFile: (path: string) => string | null | Promise<string | null>,
  globalRoot?: string,
): Promise<ResolvedProjectConfig> {
  const loaded = await loadProjectConfig(root, readFile, globalRoot);
  const paths = configPaths(root, globalRoot);
  const ignored = [...loaded.ignored];
  const warnings = [...loaded.warnings];
  const css: string[] = [];

  const globalCss = await readText(readFile, paths.global?.css);
  if (globalCss !== null) css.push(paths.global!.css);

  const visibleCss = await readText(readFile, paths.visible.css);
  const hiddenCss = await readText(readFile, paths.hidden.css);
  const useHiddenCss = hiddenCss !== null;
  const workspaceCss = useHiddenCss ? paths.hidden.css : paths.visible.css;
  if (useHiddenCss && visibleCss !== null) {
    addIgnored(ignored, warnings, paths.visible.css, paths.hidden.css);
  }
  if (useHiddenCss) css.push(paths.hidden.css);
  else if (visibleCss !== null) css.push(paths.visible.css);

  const renderer = await resolveNodeRendererPath(root, readFile, globalRoot);
  const hiddenRenderer = await readText(readFile, paths.hidden.renderer);
  const visibleRenderer = await readText(readFile, paths.visible.renderer);
  if (isNonEmpty(hiddenRenderer) && isNonEmpty(visibleRenderer)) {
    addIgnored(ignored, warnings, paths.visible.renderer, paths.hidden.renderer);
  }

  const workspaceSource = loaded.sources.find(
    (source) => source.layer === "workspace" && source.found,
  );
  return {
    ...loaded,
    ignored,
    warnings,
    paths: {
      jsonc: workspaceSource?.path ?? paths.visible.jsonc,
      css,
      workspaceCss,
      renderer,
    },
  };
}

/** Read/merge all layers, creating project defaults only when no JSONC exists. */
export async function loadOrCreateProjectConfig(
  root: string,
  io: {
    readFile: (path: string) => string | null | Promise<string | null>;
    writeFile: (
      path: string,
      content: string,
    ) => void | boolean | Promise<void | boolean>;
  },
  globalRoot?: string,
): Promise<ResolvedProjectConfig> {
  const loaded = await loadProjectConfig(root, io.readFile, globalRoot);
  const hasWorkspace = loaded.sources.some(
    (source) => source.layer === "workspace" && source.found,
  );
  if (hasWorkspace) {
    await ensureNodeRenderer(root, loaded, io, globalRoot);
    return resolveProjectConfig(root, io.readFile, globalRoot);
  }

  try {
    const paths = configPaths(root, globalRoot);
    await io.writeFile(paths.visible.jsonc, TEAM_CONFIG_TEMPLATE);
    await io.writeFile(paths.visible.css, CSS_CONFIG_TEMPLATE);
  } catch {
    // Read-only or trusted-mode restrictions: use defaults rather than
    // failing the whole graph panel.
    await ensureNodeRenderer(root, loaded, io, globalRoot);
    return resolveProjectConfig(root, io.readFile, globalRoot);
  }
  await ensureNodeRenderer(root, loaded, io, globalRoot);
  return resolveProjectConfig(root, io.readFile, globalRoot);
}

async function ensureNodeRenderer(
  root: string,
  loaded: LoadedProjectConfig,
  io: {
    readFile: (path: string) => string | null | Promise<string | null>;
    writeFile: (path: string, content: string) => void | boolean | Promise<void | boolean>;
  },
  globalRoot?: string,
): Promise<void> {
  try {
    const path = await resolveNodeRendererPath(root, io.readFile, globalRoot);
    const existing = await io.readFile(path);
    if (!existing || !existing.trim()) await io.writeFile(path, DEFAULT_NODE_RENDERER);
  } catch {
    // Read-only workspaces keep the built-in SVG text fallback.
  }
}

/** Normalize the optional symbol filter section. */
export function symbolFilterConfig(
  config: ProjectConfig,
): { hide: string[]; includeUnknown: boolean } {
  return {
    hide: Array.isArray(config.symbols?.hide)
      ? [
          ...new Set(
            config.symbols.hide
              .filter((kind): kind is string => typeof kind === "string")
              .map((kind) => symbolKindOf(kind)),
          ),
        ]
      : [],
    includeUnknown: config.symbols?.includeUnknown !== false,
  };
}

/** Resolve project and graph root for one backend. */
export function backendConfig(
  config: ProjectConfig,
  backend: ConfigBackend,
): Required<Pick<BackendConfig, "project" | "symbolEntry">> & BackendConfig {
  const section = config.backends?.[backend] ?? {};
  return {
    ...section,
    project: section.project ?? "",
    symbolEntry: section.symbolEntry ?? "",
  };
}

/** Deep merge with `null` deleting keys and arrays replacing wholesale. */
export function mergeConfigs(base: ProjectConfig, override: ProjectConfig): ProjectConfig {
  return mergeValue(base, override) as ProjectConfig;
}

function mergeValue(base: unknown, override: unknown): unknown {
  if (override === null) return undefined;
  if (Array.isArray(override)) return override.map(cloneValue);
  if (isRecord(override)) {
    const output: Record<string, unknown> = isRecord(base) ? { ...base } : {};
    for (const [key, value] of Object.entries(override)) {
      if (value === null) {
        delete output[key];
        continue;
      }
      output[key] = mergeValue(output[key], value);
    }
    return output;
  }
  return override;
}

function cloneValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (isRecord(value)) {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) output[key] = cloneValue(item);
    return output;
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parse JSONC without pulling a parser dependency into the webview/Fresh bundle. */
export function parseJsonc(text: string): unknown {
  return JSON.parse(stripTrailingCommas(stripComments(text.replace(/^\uFEFF/, ""))));
}

function stripComments(text: string): string {
  let output = "";
  let index = 0;
  let inString = false;
  let escaped = false;
  while (index < text.length) {
    const char = text[index]!;
    const next = text[index + 1];
    if (inString) {
      output += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      index++;
      continue;
    }
    if (char === '"') {
      inString = true;
      output += char;
      index++;
      continue;
    }
    if (char === "/" && next === "/") {
      index += 2;
      while (index < text.length && text[index] !== "\n") index++;
      output += "\n";
      continue;
    }
    if (char === "/" && next === "*") {
      index += 2;
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) {
        if (text[index] === "\n") output += "\n";
        index++;
      }
      index += 2;
      output += " ";
      continue;
    }
    output += char;
    index++;
  }
  return output;
}

function stripTrailingCommas(text: string): string {
  let output = "";
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (inString) {
      output += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      output += char;
      continue;
    }
    if (char === ",") {
      let lookahead = index + 1;
      while (lookahead < text.length && /\s/.test(text[lookahead]!)) lookahead++;
      if (text[lookahead] === "}" || text[lookahead] === "]") continue;
    }
    output += char;
  }
  return output;
}
