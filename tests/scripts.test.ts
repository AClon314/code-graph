import { afterEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const load = (path: string) => import(new URL(path, import.meta.url).href);
const cli = (await load("../scripts/lib/cli.mjs")) as any;
const cbm = (await load("../scripts/lib/cbm-service.mjs")) as any;
const verify = (await load("../scripts/verify-runtime.mjs")) as any;
const checkPushModule = (await load("../scripts/check-push.mjs")) as any;
const restart = (await load("../scripts/restart-cbm.mjs")) as any;
const install = (await load("../scripts/install-hooks.mjs")) as any;
const web = (await load("../scripts/web.mjs")) as any;
const preview = (await load("../scripts/web-preview.mjs")) as any;
const code = (await load("../scripts/code.mjs")) as any;
const jjCommitModule = (await load("../scripts/jj-commit.mjs")) as any;
const jjPushModule = (await load("../scripts/jj-push.mjs")) as any;

const tempDirs: string[] = [];
function tempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "cg-scripts-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("script command helpers", () => {
  test("findCommand resolves an absolute executable and bunCommand prefers the running runtime", () => {
    expect(cli.findCommand(process.execPath, { PATH: "" })).toBe(process.execPath);
    expect(cli.bunCommand({ PATH: "", BUN: process.execPath })).toBe(process.execPath);
    expect(cli.hasCommand("definitely-not-on-path", { PATH: "" })).toBe(false);
  });
});

describe("cbm service", () => {
  test("parses the port the same way the shell did", () => {
    expect(cbm.parseUiPort("9749\n")).toBe("9749");
    expect(cbm.parseUiPort(" 9749 \n 9751 \n")).toBe("9751");
    expect(cbm.parseUiPort("9 7 5 1")).toBe("9751");
    expect(cbm.parseUiPort("")).toBe("9749");
    expect(cbm.cbmUrl("9751")).toBe("http://127.0.0.1:9751");
  });

  test("CBM_PORT wins and config failures fall back to 9749", async () => {
    expect(
      await cbm.resolveCbmPort({ bin: "/bin/cbm", env: { CBM_PORT: "9751" }, captureCommand: async () => {
        throw new Error("must not run");
      } }),
    ).toBe("9751");
    expect(
      await cbm.resolveCbmPort({
        bin: "/bin/cbm",
        env: {},
        captureCommand: async () => ({ stdout: "9749\n9752\n" }),
      }),
    ).toBe("9752");
    expect(
      await cbm.resolveCbmPort({
        bin: "/bin/cbm",
        env: {},
        captureCommand: async () => {
          throw new Error("missing");
        },
      }),
    ).toBe("9749");
  });

  test("autostart disabled still exports the configured URL", async () => {
    const env: Record<string, string> = {
      CBM_AUTOSTART: "0",
      CBM_PORT: "9751",
      CBM_BIN: process.execPath,
    };
    const messages: string[] = [];
    let probed = false;
    const result = await cbm.startCbm({
      repo: tempRepo(),
      env,
      log: { error: (message: string) => messages.push(message) },
      probe: async () => {
        probed = true;
        return true;
      },
    });
    expect(result).toEqual({ port: "9751", http: "http://127.0.0.1:9751", started: false });
    expect(probed).toBe(false);
    expect(env.CBM_HTTP).toBe("http://127.0.0.1:9751");
    expect(messages).toEqual(["== cbm autostart disabled; using http://127.0.0.1:9751"]);
  });

  test("an already healthy listener is reused", async () => {
    const env: Record<string, string> = {
      CBM_AUTOSTART: "1",
      CBM_PORT: "9751",
      CBM_BIN: process.execPath,
    };
    const messages: string[] = [];
    let spawned = false;
    const result = await cbm.startCbm({
      repo: tempRepo(),
      env,
      log: { error: (message: string) => messages.push(message) },
      probe: async () => true,
      spawn: () => {
        spawned = true;
      },
    });
    expect(result.started).toBe(false);
    expect(spawned).toBe(false);
    expect(messages).toEqual(["== cbm already running on :9751"]);
  });

  test("a missing binary warns without spawning", async () => {
    const env: Record<string, string> = {
      CBM_AUTOSTART: "1",
      CBM_PORT: "9751",
      CBM_BIN: "definitely-not-on-path",
      PATH: "",
    };
    const messages: string[] = [];
    let spawned = false;
    const result = await cbm.startCbm({
      repo: tempRepo(),
      env,
      log: { error: (message: string) => messages.push(message) },
      spawn: () => {
        spawned = true;
      },
    });
    expect(result.started).toBe(false);
    expect(spawned).toBe(false);
    expect(messages).toEqual([
      "warning: codebase-memory-mcp not found; cbm will not be started",
      "         install it with: bun i -g codebase-memory-mcp@0.12.1",
    ]);
  });

  test("a new listener is detached with a keeper and polled until healthy", async () => {
    const repo = tempRepo();
    const env: Record<string, string> = {
      CBM_AUTOSTART: "1",
      CBM_PORT: "9751",
      CBM_BIN: process.execPath,
    };
    const spawned: any[] = [];
    const messages: string[] = [];
    let probes = 0;
    const result = await cbm.startCbm({
      repo,
      env,
      log: { error: (message: string) => messages.push(message) },
      probe: async () => {
        probes += 1;
        return probes > 1;
      },
      spawn: (command: string, args: string[], options: any) => {
        spawned.push({ command, args, options });
        return { unref() {} };
      },
    });
    expect(result.started).toBe(true);
    expect(env.CBM_HTTP).toBe("http://127.0.0.1:9751");
    expect(spawned).toHaveLength(1);
    expect(spawned[0].args).toContain("--ui=true");
    expect(spawned[0].args).toContain("--port=9751");
    expect(spawned[0].options.detached).toBe(true);
    expect(existsSync(join(repo, "out/cbm.log"))).toBe(true);
    expect(messages).toEqual([
      "== starting cbm on :9751 (log: out/cbm.log)",
      "== cbm ready: http://127.0.0.1:9751/",
    ]);
  });
});

