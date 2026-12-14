# code-graph 开发上下文

> 这份文件只放“删掉后 agent 会做错”的项目约束。使用说明见
> [`README.md`](README.md)；设计细节按需读 [`docs/`](docs/)。

## 定位

code-graph 是 **符号级、可跳转、持久本地索引、Agent 可查询** 的代码图前端，
不是文件依赖浏览器。UI 可以学习 Code Canvas 的清晰度，但不要退化成
“只画 import 关系”；文件和文件夹是视图层聚合，不是唯一模型。
See [`docs/code-canvas.md`](docs/code-canvas.md).

## 代码地图

- `src/lib/graph/`：纯数据/布局/选择/相机逻辑。新增纯逻辑优先放这里，
  用 `tests/*.test.ts` 覆盖。文件投影看 `file-deps.ts` / `file-graph.ts` /
  `projection.ts` 的 `granularity + treeBy`、`symbol-tree.ts` 和
  `node-kind.ts`，折叠看 `collapse.ts`，复合布局看 `layout.ts`。
- `src/lib/analysis/`：无 DOM/Svelte 的 agent digest；CLI `md`/`json` 与未来
  MCP/UI 共用。
- `src/lib/components/`：Svelte 视图。`GraphView.svelte` 是 SVG 画布，
  `workspace/` 是底部 dock、Setup、MDjson、路径栏。
- `src/lib/state/`：JSON-safe UI 状态、URL 同步、持久化。
- `src/lib/actions/`：复制、保存、跳转、设置修复等有副作用的动作。
- `src/extension/`：`ExtensionApi` 与 webview/VS Code/Fresh host。
- `src/cli/` + `bin/run.ts`：CLI；`tui/` 是独立的 Fresh/TUI 路径。
- `src/lib/graph/types.ts` 的 `GraphSource` 是 UI 唯一数据契约。

## 不变量

- Svelte 5 runes（`$state` / `$props` / `$derived` / `$effect`）；
  模板事件写 `onclick`，不写 `on:click`。
- class 成员默认公开；内部字段用 `_` 前缀。
- 纯逻辑导出普通函数；不要为了一个小函数把 Svelte/DOM 依赖带进 `lib/graph`。
- 单个文件不超过 1000 行；先加测试再拆模块，不把功能改动和结构重构成一锅。
- 浏览器/GUI 不能直接拿本地绝对路径；文件浏览走 cbm `/api/browse`，
  文件读写/重启 cbm 走 code-graph 的 Vite Node 中间件。
- `/rpc` 只读；删除项目走 `DELETE /api/project`。cbm HTTP 接口保持与
  upstream 一致，非 cbm 能力放 code-graph 自己的 Node 服务。
- 配置写回：`graph` / `symbols.hide` / `ui` 写回 effective workspace JSONC，保留注释；session 状态不写。
- 配置优先级：`内置默认 < Global Config < Workspace Config`。Workspace 内 `.code-graph.config.*` 存在时替代可见文件；两者同时存在只使用隐藏文件并输出 warning。JSONC 不再做可见/隐藏合并。
  CSS 用独立 `<link>` 走原生 cascade；JSONC 深合并；MJS 取每层首个存在的文件。
- 主题只用 `--cg-*` / `--vscode-*` / `--code-graph-*` token；
  不在组件里硬编码颜色、圆角、字号、边宽。
- web/vscode 的 CSP 不允许 `eval` / `new Function` / `blob:`；
  不引入 `@vscode-elements/elements`。
- `GraphView` 的相机/缩放状态留在组件内；低频状态才进 `codeGraph`。
- 复制逻辑：用户有文本选区时 **不要拦截 Ctrl/Cmd+C**，交给浏览器原生复制。
- view mode 只有 `unlock | lock`（见 `src/lib/graph/view-mode.ts`）。
  `unlock` 跟随当前 node；无 active node 时显示项目根/全图。`lock` 永远可选，
  进入时以 active node 为 target；无 active node 时锁定当前整张图。没有 pending，
  选择变化不改变 target；`full` 不再是独立模式。
- repository 默认仍是 **平铺 symbol**；`granularity: file + treeBy: directory` 是可选投影，不要改默认。
  文件投影的文件夹折叠只隐藏后代并 rollup 边，不改变原始图。

## 常用命令

```bash
bun install
bun run web           # 浏览器 shell
bun run code          # code-server
bun run check         # svelte-check
bun run lint          # oxlint
bun test tests/*.test.ts
bun run test:web      # Playwright web journey
bun run test:fresh
bun run test:vscode
bun run build
bun run verify:runtime
```

Jujutsu 不执行 git hooks：提交/推送用 `bun scripts/jj-commit.mjs` /
`bun scripts/jj-push.mjs`，它们会跑 `check:commit` / `check:push`。

`scripts/*.mjs` 只用 Node 标准库和 `bun`；不要在 scripts 入口重新引入
`.sh` 或 `bash -c`，否则 Windows 原生开发会直接断掉。

## 调试与坑

- `code-graph` 的 CLI 日志/子进程 stdout 统一进 stderr；stdout 只放管道数据。
- Vite watcher 必须忽略 `.code-server/`、`out/`、`.git/` 且
  `followSymlinks:false`；code-server profile 会符号链接回仓库，跟随会 OOM。
- Fresh/TUI 与 web 共享 `GraphSource`，但 Fresh 没有 settings API；
  不要假设浏览器 DOM 在 Fresh 可用。
- e2e 用语义选择器；console.error 和 `pageerror` 视为失败，测试必须幂等。
- 大图默认走视口裁剪；复制/导出 SVG 必须临时展开全图。
- cbm 查询的 Cypher 限制和 Code Canvas 对比见
  [`docs/pitfalls.md`](docs/pitfalls.md)。

## 文档索引

- [`README.md`](README.md)：安装、运行、GUI/CLI 使用。
- [`docs/global-symbol-path.md`](docs/global-symbol-path.md)：路径身份。
- [`docs/e2e-journeys.md`](docs/e2e-journeys.md)：业务 user journey 与 e2e 映射。
- [`docs/node-renderer.md`](docs/node-renderer.md)：节点渲染扩展。
- [`docs/theme.md`](docs/theme.md)：主题、字号、UI scale。
- [`docs/code-server.md`](docs/code-server.md)：code-server harness。
- [`docs/offline.md`](docs/offline.md)：离线/预计算边界。
- [`docs/multi-workspace.md`](docs/multi-workspace.md)：多工作区设计。
- [`docs/code-canvas.md`](docs/code-canvas.md)：与 Code Canvas 的对比与取舍。
- [`docs/layout-pipeline.md`](docs/layout-pipeline.md)：布局、worker 与取消。
- [`docs/load-pipeline.md`](docs/load-pipeline.md)：仓库图与 focus 加载。
- [`docs/graph-vocabulary.md`](docs/graph-vocabulary.md)：cbm label / kind / overlay。
- [`docs/metric-balance.md`](docs/metric-balance.md)：调用树平衡模型。
- [`docs/pitfalls.md`](docs/pitfalls.md)：踩坑与反常识。
- [`TODO.md`](TODO.md)：路线图；未确认的需求不要提前实现。
