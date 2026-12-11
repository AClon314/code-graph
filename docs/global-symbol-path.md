# Global symbol path

The path bar and MDjson payloads use a filesystem-based symbol identity instead
of a backend qualified name:

```text
<projectName-or-cwd>//<file-relative-to-root>#<symbol-unique-in-file>
```

Examples:

```text
/home/me/gpen-js//src/lib/Button.svelte#Button.toggle
gpen-js//src/lib/Button.svelte#Button.toggle   # cwd/project display
project//src/lib/Button.svelte#Button.toggle   # indexed project name
project//                                       # project overview
```

`//` is used because POSIX shells resolve it like `/`; the full string remains
usable in a terminal while being unambiguous next to an absolute folder path.
The compact form hides the absolute folder for screenshots and AI output. The
path bar expands to the full form when focused.

## Windows

The project stores paths in Unix form even on Windows:

```text
C:\repo\src\a.ts  ->  /C:/repo/src/a.ts
```

`toUnixPath()` is used at the UI/identity boundary; `toNativePath()` converts
back only when calling cbm or an editor API. CBM browse/index calls therefore
still receive their native `C:/...` form.

## Code

`src/lib/symbol-path.ts` is the value object and parser:

```ts
const path = new GlobalSymbolPath("demo//src/main.ts#main", cwd);
path.project;      // "demo"
path.folder;       // resolved cwd when the prefix is a folder
path.toString();   // project//src/main.ts#main
path.toDisplay();  // compact project/cwd form
path.toLocation(3, 20); // src/main.ts#L3C20
```

The class is the JS counterpart of a Python `Symbol` object. It is named
`GlobalSymbolPath`, not `Symbol`, to avoid shadowing JavaScript's built-in
`Symbol`. `src/lib/state/symbol-path-entry.ts` resolves a parsed path against
the current graph/root candidates and writes the backend QN back to
`setup.entry`; `setup.path` keeps the canonical filesystem/project value.
`SymbolCandidate.project` adds the index identity to roots/graph nodes. A
project prefix is filtered against `setup.projectRows`; an absolute/relative
folder prefix is matched against their `root_path` values.

## Markdown/JSON

`src/lib/ai-context.ts` builds both formats. With an active node, Markdown uses
ordered caller/callee lists (empty sections are plain `none` text) and JSON keys
use compact global paths:

```json
{
  "self": "gpen-js//src/main.ts#main",
  "location": "src/main.ts#L3C20",
  "callers": {},
  "callees": {}
}
```

With no active node, the same module builds a ranked graph context. Rows follow
the selected metric overlay (`none` ranks by PageRank), are paginated locally,
and include both Markdown (`1.`-numbered links) and JSON:

```json
{
  "scope": "gpen-js/",
  "overlay": "traffic",
  "metric": "call traffic",
  "page": 1,
  "pageSize": 20,
  "total": 1587,
  "nodes": [
    { "path": "gpen-js//src/App.svelte#load", "fanIn": 6, "fanOut": 10, "traffic": 16 }
  ]
}
```

## URL

The shareable address is just the path:

```text
?path=demo//src/lib/user-repo.ts%23UserRepo
?path=/home/me/gpen-js//src/lib/Button.svelte%23Button.toggle
```

`/` stays unescaped because it is valid in a query value. `#` is escaped as
`%23` because it would otherwise start the fragment; spaces, `&`, `=` and `+`
are escaped too. The parser also accepts a raw `#` when it receives a search
string directly (for example from tests), but browsers split it into the
fragment before the app sees it.

Directional depth fields, layout, renderer, panel visibility and copy modes are
not in the URL. They are remembered per runtime through the host storage API, so a
browser viewing `computed` and Fresh viewing `cbm` keep independent preferences.

Legacy backend QNs and `#id` entries remain accepted in the path bar for
compatibility. `setup.entry` still holds the backend QN internally; the URL and
display/copy layers use the global path. Project rows are auto-selected from
the current workspace root by the Setup layer (layer A), but remain an internal
index handle.