describe("runtime verification", () => {
  test("accepts a correctly split runtime", () => {
    const root = process.cwd();
    const files: Record<string, string> = {
      [join(root, "out/dist/webview/assets/webview.js")]: "acquireVsCodeApi",
      [join(root, "out/dist/extension.cjs")]: "codeGraph.open node:child_process",
      [join(root, "out/fresh-plugin/code-graph.js")]: "getEditor",
    };
    expect(verify.verifyRuntime({ root, readFile: (path: string) => files[path] })).toEqual([]);
  });

  test("reports missing outputs, missing markers, and leaked code", () => {
    const errors = verify.verifyRuntime({
      root: process.cwd(),
      readFile: (path: string) => {
        if (path.endsWith("webview.js")) return "acquireVsCodeApi codebase-memory-mcp";
        if (path.endsWith("extension.cjs")) return "codeGraph.open acquireVsCodeApi";
        throw new Error("missing");
      },
    });
    expect(errors).toContain("missing build output: out/fresh-plugin/code-graph.js");
    expect(errors).toContain(
      "unexpected 'codebase-memory-mcp' in out/dist/webview/assets/webview.js (runtime was not tree-shaken)",
    );
    expect(errors).toContain("expected 'node:child_process' in out/dist/extension.cjs");
    expect(errors).toContain("unexpected 'acquireVsCodeApi' in out/dist/extension.cjs (runtime was not tree-shaken)");
  });
});

