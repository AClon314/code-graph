#!/usr/bin/env node
import { capture, isMain, repoRootFrom } from "./lib/cli.mjs";
import { startCbm } from "./lib/cbm-service.mjs";

export function parseLsofPids(output) {
  return String(output ?? "")
    .split(/\s+/)
    .map((value) => Number.parseInt(value, 10))
    .filter((value) => Number.isInteger(value) && value > 0);
}

export function parseNetstatListeners(output, port) {
  const pids = new Set();
  for (const line of String(output ?? "").split(/\r?\n/)) {
    const tokens = line.trim().split(/\s+/);
    if (tokens.length < 5 || tokens[0]?.toUpperCase() !== "TCP") continue;
    const local = tokens[1] ?? "";
    const state = tokens.at(-2)?.toUpperCase();
    if (state !== "LISTENING" || !local.endsWith(`:${port}`)) continue;
    const pid = Number.parseInt(tokens.at(-1) ?? "", 10);
    if (Number.isInteger(pid) && pid > 0) pids.add(pid);
  }
  return [...pids];
}

export async function listListenerPids(
  port,
  { platform = process.platform, env = process.env, captureCommand = capture } = {},
) {
  if (platform === "win32") {
    try {
      const { stdout } = await captureCommand("netstat", ["-ano", "-p", "tcp"], {
        env,
        timeoutMs: 5000,
      });
      return parseNetstatListeners(stdout, port);
    } catch {
      return [];
    }
  }
  try {
    const { stdout } = await captureCommand(
      "lsof",
      ["-ti", `tcp:${port}`, "-sTCP:LISTEN"],
      { env, timeoutMs: 5000 },
    );
    return parseLsofPids(stdout);
  } catch {
    return [];
  }
}

export function killPids(pids) {
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // The listener may already be gone; restarting is still safe.
    }
  }
}

export async function restartCbm({
  repo,
  env = process.env,
  platform = process.platform,
  captureCommand = capture,
  kill = killPids,
  start = startCbm,
  list = listListenerPids,
  sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms)),
  log = console,
} = {}) {
  if (!repo) throw new Error("restartCbm requires a repository root");
  const port = env.CBM_PORT || "9749";
  const pids = await list(port, { platform, env, captureCommand });
  if (pids.length > 0) {
    kill(pids);
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const remaining = await list(port, { platform, env, captureCommand });
      if (remaining.length === 0) break;
      await sleep(100);
    }
  }
  env.CBM_PORT = port;
  env.CBM_AUTOSTART = "1";
  log.error(`== restarting cbm on :${port}`);
  return start({ repo, env, log });
}

async function main() {
  try {
    await restartCbm({ repo: repoRootFrom(import.meta.url) });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (isMain(import.meta.url)) await main();
