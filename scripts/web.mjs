#!/usr/bin/env node
import { isMain, repoRootFrom, runBun } from "./lib/cli.mjs";
import { startCbm } from "./lib/cbm-service.mjs";

export function webSettings(argv = [], env = process.env) {
  const publicFlag = argv.includes("--public");
  return {
    publicFlag,
    host: publicFlag ? "0.0.0.0" : env.WEB_HOST || "127.0.0.1",
    port: env.WEB_PORT || "5173",
    viteArgs: argv.filter((arg) => arg !== "--public"),
  };
}

export async function runWeb({
  root,
  argv = process.argv.slice(2),
  env = process.env,
  start = startCbm,
  run = runBun,
  log = console,
} = {}) {
  const base = root ?? repoRootFrom(import.meta.url);
  const settings = webSettings(argv, env);
  await start({ repo: base, env, log });
  await run(
    ["x", "vite", "--host", settings.host, "--port", settings.port, ...settings.viteArgs],
    { cwd: base, env },
  );
}

async function main() {
  try {
    await runWeb();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (isMain(import.meta.url)) await main();
