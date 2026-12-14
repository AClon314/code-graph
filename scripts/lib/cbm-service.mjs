import { closeSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";

import { capture, findCommand, spawnCommand } from "./cli.mjs";

const DEFAULT_CBM_PORT = "9749";
const KEEPER_SCRIPT = `
const { spawn } = require("node:child_process");
const [command, ...args] = process.argv.slice(1);
const shell = process.platform === "win32" && /[.](?:cmd|bat)$/i.test(command);
const child = spawn(command, args, { shell, stdio: ["pipe", "inherit", "inherit"] });
child.on("error", (error) => {
  console.error(error);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0));
});
`;

export function parseUiPort(output) {
  const lines = String(output ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const last = lines.at(-1) ?? "";
  return last.replace(/\s+/g, "") || DEFAULT_CBM_PORT;
}

export function cbmUrl(port) {
  return `http://127.0.0.1:${port}`;
}

export async function probeCbm(base, timeoutMs = 1000) {
  try {
    const response = await fetch(`${base}/api/ui-config`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function resolveCbmPort({ bin, env = process.env, captureCommand = capture } = {}) {
  if (env.CBM_PORT) return env.CBM_PORT;
  if (!bin) return DEFAULT_CBM_PORT;
  try {
    const { stdout } = await captureCommand(bin, ["config", "get", "ui_port"], {
      env,
      timeoutMs: 5000,
      allowNonZero: true,
    });
    return parseUiPort(stdout);
  } catch {
    return DEFAULT_CBM_PORT;
  }
}

function spawnDetachedCbm({ bin, port, repo, env, spawn = spawnCommand }) {
  mkdirSync(join(repo, "out"), { recursive: true });
  const logPath = join(repo, "out", "cbm.log");
  const logFd = openSync(logPath, "w");
  try {
    const child = spawn(process.execPath, ["-e", KEEPER_SCRIPT, bin, "--ui=true", `--port=${port}`], {
      cwd: repo,
      env,
      detached: true,
      stdio: ["ignore", logFd, logFd],
      windowsHide: true,
    });
    child.unref();
    return child;
  } finally {
    closeSync(logFd);
  }
}

/**
 * Start the cbm UI listener when available and export CBM_PORT/CBM_HTTP into
 * `env`. A detached keeper process holds cbm's stdin pipe so the listener
 * survives this script (the shell used `sleep | cbm` for the same reason).
 */
export async function startCbm({
  repo,
  env = process.env,
  log = console,
  probe = probeCbm,
  captureCommand = capture,
  spawn = spawnCommand,
} = {}) {
  if (!repo) throw new Error("startCbm requires a repository root");
  const configured = env.CBM_BIN || "codebase-memory-mcp";
  const bin = findCommand(configured, env);
  const port = await resolveCbmPort({ bin, env, captureCommand });
  const http = cbmUrl(port);
  env.CBM_PORT = port;
  env.CBM_HTTP = http;

  if ((env.CBM_AUTOSTART || "1") !== "1") {
    log.error(`== cbm autostart disabled; using ${http}`);
    return { port, http, started: false };
  }

  if (!bin) {
    log.error("warning: codebase-memory-mcp not found; cbm will not be started");
    log.error("         install it with: bun i -g codebase-memory-mcp@0.12.1");
    return { port, http, started: false };
  }

  if (await probe(http, 1000)) {
    log.error(`== cbm already running on :${port}`);
    return { port, http, started: false };
  }

  log.error(`== starting cbm on :${port} (log: out/cbm.log)`);
  spawnDetachedCbm({ bin, port, repo, env, spawn });

  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (await probe(http, 1000)) {
      log.error(`== cbm ready: ${http}/`);
      return { port, http, started: true };
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 200));
  }
  log.error("warning: cbm did not become healthy; see out/cbm.log");
  return { port, http, started: true };
}
