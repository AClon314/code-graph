# Pitfalls and counter-intuitive notes

Short memory of failures that are easy to repeat.

## Vite can walk symlinked code-server profiles forever

code-server profiles under `.code-server/` can symlink this repo back into
itself. Following that link makes Vite watch its own output tree until CPU/OOM.
Keep all three guards:

```ts
server: {
  watch: {
    ignored: ["**/.code-server/**", "**/out/**", "**/.git/**"],
    followSymlinks: false,
  },
}
```

## cbm Cypher is not full Cypher

Observed limits in `cli query_graph` / the MCP query path:

- no string `+` concatenation;
- `from` is treated as a keyword, so don't use it as an alias;
- no `type(r)` function;
- use safe column aliases such as `AS src`;
- large results need `--max-output-tokens 1000000`, otherwise output can be
  silently truncated;
- `index_repository` takes `--repo-path` / `--name`, not `--project-name`.

## Browser shell cannot read absolute paths

The web UI has no filesystem authority. Use cbm `/api/browse` for folders, and
keep config-file reads/writes/restart behind the code-graph Node middleware.
Do not add a “just fetch file://...” shortcut.

## Clipboard vs. selected text

`Ctrl/Cmd+C` used to always run the graph copy action. That steals native text
copy. The shortcut resolver must leave the event alone when
`window.getSelection()` is non-collapsed; only copy the graph when there is no
text selection. The copy capsule mirrors this: while text is selected the mode
select becomes a non-interactive `selection` label, and the copy button copies
the selection. Keep the selection alive on button mousedown. The `{MD}`
option is one control for both payloads: when the MDjson panel is in `json` mode
it copies JSON, otherwise it copies Markdown. Do not add separate md/json
options to the copy select.

## Card text selection containment

Dragging text from a card must not activate that card, and the selection must
stay inside it even when the pointer is released over the status bar. Track the
left-button gesture and suppress the click after a 4px drag. Keep
`is-text-select-target` plus the root `is-card-text-selecting` class for as long
as the selection exists, not just while the button is down: Firefox recomputes
the range when `user-select` changes after pointerup, so removing the
containment immediately selects every element between the anchor and focus.

## SVG export and viewport culling

`GraphView` culls nodes/edges above 600 nodes. Copy/export must temporarily set
`exportDepth` (reference-counted) so concurrent copy/export calls each see the
full graph; do not replace it with a boolean.

## Code Canvas/WebGPU probing

Headless Chrome with `--use-angle=vulkan` can OOM. Use a headed Chrome with a
real GPU (`~/bin/chrome-webgpu --port 9333 --profile /tmp/chrome-cc`) and
`?gl` for WebGL2. `canvas.toDataURL()` works for screenshots; the Code Canvas
engine only answers loopback requests.

## Test assumptions

- Playwright temporary scripts must import `@playwright/test`.
- Route globs need `**/api/file**`.
- `page.route` handlers that delay both POST and DELETE can make create/delete
  tests flaky; scope methods explicitly.
- Browser console errors and `pageerror` are failures; warnings are annotations.
- `bun run test:web` uses the computed source, so it must not require cbm.

## Jujutsu and hooks

jj does not run `.githooks`. Use `bun scripts/jj-commit.mjs` / `bun scripts/jj-push.mjs`
so `check:commit` / `check:push` still run. A cbm submodule worktree may have
`.git` as a file (`gitdir: ...`); write ignore rules through
`git rev-parse --git-path info/exclude`, not `.git/info/exclude`.
