/** Browser/worker entries are exposed via files, not the package exports map. */
declare module "@openedges/elk-layout/js/index.browser.js" {
  import ELK from "@openedges/elk-layout";
  export default ELK;
}

declare module "@openedges/elk-layout/js/elk-api.js" {
  import ELK from "@openedges/elk-layout";
  export default ELK;
}

declare module "@openedges/elk-layout/dist/wasm/org_eclipse_elk_wasm.js" {
  export function layout_json(graph: string, options: string): string;
  export function known_layout_algorithms(): string;
  export function known_layout_options(): string;
  export function known_layout_categories(): string;
  export default function init(
    input?: { module_or_path?: string | URL } | string | URL,
  ): Promise<unknown>;
}

declare module "@openedges/elk-layout/dist/wasm/org_eclipse_elk_wasm_bg.wasm?url" {
  const url: string;
  export default url;
}

declare module "*?worker&url" {
  const url: string;
  export default url;
}
