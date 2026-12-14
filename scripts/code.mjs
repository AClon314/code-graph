#!/usr/bin/env node
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

import { findCommand, isMain, repoRootFrom, run, runBun } from "./lib/cli.mjs";
import { startCbm } from "./lib/cbm-service.mjs";

const BUILD_OUTPUTS = ["out/dist/webview/assets/webview.js", "out/dist/extension.cjs"];
const BUILD_INPUTS = ["src", "index.html", "package.json", "tsconfig.json", "vite.config.ts"];

function listFiles(path) {
  const files = [];
  let stat;
  try {
    stat = statSync(path);
  } catch {
    return files;
  }
  if (stat.isFile()) {
    files.push(path);
    return files;
  }
  if (!stat.isDirectory()) return files;
  for (const entry of readdirSync(path)) {
    files.push(...listFiles(join(path, entry)));
  }
  return files;
}

/** Mirrors the shell `find ... -newer` build-staleness check. */
export function needsBuild({ root, env = process.env } = {}) {
  if (env.CODE_GRAPH_FORCE_BUILD === "1") return true;
  if (env.CODE_GRAPH_SKIP_BUILD === "1") return false;

  const extension = join(root, BUILD_OUTPUTS[1]);
  for (const output of BUILD_OUTPUTS) {
    if (!existsSync(join(root, output))) return true;
  }
  const extensionMtime = statSync(extension).mtimeMs;
  for (const input of BUILD_INPUTS) {
    for (const file of listFiles(join(root, input))) {
      if (statSync(file).mtimeMs > extensionMtime) return true;
    }
  }
  return false;
}

export function resolveWorkspace(value, callerCwd = process.cwd()) {
  return isAbsolute(value) ? value : resolve(callerCwd, value);
}

export function replaceExtensionLink({ root, extensionsDir, name, symlink = symlinkSync }) {
  const link = join(extensionsDir, name);
  try {
    const current = lstatSync(link);
    if (!current.isSymbolicLink()) {
      throw new Error(`extension path exists and is not a symlink: ${link}`);
    }
    unlinkSync(link);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  symlink(root, link, process.platform === "win32" ? "junction" : "dir");
  return link;
}

export function codeSettings(argv = [], env = process.env, callerCwd = process.cwd()) {
  const publicFlag = argv.includes("--public");
  const host = publicFlag ? "0.0.0.0" : env.HOST || "127.0.0.1";
  const auth = publicFlag ? "password" : env.AUTH || "none";
  const password = env.PASSWORD || (publicFlag ? "cbm" : "");
  return {
    publicFlag,
    serverArgs: argv.filter((arg) => arg !== "--public"),
    workspace: resolveWorkspace(env.WORKSPACE || callerCwd, callerCwd),
    host,
    port: env.PORT || "8080",
    auth,
    password,
  };
}

function isLoopback(host) {
  return ["127.0.0.1", "localhost", "::1", "[::1]"].includes(host);
}

export async function runCode({
  root,
  argv = process.argv.slice(2),
  env = process.env,
  callerCwd = process.cwd(),
  runCommand = run,
  runBunCommand = runBun,
  start = startCbm,
  log = console,
} = {}) {
  const base = root ?? repoRootFrom(import.meta.url);
  const codeServer = findCommand("code-server", env);
  if (!codeServer) {
    log.error("error: code-server is not installed or not on PATH");
    log.error("       install it first; bun run code has no test-web fallback");
    const error = new Error("code-server not found");
    error.exitCode = 127;
    throw error;
  }

  const settings = codeSettings(argv, env, callerCwd);
  if (settings.password) env.PASSWORD = settings.password;
  if (settings.auth === "none" && !isLoopback(settings.host)) {
    log.error(`warning: code-server is binding ${settings.host} with --auth none`);
    log.error("         set AUTH=password and PASSWORD=... for non-loopback access");
  }

  const cert = join(base, "out/certs/pub.pem");
  const key = join(base, "out/certs/key.pem");
  try {
    await runBunCommand(["run", "lazy_mkcert"], { cwd: base, env });
  } catch {
    if (existsSync(cert) && existsSync(key)) {
      log.error("warning: lazy_mkcert failed; using existing certificate in out/certs");
    } else {
      log.error(
        "warning: lazy_mkcert failed and out/certs is incomplete; code-server will use its own TLS settings",
      );
    }
  }

  if (needsBuild({ root: base, env })) {
    await runBunCommand(["run", "build:webview"], { cwd: base, env });
    await runBunCommand(["run", "build:extension"], { cwd: base, env });
  } else {
    log.error("== build up to date (use CODE_GRAPH_FORCE_BUILD=1 to rebuild)");
  }

  const manifest = JSON.parse(readFileSync(join(base, "package.json"), "utf8"));
  const name = `${manifest.publisher}.${manifest.name}-${manifest.version}`;
  const extensionsDir = env.CODE_SERVER_EXTENSIONS_DIR || join(base, ".code-server/extensions");
  const dataDir = env.CODE_SERVER_DATA_DIR || join(base, ".code-server/data");
  mkdirSync(extensionsDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  replaceExtensionLink({ root: base, extensionsDir, name });

  const certArgs = [];
  if (existsSync(cert) && existsSync(key)) {
    certArgs.push("--cert", cert, "--cert-key", key);
  } else {
    log.error("warning: no generated certificate in out/certs; code-server will use its own TLS settings");
  }

  await start({ repo: base, env, log });

  await runCommand(
    codeServer,
    [
      "--bind-addr",
      `${settings.host}:${settings.port}`,
      "--auth",
      settings.auth,
      ...certArgs,
      "--user-data-dir",
      dataDir,
      "--extensions-dir",
      extensionsDir,
      "--disable-telemetry",
      "--disable-update-check",
      "--ignore-last-opened",
      ...settings.serverArgs,
      settings.workspace,
    ],
    { cwd: base, env },
  );
}

async function main() {
  try {
    await runCode();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/code-server not found/.test(message)) console.error(message);
    process.exitCode = error?.exitCode ?? 1;
  }
}

if (isMain(import.meta.url)) await main();
