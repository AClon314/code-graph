/** Minimal JSONC writer that preserves comments and unrelated formatting. */
import { applyEdits, modify } from "jsonc-parser/lib/esm/main.js";

export type ConfigPatch = Record<string, unknown>;

/** Strip reactive proxies before structured-clone/postMessage boundaries. */
export function plainConfigPatch(value: ConfigPatch): ConfigPatch {
  const clone = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(clone);
    if (item && typeof item === "object") {
      return Object.fromEntries(
        Object.entries(item as Record<string, unknown>).map(([key, child]) => [key, clone(child)]),
      );
    }
    return item;
  };
  return clone(value) as ConfigPatch;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function flatten(
  value: Record<string, unknown>,
  prefix: string[] = [],
): Array<{ path: string[]; value: unknown }> {
  const entries: Array<{ path: string[]; value: unknown }> = [];
  for (const [key, child] of Object.entries(value)) {
    if (isPlainObject(child)) {
      entries.push(...flatten(child, [...prefix, key]));
    } else {
      entries.push({ path: [...prefix, key], value: child });
    }
  }
  return entries;
}

/**
 * Apply a nested patch to JSONC text. An `undefined` leaf removes the key;
 * `null` is written as an explicit JSON null.
 */
export function updateConfigText(text: string, patch: ConfigPatch): string {
  let next = text.trim() ? text : "{}\n";
  for (const entry of flatten(patch)) {
    const edits = modify(next, entry.path, entry.value, {
      formattingOptions: { insertSpaces: true, tabSize: 2 },
    });
    next = applyEdits(next, edits);
  }
  return next;
}
