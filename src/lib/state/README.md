# JSON-safe UI state

`codeGraph` is the single low-frequency UI state object used by the web and
VS Code webview shells.

```ts
codeGraph.setup.source;       // computed | cbm
codeGraph.setup.project;     // internal index handle; auto-selected from cwd
codeGraph.setup.projectRows; // name + root_path + branch for path-bar completion
codeGraph.setup.entry;       // backend qualified name
codeGraph.setup.path;        // canonical global symbol path
codeGraph.setup.configPath;         // project code-graph.config.jsonc
codeGraph.setup.cssPath;            // project code-graph.config.css
codeGraph.setup.nodeRendererPath;   // nearest project/global renderer
codeGraph.setup.globalConfigPath;   // ~/.config/code-graph/...
codeGraph.setup.globalCssPath;
codeGraph.setup.globalRendererPath;
codeGraph.current.graph;      // GraphViewData | null
codeGraph.current.selection;  // { id, node }
codeGraph.current.view;       // depthCallers/depthCallees/depthSync, layout, mode, overlay
codeGraph.current.load;       // progress + symbol/graph/layout flags
codeGraph.current.ui;         // setupOpen, inspectorOpen, searchOpen, search,
                              // copyMode, saveMode, detailMode, mdPage, mdPageSize
```

## Contract

- Every field is JSON-safe: no DOM nodes, D3 transforms, timers, functions or
  Maps/Sets. `JSON.stringify(codeGraph)` must round-trip without a custom
  serializer. `tests/state.test.ts` guards this.
- Only low-frequency data belongs here. A value that changes every animation
  frame (zoom, pan, pointer position, ELK layout geometry) stays local to the
  renderer.
- `src/lib/state/progress.ts` owns the 250 ms ETA timer and writes only
  `current.load.progress`; the state object itself has no timers.
- `UI_STATE_VERSION = 5` is the only accepted storage schema. Older snapshots
  are discarded instead of migrated; this is a greenfield project, not a
  compatibility surface.
- `src/lib/state/url-sync.ts` translates the single `?path=` parameter into the
  state object. View options, panel visibility and copy modes are not URL
  state; `src/lib/state/persisted.ts` remembers them via the host storage API.
- `readStorage` / `writeStorage` are the runtime seam: the browser uses
  `localStorage`, the VS Code webview uses `getState`/`setState`, and Fresh
  writes a JSON file. No UI component talks to a host storage API directly.
- `src/lib/node-renderer.ts` defines the JSON-safe node context; the renderer
  path lives in `setup` so it can be snapshotted.

## Debugging

In every host, `window.codeGraph` points at the same reactive object, so the
webview devtools can inspect it too:

```js
copy(JSON.stringify(codeGraph, null, 2));
```

Components read state through the object rather than through a parallel set of
local variables. `snapshotUiState()` is the persistence subset; it deliberately
excludes graph data, selection details and transient loading/status values.
