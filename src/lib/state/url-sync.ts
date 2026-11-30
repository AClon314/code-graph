import { formatGraphUrl, parseGraphPath } from "../graph/url-state";
import type { GraphUiState } from "./code-graph";
import { applyGlobalPathToState } from "./symbol-path-entry";

/** Apply the shareable path; view/layout preferences live in host storage. */
export function applyGraphUrlToState(state: GraphUiState, search: string): void {
  const raw = parseGraphPath(search);
  if (!raw) return;
  // Browsers split a raw `#` into the fragment. Accept that hand-written form
  // and canonicalize it on the next sync.
  const fragment =
    typeof window === "undefined" ? "" : decodeURIComponent(window.location.hash.slice(1));
  const path = !raw.includes("#") && fragment ? `${raw}#${fragment}` : raw;
  applyGlobalPathToState(state, path);
}

/** Write the canonical `?path=` address without navigating. */
export function syncGraphUrl(state: GraphUiState): void {
  if (typeof window === "undefined") return;
  const current = new URLSearchParams(window.location.search);
  const extras = new URLSearchParams();
  for (const key of ["theme"]) {
    const value = current.get(key);
    if (value) extras.set(key, value);
  }
  const extra = extras.toString();
  const nextSearch = `${formatGraphUrl(state.setup.path)}${extra ? `&${extra}` : ""}`;
  // A raw `#symbol` is consumed into `path`; keep unrelated anchors only.
  const hash = state.setup.path.includes("#") ? "" : window.location.hash;
  if (window.location.search !== nextSearch || hash !== window.location.hash) {
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${nextSearch}${hash}`,
    );
  }
}