describe("push and git helpers", () => {
  test("check-push runs the fast checks before browser tests and skips missing tools", async () => {
    const calls: string[][] = [];
    const warnings: string[] = [];
    await checkPushModule.checkPush({
      root: "/repo",
      env: {},
      run: async (args: string[]) => calls.push(args),
      has: () => false,
      log: { error: (message: string) => warnings.push(message) },
    });
    expect(calls).toEqual([
      ["run", "check:commit"],
      ["run", "test:web"],
    ]);
    expect(warnings).toEqual([
      "warning: fresh not found; skipping tests/fresh",
      "warning: code-server not found; skipping tests/vscode",
    ]);
  });

  test("check-push runs optional suites when their commands exist", async () => {
    const calls: string[][] = [];
    await checkPushModule.checkPush({
      root: "/repo",
      env: { FRESH_BIN: "fresh-custom" },
      run: async (args: string[]) => calls.push(args),
      has: () => true,
      log: { error: () => {} },
    });
    expect(calls).toEqual([
      ["run", "check:commit"],
      ["run", "test:web"],
      ["run", "test:fresh"],
      ["run", "test:vscode"],
    ]);
  });

  test("install-hooks chmods both hooks and sets core.hooksPath", async () => {
    const root = tempRepo();
    mkdirSync(join(root, ".githooks"));
    writeFileSync(join(root, ".githooks/pre-commit"), "");
    writeFileSync(join(root, ".githooks/pre-push"), "");
    const modes: Array<[string, number]> = [];
    const calls: any[] = [];
    await install.installHooks({
      root,
      chmod: (path: string, mode: number) => modes.push([path, mode]),
      runCommand: async (command: string, args: string[], options: any) => calls.push({ command, args, options }),
    });
    expect(modes.map(([path]) => path)).toEqual([
      join(root, ".githooks/pre-commit"),
      join(root, ".githooks/pre-push"),
    ]);
    expect(modes.every(([, mode]) => mode === 0o755)).toBe(true);
    expect(calls[0].command).toBe("git");
    expect(calls[0].args).toEqual(["-C", root, "config", "core.hooksPath", ".githooks"]);
  });

  test("jj wrappers run the matching gate before jj", async () => {
    const commitCalls: any[] = [];
    await jjCommitModule.jjCommit(["-m", "message"], {
      root: "/repo",
      runCheck: async (args: string[]) => commitCalls.push(args),
      runCommand: async (command: string, args: string[]) => commitCalls.push([command, ...args]),
    });
    expect(commitCalls).toEqual([
      ["run", "check:commit"],
      ["jj", "commit", "-m", "message"],
    ]);

    const pushCalls: any[] = [];
    await jjPushModule.jjPush(["--remote", "origin"], {
      root: "/repo",
      runCheck: async (args: string[]) => pushCalls.push(args),
      runCommand: async (command: string, args: string[]) => pushCalls.push([command, ...args]),
    });
    expect(pushCalls).toEqual([
      ["run", "check:push"],
      ["jj", "git", "push", "--remote", "origin"],
    ]);
  });
});

