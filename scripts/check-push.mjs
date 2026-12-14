#!/usr/bin/env node
import { hasCommand, isMain, repoRootFrom, runBun } from "./lib/cli.mjs";

export async function checkPush({
  root,
  env = process.env,
  run = runBun,
  has = hasCommand,
  log = console,
} = {}) {
  const base = root ?? repoRootFrom(import.meta.url);
  const options = { cwd: base, env };
  await run(["run", "check:commit"], options);
  await run(["run", "test:web"], options);

  const fresh = env.FRESH_BIN || "fresh";
  if (has(fresh, env)) {
    await run(["run", "test:fresh"], options);
  } else {
    log.error("warning: fresh not found; skipping tests/fresh");
  }

  if (has("code-server", env)) {
    await run(["run", "test:vscode"], options);
  } else {
    log.error("warning: code-server not found; skipping tests/vscode");
  }
}

async function main() {
  try {
    await checkPush();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (isMain(import.meta.url)) await main();
