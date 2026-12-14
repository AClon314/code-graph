#!/usr/bin/env node
import { isMain, repoRootFrom, run, runBun } from "./lib/cli.mjs";

export async function jjPush(
  args = [],
  { root, env = process.env, runCheck = runBun, runCommand = run } = {},
) {
  const base = root ?? repoRootFrom(import.meta.url);
  const options = { cwd: base, env };
  await runCheck(["run", "check:push"], options);
  await runCommand("jj", ["git", "push", ...args], options);
}

async function main() {
  try {
    await jjPush(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (isMain(import.meta.url)) await main();
