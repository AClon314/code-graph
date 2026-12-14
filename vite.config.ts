import { execFile } from "node:child_process";
import { readFile, stat, unlink, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin, type ProxyOptions } from "vite";

import { globalConfigRoot } from "./src/lib/config";

const execFileAsync = promisify(execFile);
const GLOBAL_CONFIG_ROOT = globalConfigRoot(process.env, process.platform);

async function readRequestBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Only the layered Code Graph config files may be read or edited here. */
const CONFIG_FILE_NAME = /^\.?code-graph\.config\.(?:jsonc|css|mjs|js|json)$/i;

/** Dev/preview file endpoint for Code Graph config files (HTML must not be transformed). */
function filesPlugin(): Plugin {
  const workspace = resolve(process.env.CODE_GRAPH_WORKSPACE_ROOT ?? process.cwd());
  const globalRoot = GLOBAL_CONFIG_ROOT;
  const handler = async (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void,
  ): Promise<void> => {
    if (!req.url) {
      next();
      return;
    }
    const requestUrl = new URL(req.url, "http://code-graph.local");
    if (requestUrl.pathname === "/api/restart-cbm") {
      if ((req.method ?? "GET") !== "POST") {
        res.statusCode = 405;
        res.end("method not allowed");
        return;
      }
      try {
        const script = fileURLToPath(new URL("./scripts/restart-cbm.mjs", import.meta.url));
        const port = process.env.CBM_PORT || "9749";
        await execFileAsync(process.execPath, [script], {
          timeout: 20_000,
          env: { ...process.env, CBM_PORT: port, CBM_AUTOSTART: "1" },
        });
        res.statusCode = 200;
        res.setHeader("content-type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ ok: true, port }));
      } catch (cause) {
        res.statusCode = 500;
        res.setHeader("content-type", "application/json; charset=utf-8");
        res.end(
          JSON.stringify({
            ok: false,
            error: cause instanceof Error ? cause.message : String(cause),
          }),
        );
      }
      return;
    }
    if (requestUrl.pathname !== "/api/file") {
      next();
      return;
    }
    const params = requestUrl.searchParams;
    const target = (requested: string): { absolute?: string; error?: string } => {
      const absolute = resolve(workspace, requested);
      const underWorkspace =
        absolute === workspace || absolute.startsWith(workspace + sep);
      const underGlobal =
        absolute === globalRoot || absolute.startsWith(globalRoot + sep);
      if (!underWorkspace && !underGlobal) {
        return { error: "path outside workspace or global config" };
      }
      if (!CONFIG_FILE_NAME.test(basename(absolute))) {
        return { error: "only code-graph.config.* files are allowed" };
      }
      return { absolute };
    };
    if ((req.method ?? "GET") === "POST") {
      try {
        const payload = JSON.parse(await readRequestBody(req)) as {
          path?: unknown;
          global?: unknown;
          content?: unknown;
        };
        if (
          typeof payload.path !== "string" ||
          typeof payload.content !== "string"
        ) {
          res.statusCode = 400;
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: "path and content are required" }));
          return;
        }
        const resolved = target(payload.path);
        if (!resolved.absolute) {
          res.statusCode = 403;
          res.end(resolved.error ?? "path is not an allowed code-graph config file");
          return;
        }
        const { absolute } = resolved;
        // Creation follows mkdir semantics: the immediate parent must already
        // exist. writeFile itself never creates folders.
        const parent = await stat(dirname(absolute)).catch(() => null);
        if (!parent?.isDirectory()) {
          throw new Error(`Parent directory does not exist: ${dirname(absolute)}`);
        }
        await writeFile(absolute, payload.content, "utf8");
        res.statusCode = 200;
        res.setHeader("content-type", "application/json; charset=utf-8");
        res.setHeader("cache-control", "no-store");
        res.end(JSON.stringify({ saved: true, path: absolute }));
      } catch (cause) {
        res.statusCode = 500;
        res.setHeader("content-type", "application/json; charset=utf-8");
        res.end(
          JSON.stringify({
            error: cause instanceof Error ? cause.message : String(cause),
          }),
        );
      }
      return;
    }
    if ((req.method ?? "GET") === "DELETE") {
      const requested = params.get("path") ?? "";
      const resolved = target(requested);
      if (!resolved.absolute) {
        res.statusCode = 403;
        res.end(resolved.error ?? "path is not an allowed code-graph config file");
        return;
      }
      const { absolute } = resolved;
      try {
        await unlink(absolute);
        res.statusCode = 200;
        res.setHeader("content-type", "application/json; charset=utf-8");
        res.setHeader("cache-control", "no-store");
        res.end(JSON.stringify({ deleted: true, path: absolute }));
      } catch (cause) {
        const code = (cause as NodeJS.ErrnoException).code;
        res.statusCode = code === "ENOENT" ? 404 : 500;
        res.setHeader("content-type", "application/json; charset=utf-8");
        res.end(
          JSON.stringify({
            error: cause instanceof Error ? cause.message : String(cause),
          }),
        );
      }
      return;
    }
    if ((req.method ?? "GET") !== "GET") {
      res.statusCode = 405;
      res.end("method not allowed");
      return;
    }
    const requested = params.get("path") ?? "";
    const resolved = target(requested);
    if (!resolved.absolute) {
      res.statusCode = 403;
      res.end(resolved.error ?? "path is not an allowed code-graph config file");
      return;
    }
    const { absolute } = resolved;
    try {
      const text = await readFile(absolute, "utf8");
      // The browser host imports code-graph.config.mjs through this endpoint.
      res.setHeader(
        "content-type",
        /\.m?js$/i.test(absolute)
          ? "text/javascript; charset=utf-8"
          : /\.css$/i.test(absolute)
            ? "text/css; charset=utf-8"
            : "text/plain; charset=utf-8",
      );
      res.setHeader("cache-control", "no-store");
      res.end(text);
    } catch {
      if (params.has("optional")) {
        res.statusCode = 200;
        res.setHeader("cache-control", "no-store");
        res.end("");
        return;
      }
      res.statusCode = 404;
      res.end("file not found");
    }
  };
  return {
    name: "code-graph-files",
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig(({ mode }) => {
  const standalone = mode === "development" || mode === "web";
  const host = fileURLToPath(
    new URL(
      standalone
        ? "./src/extension/hosts/browser.ts"
        : "./src/extension/hosts/webview.ts",
      import.meta.url,
    ),
  );
  const cbmProxy: ProxyOptions = {
    target: process.env.CBM_HTTP ?? "http://127.0.0.1:9749",
    changeOrigin: true,
    // cbm treats a different localhost port as a different principal. The
    // dev/preview proxy is same-origin for the browser, so do not forward the
    // Vite origin as a cross-origin request.
    configure: (proxy) => {
      proxy.on("proxyReq", (proxyReq) => {
        proxyReq.removeHeader("origin");
      });
    },
  };

  return {
    plugins: [svelte(), filesPlugin()],
    define: {
      // The browser host has no Node `process`; bake the caller's cwd in so
      // copied absolute paths are meaningful in `bun run web`.
      __CODE_GRAPH_WORKSPACE_ROOT__: JSON.stringify(
        process.env.CODE_GRAPH_WORKSPACE_ROOT ?? process.cwd(),
      ),
      __CODE_GRAPH_GLOBAL_CONFIG__: JSON.stringify(GLOBAL_CONFIG_ROOT),
    },
    resolve: {
      alias: [
        { find: "#host", replacement: host },
        // Deep package files (worker, WASM glue/asset) are not in the package
        // exports map. Resolve them to source so Vite can emit the WASM asset.
        {
          find: /^@openedges\/elk-layout\/(.*)$/,
          replacement: `${resolve("node_modules/@openedges/elk-layout")}/$1`,
        },
      ],
    },
    server: {
      host: "0.0.0.0",
      allowedHosts: true,
      port: 5173,
      // code-server/e2e profiles symlink this repo into themselves. Following
      // that link makes the watcher walk its own output tree forever (CPU/OOM).
      watch: {
        ignored: ["**/.code-server/**", "**/out/**", "**/.git/**"],
        followSymlinks: false,
      },
      proxy: {
        "/api": cbmProxy,
        "/rpc": cbmProxy,
      },
    },
    preview: {
      host: "0.0.0.0",
      allowedHosts: true,
      proxy: {
        "/api": cbmProxy,
        "/rpc": cbmProxy,
      },
    },
    worker: {
      // The Rust ELK worker dynamically imports its WASM glue, so it must be
      // emitted as an ES module worker rather than the default IIFE bundle.
      format: "es",
    },
    build: {
      outDir: standalone ? "out/dist/web" : "out/dist/webview",
      emptyOutDir: true,
      // The code-server harness debugs this bundle in Chrome DevTools.
      sourcemap: true,
      rollupOptions: {
        input: fileURLToPath(
          new URL(standalone ? "./index.html" : "./src/main.ts", import.meta.url),
        ),
        output: {
          entryFileNames: "assets/webview.js",
          chunkFileNames: "assets/[name].js",
          assetFileNames: (assetInfo) =>
            assetInfo.name?.endsWith(".css")
              ? "assets/webview.css"
              : "assets/[name][extname]",
        },
      },
    },
  };
});
