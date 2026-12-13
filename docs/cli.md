# CLI, indexing and caches

The CLI is runtime code (`bin/run.ts` + `src/cli/`), not a test wrapper. Ship the
Commander entry point/binary with the runtime prerequisites
(`codebase-memory-mcp`, optional `scip-typescript`).

## Install

```bash
bun install
bun link
command -v code-graph
code-graph --help
```

`bun link` is the editable-link equivalent of `pip install -e .`; it creates a
global `code-graph` executable pointing at this checkout. Ensure `bun pm bin -g`
is on `PATH`. `bun install -g .` is the copy-install alternative.

## Index

`project` is a cbm database key, not a display label. `bun run index` builds the
current workspace:

```bash
bun run index --backend cbm    # codebase-memory-mcp indexer
bun run index --backend scip   # scip-typescript -> scip-cbm-writer
bun run index --backend both
```

Defaults:

- cbm project: workspace basename (`graph-ui-svelte`)
- SCIP project: `<cbm-project>-scip` (`graph-ui-svelte-scip`)
- cbm mode: `moderate`; use `--mode fast` for the filtered quick index

The SCIP path orchestrates two external tools; the writer stays outside the cbm
core. Re-run after source changes, then press `r` in the graph panel.

The GUI path bar can index a folder path ending in `//` through cbm's
`POST /api/index`; it polls `/api/index-status` and shows an indeterminate
progress bar. The direct cbm equivalent is:

```bash
codebase-memory-mcp cli index_repository --repo-path <dir> --name <project>
```

## Roots cache

`bun run entries` asks cbm for a bounded root list: entry functions, source
modules, exported classes. `--write-cache` writes:

```text
<workspace>/.codebase-memory/code-graph/roots.json
```

The cache is keyed by project and merged, so indexing another backend does not
drop the first project's roots. `index` and `graph` refresh it after a successful
index; `bun run entries --write-cache` refreshes on demand. Shell completion and
the Fresh picker read this file synchronously.

## Projects

```bash
code-graph projects                 # one name per line
code-graph projects --json          # JSON array
code-graph rm-projects old-index --yes
code-graph rm-projects old-a old-b --yes
code-graph rm-projects --all --dry-run
code-graph rm-projects --all --yes
code-graph rm-projects --older-than 30 --dry-run
code-graph rm-projects --older-than 30 --yes
```

`rm-projects` removes one or more cbm graph databases, every project with
`--all`, or projects whose last index is older than `--older-than N` days
(`0` means all). It removes the workspace roots-cache entry and verifies
`list_projects` plus the project-health/on-disk DB (graph DB, WAL/SHM, ADR
sidecar). With the default local daemon it uses the MCP path; an explicit
`--cbm` URL uses `DELETE /api/project` and cleans the ADR sidecar locally.
It requires `--yes`; `--dry-run` prints targets without deleting. Deletion is
limited to loopback cbm endpoints.

## Render

```bash
bun run graph --backend cbm --format both
bun run render --project graph-ui-svelte --symbol-entry pkg.main --format svg
bun run render --graph tui/fixture-graph.json --format orchgraph
bun run entries --project graph-ui-svelte --json --write-cache
```

`bun run cli graph ...` is the equivalent long form. `entries` is also available
as `bun run cli entries`.

`graph` indexes first, then renders; `render` expects an existing project. Both
accept:

```text
--depth --direction --max-nodes --cbm
--layout-direction --spacing --max-node-width
--node-renderer <module>
```

The renderer defaults to `./code-graph.config.mjs`. On a TTY the default is both
formats, written to `code-graph.<project>.svg` and
`code-graph.<project>.txt`. When stdout is piped, the command streams one format
to stdout (default `orchgraph`) and writes no files; pass `--format svg` for SVG.
Do not use `--format both` while piping. `--out` sets the file base path and is
ignored while streaming.

Logs and child-process stdout go to stderr; stdout stays parseable.

## Agent digest

The agent-facing read path is two commands, not a `--format` flag:

```bash
code-graph md   --path 'graph-ui-svelte//src/lib/graph/metrics.ts#metricFor'
code-graph json --path 'graph-ui-svelte//' --overlay traffic --page 2 --page-size 20
code-graph md   --path 'graph-ui-svelte//' --overlay balance --page-size 10
code-graph md   --graph tui/fixture-graph.json --page-size all
```

They share `--project`, `--path`, `--depth`, `--overlay`, `--page`,
`--page-size` and `--max-nodes`. `--path` accepts a symbol path, a file path or
a project/folder scope; a file scope keeps only nodes/edges in that file. The
schema is documented next to the code in
[`src/lib/analysis/README.md`](../src/lib/analysis/README.md). stdout is always
the digest; logs go to stderr and errors exit non-zero.

## Shell completion

Completion uses `@bomb.sh/tab`'s Commander adapter (zsh, bash, fish,
powershell). Commander owns parsing; the adapter derives the completion tree from
the same command definitions and installs the visible `completion` command plus
the hidden `complete -- ...` protocol:

```bash
code-graph completion zsh
code-graph completion powershell
code-graph completion install          # detects $SHELL
code-graph completion install zsh
code-graph completion uninstall
code-graph completion install --dry-run
```

Dynamic `--project` / `--symbol-entry` candidates come synchronously from
`roots.json`; never fetch HTTP during a Tab press. Static choices
(`--backend`, `--format`, `--direction`, `--mode`, etc.) come from Commander.

`completion install` is idempotent: it detects the marked block or an existing
manual `source <(code-graph completion ...)` line. `postinstall` only prints an
opt-in hint (suppressed by `CI` and `CODE_GRAPH_SKIP_COMPLETION_NOTICE=1`);
`preuninstall` removes only the marked block.

In a custom zsh startup file:

```zsh
if command -v code-graph >/dev/null 2>&1; then
  . <(code-graph completion zsh)
fi
```
