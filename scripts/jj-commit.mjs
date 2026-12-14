#!/usr/bin/env node
import { isMain, repoRootFrom, run, runBun } from "./lib/cli.mjs";

export async function jjCommit(
  args = [],
  { root, env = process.env, runCheck = runBun, runCommand = run } = {},
) {
  const base = root ?? repoRootFrom(import.meta.url);
  const options = { cwd: base, env };
  await runCheck(["run", "check:commit"], options);
  await runCommand("jj", ["commit", ...args], options);
}

async function main() {
  try {
    await jjCommit(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (isMain(import.meta.url)) await main();