describe("web and code launchers", () => {
  test("web settings keep public mode out of vite args and honor env overrides", () => {
    expect(web.webSettings(["--public", "--open"], {})).toEqual({
      publicFlag: true,
      host: "0.0.0.0",
      port: "5173",
      viteArgs: ["--open"],
    });
    expect(web.webSettings([], { WEB_HOST: "192.0.2.1", WEB_PORT: "6000" })).toEqual({
      publicFlag: false,
      host: "192.0.2.1",
      port: "6000",
      viteArgs: [],
    });
    expect(web.webSettings(["--public"], { WEB_HOST: "192.0.2.1" }).host).toBe("0.0.0.0");
  });

  test("web preview defaults to a public preview port", () => {
    expect(preview.previewSettings([], {})).toEqual({
      host: "0.0.0.0",
      port: "5173",
      viteArgs: [],
    });
  });

  test("code settings resolve the workspace and public defaults", () => {
    const work = join(tmpdir(), "cg-work-repo");
    expect(code.codeSettings([], {}, work)).toEqual({
      publicFlag: false,
      serverArgs: [],
      workspace: work,
      host: "127.0.0.1",
      port: "8080",
      auth: "none",
      password: "",
    });
    expect(code.codeSettings(["--public", "--extra"], {}, work)).toEqual({
      publicFlag: true,
      serverArgs: ["--extra"],
      workspace: work,
      host: "0.0.0.0",
      port: "8080",
      auth: "password",
      password: "cbm",
    });
    expect(code.codeSettings([], { WORKSPACE: "sub" }, work).workspace).toBe(join(work, "sub"));
    expect(
      code.codeSettings(["--public"], { HOST: "192.0.2.1", AUTH: "none", PASSWORD: "secret" }, work),
    ).toMatchObject({ host: "0.0.0.0", auth: "password", password: "secret" });
  });

  test("build staleness mirrors find -newer and force/skip flags", () => {
    const root = tempRepo();
    mkdirSync(join(root, "out/dist/webview/assets"), { recursive: true });
    mkdirSync(join(root, "src"), { recursive: true });
    for (const file of ["out/dist/webview/assets/webview.js", "out/dist/extension.cjs"]) {
      writeFileSync(join(root, file), "");
    }
    for (const file of ["index.html", "package.json", "tsconfig.json", "vite.config.ts", "src/a.ts"]) {
      writeFileSync(join(root, file), "");
    }
    const old = new Date(Date.now() - 10_000);
    for (const file of ["index.html", "package.json", "tsconfig.json", "vite.config.ts", "src/a.ts"]) {
      utimesSync(join(root, file), old, old);
    }
    expect(code.needsBuild({ root, env: {} })).toBe(false);
    expect(code.needsBuild({ root, env: { CODE_GRAPH_FORCE_BUILD: "1" } })).toBe(true);
    expect(code.needsBuild({ root, env: { CODE_GRAPH_SKIP_BUILD: "1" } })).toBe(false);
    writeFileSync(join(root, "src/a.ts"), "new");
    expect(code.needsBuild({ root, env: {} })).toBe(true);
  });

  test("extension links are replaced atomically and never clobber directories", () => {
    const root = tempRepo();
    const extensionsDir = join(root, "extensions");
    mkdirSync(extensionsDir);
    const link = join(extensionsDir, "publisher.name-1.0.0");
    code.replaceExtensionLink({ root, extensionsDir, name: "publisher.name-1.0.0" });
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    code.replaceExtensionLink({ root, extensionsDir, name: "publisher.name-1.0.0" });
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    mkdirSync(join(extensionsDir, "real-directory"));
    expect(() =>
      code.replaceExtensionLink({ root, extensionsDir, name: "real-directory" }),
    ).toThrow("not a symlink");
  });
});

describe("restart cbm", () => {
  test("parses lsof and netstat listener owners", () => {
    expect(restart.parseLsofPids("123\n456\n")).toEqual([123, 456]);
    expect(
      restart.parseNetstatListeners(
        [
          "  TCP    127.0.0.1:9751         0.0.0.0:0              LISTENING       7860",
          "  TCP    [::1]:9751             [::]:0                 LISTENING       7860",
          "  TCP    127.0.0.1:9751         127.0.0.1:50000        ESTABLISHED     9000",
          "  TCP    127.0.0.1:9752         0.0.0.0:0              LISTENING       9999",
        ].join("\n"),
        "9751",
      ),
    ).toEqual([7860]);
  });

  test("stops the port owner, waits, and starts a fresh listener", async () => {
    const env: Record<string, string> = { CBM_PORT: "9751" };
    const killed: number[][] = [];
    let listings = 0;
    let started: any;
    const result = await restart.restartCbm({
      repo: "/repo",
      env,
      kill: (pids: number[]) => killed.push(pids),
      list: async () => {
        listings += 1;
        return listings === 1 ? [123] : [];
      },
      sleep: async () => {},
      start: async (options: any) => {
        started = options;
        return { port: "9751", http: "http://127.0.0.1:9751", started: true };
      },
      log: { error: () => {} },
    });
    expect(killed).toEqual([[123]]);
    expect(started.env.CBM_AUTOSTART).toBe("1");
    expect(started.env.CBM_PORT).toBe("9751");
    expect(result.started).toBe(true);
  });
});
