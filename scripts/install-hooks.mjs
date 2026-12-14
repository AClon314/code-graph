#!/usr/bin/env node
import { chmodSync } from "node:fs";
import { join } from "node:path";

import { isMain, repoRootFrom, run } from "./lib/cli.mjs";

export async function installHooks({
  root,
  chmod = chmodSync,
  runCommand = run,
  env = process.env,
  platform = process.platform,
} = {}) {
  const base = root ?? repoRootFrom(import.meta.url);
  for (const hook of [".githooks/pre-commit", ".githooks/pre-push"]) {
    try {
      chmod(join(base, hook), 0o755);
    } catch (error) {
      // Windows has no executable bit; Git for Windows invokes the hook via sh.
      if (platform !== "win32") throw error;
    }
  }
  await runCommand("git", ["-C", base, "config", "core.hooksPath", ".githooks"], {
    cwd: base,
    env,
  });
  console.log(`installed git hooks: ${base}/.githooks`);
  console.log("jj users: run scripts/jj-commit.mjs or scripts/jj-push.mjs");
}

async function main() {
  try {
    await installHooks();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (isMain(import.meta.url)) await main();
