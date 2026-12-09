/**
 * Worker entry for @openedges/elk-layout.
 *
 * Vite's dependency optimizer points the package's WASM URL at a virtual file
 * that is not served in dev. Import the glue and `?url` asset directly instead,
 * then use the package's small elkjs-compatible API protocol.
 */
import ELKApi from "@openedges/elk-layout/js/elk-api.js";
import * as elkWasm from "@openedges/elk-layout/dist/wasm/org_eclipse_elk_wasm.js";
import initElk from "@openedges/elk-layout/dist/wasm/org_eclipse_elk_wasm.js";
import wasmUrl from "@openedges/elk-layout/dist/wasm/org_eclipse_elk_wasm_bg.wasm?url";
import type { ElkNode } from "./elk-types";

interface LayoutRequest {
  id: number;
  cmd: "register" | "layout" | "algorithms" | "options" | "categories";
  graph?: ElkNode;
  layoutOptions?: Record<string, string>;
  options?: { logging?: boolean; measureExecutionTime?: boolean };
}

const ready = initElk({ module_or_path: wasmUrl });


const backend = {
  async layout_json(graph: string, options: string): Promise<string> {
    await ready;
    return elkWasm.layout_json(graph, options);
  },
  async known_layout_algorithms(): Promise<string> {
    await ready;
    return elkWasm.known_layout_algorithms();
  },
  async known_layout_options(): Promise<string> {
    await ready;
    return elkWasm.known_layout_options();
  },
  async known_layout_categories(): Promise<string> {
    await ready;
    return elkWasm.known_layout_categories();
  },
};
const elk = new ELKApi({ backend });

function reply(id: number, data: unknown): void {
  self.postMessage({ id, data });
}

function fail(id: number, cause: unknown): void {
  self.postMessage({
    id,
    error: cause instanceof Error ? cause.message : String(cause),
  });
}

self.onmessage = async (event: MessageEvent<LayoutRequest>) => {
  const request = event.data;
  try {
    switch (request.cmd) {
      case "register":
        reply(request.id, true);
        return;
      case "layout": {
        const result = await elk.layout(request.graph ?? { id: "code-graph" }, {
          layoutOptions: request.layoutOptions,
          ...request.options,
        });
        reply(request.id, result);
        return;
      }
      case "algorithms":
        reply(request.id, await elk.knownLayoutAlgorithms());
        return;
      case "options":
        reply(request.id, await elk.knownLayoutOptions());
        return;
      case "categories":
        reply(request.id, await elk.knownLayoutCategories());
        return;
      default:
        fail(request.id, new Error(`unknown ELK worker command: ${String(request.cmd)}`));
    }
  } catch (cause) {
    fail(request.id, cause);
  }
};
