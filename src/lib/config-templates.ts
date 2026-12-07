/** Starter contents for files created from the /input route. */
import { CSS_CONFIG_TEMPLATE, TEAM_CONFIG_TEMPLATE } from "./config";
import { DEFAULT_NODE_RENDERER } from "./node-renderer";

export const JSON_CONFIG_TEMPLATE = `{
  "version": 1,
  "defaults": { "backend": "cbm", "source": "cbm" },
  "backends": {},
  "symbols": { "hide": [], "includeUnknown": true }
}
`;

/**
 * Pick a starter template from the target filename. Unknown names start empty;
 * `/api/file` already restricts creation to code-graph config files.
 */
export function configTemplateForPath(path: string): string {
  const name = path.split(/[\\/]/).at(-1)?.toLowerCase() ?? "";
  if (name.endsWith(".jsonc")) return TEAM_CONFIG_TEMPLATE;
  if (name.endsWith(".json")) return JSON_CONFIG_TEMPLATE;
  if (name.endsWith(".css")) return CSS_CONFIG_TEMPLATE;
  if (name.endsWith(".mjs") || name.endsWith(".js")) return DEFAULT_NODE_RENDERER;
  return "";
}
