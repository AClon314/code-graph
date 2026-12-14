import { spawn } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Resolve a repository path from a file in scripts/ (depth 1) or scripts/lib/ (depth 2). */
export function repoRootFrom(metaUrl, depth = 1) {
  return resolve(dirname(fileURLToPath(metaUrl)), ...Array.from({ length: depth }, () => ".."));
}

export function isExecutable(file) {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function commandExtensions(env) {
  if (process.platform !== "win32") return [""];
  return (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
    .split(";")
    .map((ext) => ext.trim())
    .filter(Boolean);
}

/** Find a command on PATH. On Windows this honours PATHEXT and returns .cmd/.bat files too. */
export function findCommand(command, env = process.env) {
  if (!command) return undefined;
  const hasPath = isAbsolute(command) || command.includes("/") || command.includes("\\");
  if (hasPath) {
    if (isExecutable(command)) return command;
    if (process.platform === "win32" && !/\.[^\\/]+$/.test(command)) {
      for (const ext of commandExtensions(env)) {
        const candidate = command + ext;
        if (isExecutable(candidate)) return candidate;
      }
    }
    return existsSync(command) ? command : undefined;
  }

  const searchPath = env.PATH ?? env.Path ?? "";
  for (const directory of searchPath.split(delimiter)) {
    if (!directory) continue;
    for (const ext of commandExtensions(env)) {
      const candidate = join(directory, command + ext);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return undefined;
}

export function hasCommand(command, env = process.env) {
  return Boolean(findCommand(command, env));
}

export function bunCommand(env = process.env) {
  if (env.BUN) {
    const configured = findCommand(env.BUN, env);
    if (configured) return configured;
  }
  const executable = process.execPath;
  if (/(?:^|[\\/])bun(?:\.exe)?$/i.test(executable) && isExecutable(executable)) {
    return executable;
  }
  return findCommand("bun", env) ?? "bun";
}

/**
 * Spawn with inherited stdio. `.cmd`/`.bat` shims need shell mode on Windows;
 * real executables stay shell-free so arguments are never re-parsed.
 */
export function spawnCommand(command, args, options = {}) {
  const env = options.env ?? process.env;
  const resolved = findCommand(command, env) ?? command;
  const shell = process.platform === "win32" && /\.(?:cmd|bat)$/i.test(resolved);
  const executable = shell && /\s/.test(resolved) ? `"${resolved}"` : resolved;
  return spawn(executable, args, {
    cwd: options.cwd,
    env,
    stdio: options.stdio ?? "inherit",
    detached: options.detached ?? false,
    windowsHide: options.windowsHide ?? false,
    shell,
  });
}

/** Run a command to completion and reject with its exit code on failure. */
export function run(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawnCommand(command, args, options);
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) {
        resolvePromise(0);
        return;
      }
      const suffix = code === null ? signal : String(code);
      reject(new Error(`${command} ${args.join(" ")} exited with ${suffix}`));
    });
  });
}

/** Capture stdout/stderr without a shell. */
export function capture(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawnCommand(command, args, {
      ...options,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = options.timeoutMs
      ? setTimeout(() => {
          child.kill();
          reject(new Error(`${command} timed out`));
        }, options.timeoutMs)
      : undefined;
    child.stdout?.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", (error) => {
      if (timer) clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code) => {
      if (timer) clearTimeout(timer);
      if (code === 0 || options.allowNonZero) {
        resolvePromise({ stdout, stderr, code });
        return;
      }
      const error = new Error(`${command} exited with ${code ?? "signal"}`);
      error.stdout = stdout;
      error.stderr = stderr;
      error.code = code;
      reject(error);
    });
  });
}

export function runBun(args, options = {}) {
  return run(bunCommand(options.env), args, options);
}

export function isMain(metaUrl) {
  const entry = process.argv[1];
  if (!entry) return false;
  return pathToFileURL(resolve(entry)).href === metaUrl;
}
