# E2E user journeys

These journeys describe what a developer is trying to accomplish, not which
button or handler implements it. Tests should assert observable outcomes
(visible graph, stable counts, persisted controls, no loading flash) and should
not pin internal state fields such as the lock target id.

## Primary journeys

| ID | Goal | Start → actions → outcome | Automated where |
|---|---|---|---|
| J1 | Fix one area of the call graph while reading it | Open a symbol (default locked) → click another node: graph skeleton and camera stay; toggle unlock/lock with the same target: camera still stays | `tests/web/focus.spec.ts` |
| J2 | Return to the same reading context after a refresh | Default locked → reload: the URL symbol becomes the lock target, depth/layout/tree/filter preferences survive, and lock is the default again | `tests/web/focus.spec.ts`, `tests/web/preferences.spec.ts` |
| J3 | Restoring a local view is not slower than opening the full view | Full repository → local/lock → reload: restore stays in the same time order and shows progress rather than a blank screen | performance budget on the same journey; not a hard DOM assertion |
| J4 | View controls remember each other | Set depth=2 → change layout/nodes/treeBy/filter → focus path-bar then leave: depth remains 2 | `tests/web/preferences.spec.ts` |
| J5 | Touching the path bar does not rebuild the graph | Load graph → focus path bar without editing → leave: node/edge counts and camera do not change | `SymbolPathField` commit guard + `commitSetupPath` before/after check; extend with a request/load counter when the source is network-backed |
| J6 | Path completion is usable on every viewport | Type/chevron completion over the dock and status bar: list is visible, hit-testable, and reopens after Escape | `tests/web/pathbar.spec.ts` |
| J7 | Discover file/folder views from the overview | First open → find `nodes` and `treeBy` controls → switch to files/folders: file cards and collapsible folders appear | design review; light assertion that the controls exist in the overview state |
| J8 | Hide symbol noise, then find it again | Open filter → hide a kind → graph shrinks → restore → graph returns; reload keeps the hidden set | `tests/web/filter.spec.ts`, persistence matrix in `preferences.spec.ts` |
| J9 | A large graph stays responsive | 216 nodes → HTML cards; 1587 nodes → one LOD path per relation; click a compact node → it becomes active | `tests/card/budget.spec.ts` |
| J10 | Explore one branch without getting lost | Select a node → descend S twice → climb W twice → descend S twice: returns to the same deepest node; A starts a new branch | `tests/card/navigation.spec.ts`, `tests/navigation.test.ts` |
| J11 | Pan diagonally with the keyboard | Hold two orthogonal arrow keys: the camera moves on both axes | `tests/web/navigation.spec.ts` |

## Rules for new tests

- Start from the user's real entry point: URL/overview or a loaded graph, not a
  synthetic state injected through internals.
- Assert business observables: graph counts, visible nodes/folders, status text,
  control values, tooltip hit-testing. Avoid asserting the lock target,
  `focusArmed`, or other state-machine fields directly.
- A no-op interaction must assert **no observable change**: counts, camera,
  and absence of a loading state. Do not rely only on "handler not called".
- Performance journeys use `timed()` / the performance reporter with a warning
  budget; they must not make CI flaky.
- Keep unit tests for pure rules (`treeBy` combinations, symbol kind
  normalization, config patches); e2e covers the journey across UI + host.

## Current gaps

- J3 has no hard budget yet; full repository and local restore should be
  measured in the same session.
- J9 checks card/LOD shape and interaction, but not the 216-card <400ms
  first-paint target; use the performance reporter for that measurement.
- J5 has no network-backed e2e counter for "same path = no reload".
- J7 discovery is deliberately not scripted beyond a weak presence check.
- `lock` is runtime-only: storage never restores a previous mode or lock target.
  After a refresh the default lock uses the loaded graph as its target; a
  project-root overview stays full. Other controls and a path commit still
  recompute the graph. This is a product decision, not a test assertion.
