#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { isMain, repoRootFrom } from "./lib/cli.mjs";

const CHECKS = [
  {
    file: "out/dist/webview/assets/webview.js",
    contains: ["acquireVsCodeApi"],
    absent: ["getEditor", "9752", "node:child_process", "codebase-memory-mcp"],
  },
  {
    file: "out/dist/extension.cjs",
    contains: ["codeGraph.open", "node:child_process"],
    absent: ["acquireVsCodeApi", "getEditor"],
  },
  {
    file: "out/fresh-plugin/code-graph.js",
    contains: ["getEditor"],
    absent: ["acquireVsCodeApi", "vscode.window", "node:child_process"],
  },
];

export function verifyRuntime({ root, readFile = readFileSync } = {}) {
  const base = root ?? repoRootFrom(import.meta.url);
  const errors = [];
  for (const check of CHECKS) {
    const path = join(base, check.file);
    let text;
    try {
      text = String(readFile(path, "utf8"));
    } catch {
      errors.push(`missing build output: ${check.file}`);
      continue;
    }
    for (const needle of check.contains) {
      if (!text.includes(needle)) errors.push(`expected '${needle}' in ${check.file}`);
    }
    for (const needle of check.absent) {
      if (text.includes(needle)) {
        errors.push(`unexpected '${needle}' in ${check.file} (runtime was not tree-shaken)`);
      }
    }
  }
  return errors;
}

async function main() {
  const errors = verifyRuntime();
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exitCode = 1;
    return;
  }
  console.log("runtime split OK: webview / vscode / fresh");
}

if (isMain(import.meta.url)) await main();
