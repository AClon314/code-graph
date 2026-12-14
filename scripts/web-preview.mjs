#!/usr/bin/env node
import { isMain, repoRootFrom, runBun } from "./lib/cli.mjs";
import { startCbm } from "./lib/cbm-service.mjs";

export function previewSettings(argv = [], env = process.env) {
  return {
    host: env.WEB_HOST || "0.0.0.0",
    port: env.WEB_PORT || "5173",
    viteArgs: argv,
  };
}

export async function runWebPreview({
  root,
  argv = process.argv.slice(2),
  env = process.env,
  start = startCbm,
  run = runBun,
  log = console,
} = {}) {
  const base = root ?? repoRootFrom(import.meta.url);
  const settings = previewSettings(argv, env);
  await start({ repo: base, env, log });
  await run(["run", "build:web"], { cwd: base, env });
  await run(
    [
      "x",
      "vite",
      "preview",
      "--mode",
      "web",
      "--host",
      settings.host,
      "--port",
      settings.port,
      ...settings.viteArgs,
    ],
    { cwd: base, env },
  );
}

async function main() {
  try {
    await runWebPreview();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (isMain(import.meta.url)) await main();
