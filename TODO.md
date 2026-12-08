# TODO — graph-ui-svelte / code-graph

> 原 `TODO.md` 里的手动想法全部保留，并在文末给出映射表。
> 结论：继续开发，但定位改为 **符号级、可跳转、持久索引、Agent 原生**；文件级依赖和 UI 向 Code Canvas 学习，不直接复制 WebGPU。

## 0. 定位与 Code Canvas 对比结论

2026-12-04 对 `https://www.codecanvas.app`（v3.2.0）做了实测和逆向调研。详细报告在：

- `/tmp/codecanvas-compare/compare.md`
- `/tmp/codecanvas-ui-spec.md`
- `/tmp/codecanvas-memory-plan.md`

Code Canvas 的 edge scan：

```text
tree-sitter 逐文件语法扫描
  -> 语言专用 resolver（imports/exports/tsconfig/继承/组件/资源）
  -> 文件到文件的 dependency pair
  -> 按 kind 分类：Imports / Uses / Inherits / Conforms / Augments /
                    Loads resource / References / Renders
```

它默认**不是**全量符号调用图；点击符号才启动 LSP 查 definition/references/callers/callees。
所以两者不是同一层：

| 维度 | Code Canvas | cbm + SCIP |
|---|---|---|
| 文件级依赖 | 更全、更快 | TS 已接近；Svelte/Vue Renders、barrel/re-export、资源/配置弱 |
| 符号级依赖链 | 点击时 LSP 临时查 | 持久 CALLS/USAGE 图，可 trace/query |
| UI | 明显更强 | 当前全量图不可读 |
| Agent 查询 | MCP 主要控制 UI/读当前图 | 可查图、trace、forAI |
| 平板内存 | 10k 文件直接建 10k cards，容易休眠 | 可做聚合/懒加载，但当前 SVG 也重 |

实测：

| 仓库/方案 | 文件 | 关系 | 符号/边 | 时间 |
|---|---:|---:|---:|---:|
| `AClon314/code-graph` / Code Canvas | 216 | 409 file pairs | — | 0.18s 分析 |
| 同仓库 / cbm full | 219 | 393 imports | 2,142 nodes / 6,665 edges | 1.18s |
| 同仓库 / SCIP TS | — | — | 3.1MB index | 1.36s（wall 3.32s，RSS 565MB） |
| `sveltejs/svelte` / Code Canvas | 10,350 | 11,932 pairs | — | 1.6-1.9s 分析 |
| 同仓库 / cbm full | 10,404 | 8,599 unique imports | 49,882 nodes / 89,165 edges | 4.3s |

结论：

- **只做文件依赖可视化**：Code Canvas 更强，重复造收益低。
- **做符号级、可跳转、Agent 可查询的代码图**：我们仍有明确价值。
- **UI 必须学 Code Canvas**：文件夹容器、文件 code card、Edges 面板、依赖 rank 布局。
- **不要现在追 WebGPU**：v1 用 HTML/CSS/SVG，v2 再 Zig/WASM/WebGPU。

### 实现原则

- **代码小巧**：优先纯函数 + 小模块；不引入插件框架、不做通用 graph DSL。
- **渐进增强**：新能力用可选 metadata 叠加，旧数据/旧 renderer 可以忽略。
- **默认简单，扩展留给配置**：高阶需求优先通过 `code-graph.config.mjs` 的 `renderNodeHtml` / `renderNodeText` 或小型 hook 扩展。
- **允许牺牲高阶完整性**：先做文件级、可视级、只读级；符号级/diff/timeline 按需补。
- **避免一次重写**：先聚合到 200-500 文件卡，再做符号展开和 v2 renderer。

---

## 1. Done

- [x] call flow
- [x] full repository map + repository edges + viewport culling + 全量 SVG 导出
- [x] Code Canvas 对比实验：算法、速度、边计数、UI、平板内存
- [x] LOD / 文件聚合两个实验分支（`../graph-ui-lod`、`../graph-ui-agg`）
- [x] 文件级聚合验证：`218 nodes / 549 edges`，比 1,442 符号节点更适合默认全仓库视图
- [x] 移除重复的画布面包屑与底部 camera island（Fit / Centre / Zoom）；path bar 已承担位置显示，导航回到底栏/操作栏
- [x] 配置层收敛为 `built-in < global < workspace`；workspace 内隐藏文件替代可见文件并返回 warning；Browser/Fresh 也读取 JSONC；启动时 config project 不再被旧 UI storage 覆盖
- [x] `view` select 改名 `treeBy`，默认 `none`；旧 `projection` storage 自动迁移

---

## 2. P0 — 数据与契约（先做，不先做 UI）

目标：让 UI 有“文件/文件夹”实体和带 kind 的文件级边。

- [x] **去掉 entry symbol 的必需性**
  不再把 entry 作为仓库视图的必填入口；内部 `/api/symbol` 需要 QN 时可保留，但不阻塞 full repository / 文件视图。
- [x] `GraphViewNode` 增加 `kind: "file" | "folder" | "symbol"` 与 `parentFolder`。
- [x] 新增 `lib/graph/tree.ts`：`filePath -> folder tree`，生成文件夹节点和 `symbolCount`。
- [x] 新增 `lib/graph/rollup.ts`：折叠文件夹时把内部边汇聚到容器，按 count 加粗。
- [x] **文件级依赖投影**：从 cbm 的 IMPORTS / REFERENCES_FILE / INHERITS / IMPLEMENTS / CONFIGURES 等生成 file→file 边，保留 `type` 与 `count`；不要像 `aggregate.ts` 现在这样全部塌成 `CALLS`。
- [x] 文件级边 kind 对齐 Code Canvas（label 映射；resolver 缺口另列）：
  - Imports
  - Uses
  - Inherits
  - Conforms
  - Augments
  - Loads resource
  - References
  - Renders
- [ ] 补 resolver 缺口（按价值）：
  - Svelte/Vue/Astro 组件 Renders
  - barrel / re-export / re-export pair
  - tsconfig paths / Vite alias
  - HTML/CSS/Markdown/资源引用
  - Go/Rust/C/C++/Java 的文件级边（已有部分，需验证）
- [x] `aggregateRepositoryByFile` 改为按 `(source, target, type)` 聚合，保留 kind 和 weight。
- [x] 新增 `lib/graph/file-graph.ts`：组合 folder nodes + file nodes + file edges，供 M1 画布直接消费。
- [x] cbm repository 支持可选的 files 投影（`treeBy` select）；默认仍是平铺 symbol。
- [ ] 保持符号图按需展开，不在 full repository 视图预渲染 1,442 个符号卡片。

验收：

```text
同一 AClon314/code-graph:
  file-level imports 接近 Code Canvas 396
  edge kinds 能显示 count
  默认 repository 视图只渲染文件/文件夹节点
```

---

### P0.5 — 配置重构（进行中）

- [x] runtime storage 移除 `source/backend/project`；启动配置不再被旧 storage 覆盖
- [x] 配置写回：`graph` / `symbols.hide` / `ui` 写入 effective workspace JSONC，保留注释
- [ ] 删除 storage 中仍重复的 `view/ui` 缓存，只保留纯 session 状态
- [x] schema 基础：`version / defaults / backends / symbols`；删除 VS Code 的 project/symbolEntry 重复 settings
- [ ] `platform / hosts` 分组与 VS Code `source/cbmBaseUrl` 的最终归属
- [x] `granularity` 与 `treeBy` 拆分；支持 symbol/file 与 none/directory 组合
- [ ] `module` 等后端提供真实 module path
- [x] symbol filter：已知 kind + `other`，未知默认可见；在投影前过滤，配置字段 `symbols.hide`
- [x] Setup 显示 effective / ignored 配置路径

### 后期 TODO — 配置平台化

- [ ] 设计 `platform / hosts` 分组：把 cbm baseUrl/端口等机器级字段收敛到 global-only 的 platform 区；workspace 出现本机端口时应 warning/拒绝
- [ ] 决定 `codeGraph.source` / `codeGraph.cbmBaseUrl` 是保留为 host bootstrap，还是迁入 global JSONC；默认不要把 `vscode/fresh/web` 做成顶层命名空间
- [ ] workspace 只放 `backends.*` 身份映射；global 放 UI 默认值和机器级 endpoint

## 3. M1 — Code Canvas 式画布骨架（2-3 天）

目标：把当前 1,442 节点糊图换成 216 文件级 + 可折叠文件夹。

- [ ] `CanvasShell`：顶栏 + 左 rail + 左面板 + 画布 + 右面板 + 右 rail。
- [x] `canvas-stage`：唯一 SVG/Canvas 舞台，d3-zoom，ResizeObserver。
- [x] `FolderLayer`：文件夹容器 + 标签 + 右上角 `−/+` 折叠按钮（当前用 SVG 容器）。
- [x] **先收敛样式再抽象 Layer**：2026-12-08 收敛了重复的 status 规则、统一 `.canvas-alerts` 层级、去掉 `--cg-touch-target` 的过期 fallback、把移动端 `.mode-select` 限宽收窄到 `.view-control`。dock 上下顺序和 Setup 关闭按钮方位仍待设计确认，但不阻塞 Layer。
- [ ] `CardLayer`：HTML 文件卡片池，`content-visibility`，只保留可见 + 预取；放在 snapshot 解耦之后，先只对标准节点启用，custom renderer 继续走 foreignObject。
- [x] `EdgeLayer`（SVG 批次）：按 kind 合并为每 kind 一条 path；选中/直系/路径边保留单条 polyline；边命中改为图坐标 `nearestEdge`，不再为每条边生成透明 hit path。当前 3,368 条边 → 4 条批次 path + 4 条箭头 path。
- [ ] `EdgeLayer`（大图）：>2,000 条时切 Canvas2D；当前阈值和纯函数 `edgeBatchMode()` 已备好，Canvas 渲染未接。
- [ ] SVG snapshot 与实时图层解耦：复用已有的 `lib/graph/svg.ts` `renderGraphSvg`（纯数据渲染）和 `svg-export.ts` 主题序列化，补 folder/compound、custom renderer、direction/algorithm；复制和下载不再 clone 实时 DOM。标准节点用 `<rect> + <text>`，只有 custom renderer 才用 `foreignObject`。CardLayer / Canvas2D 不参与导出。
- [x] `tree.ts` 文件夹分组，`layout.ts` 改 compound：
  - `elk.direction: RIGHT`
  - `elk.hierarchyHandling: INCLUDE_CHILDREN`
  - 按文件夹递归，入口在左、依赖在右
- [ ] 文件夹展开/折叠快捷键。Blender Outliner 默认：Numpad `+` / `-` 展开/折叠一层，`Shift+A` 全量切换；本应用 `+` / `-` 已用于缩放，`r` 已用于 reload，建议 `E` / `C` 展开/折叠一层，`Shift+E` / `Shift+C` 全量展开/折叠，`r` 保持 reload。
  - 容器右上角 `−` / `+` 是单个文件夹的折叠按钮：`−` 收起后代，`+` 展开一层；当前由 `GraphView` 的 `oncollapse` 持久化到 `collapsedFolders`。
- [ ] `F` 指针处放大，`Shift+F` fit all，双击 fly-in。
- [ ] 平板预算：卡片 ≤400，图图层元素 ≤6,000，默认聚合视图 216 卡。

验收：

```text
1442 节点首帧 <400ms（走聚合后 216 卡）
平移 60fps
折叠文件夹后边数下降、容器边加粗
DOM 卡片 ≤240（硬上限 400）
```

---

## 4. M2 — 观察控制面（2-3 天）

- [ ] `EdgesPanel`：
  - 每种 kind 一行：勾（参与布局）/ 眼（仅隐藏）/ count
  - 按住框向下拖批量切换
  - hover kind 高亮该类边
  - 选中文件只亮自己的边
- [ ] `Which pairs`：Type-only / Re-exports / Barrels；cbm 没数据时灰置 + tooltip。
- [ ] backwards edge 标红 + Within/Between folder 子开关。
- [ ] 选择模型：点击、Cmd/Ctrl+click、Shift+click、Shift+drag 框选、Esc。
- [ ] `SelectionPanel`：选中文件/符号按 kind 列 callers/callees，可逐条勾选。
- [ ] `NoticeStack`：右下角显示“3 edge kinds hidden / 2 filters on”，可一键撤销。
- [ ] off-screen dependency labels。
- [ ] footer 预算徽章：`216/400 cards · 1180/1200 edges · lod:card`。

验收：

```text
任一过滤开关 3 次点击内可发现并撤销
选中集移出视口后仍能在边缘找到
```

### M2.5 — focus mode 三态：full | focus | lock

现状：`focusOnly` 是一个布尔值；打开后换选中节点会重新 `focusSubgraph` + ELK 布局。

先定义术语：

> **region = 当前 mode 下的完整图数据（nodes + edges + 可选项），不是 viewport。**
> viewport 只影响 culling；region 是“当前这张图包含什么”。

新语义：

```text
full   全量图；选中节点只影响详情/高亮，不缩图
focus  当前行为；选中节点决定 region，换节点会重新计算 + 布局
lock   锁定 anchor node 和它的完整 calls 图；换选中节点不重算图
```

`lock` 不是冻结 layout 快照，而是“锁定 anchor”：

- 只能从 `focus` 且已有激活节点时进入；
- `lock` 记录 `anchorId` = 切到 lock 前 focus 里最后一次激活的 node；
- lock 的 region = 该 anchor 的完整 calls 图（默认 depth ∞）；
- 换选中节点时：只更新 `selection` / detail / related highlight，不重新计算图、不重新布局；
- **其他设置变化**（depth、direction、layout、edge filters 等）可以重新计算/布局，但始终围绕 `anchorId`，不是围绕新选中节点；
- 不禁用 layout 等切换；用户主动改设置时允许重算；
- `lock` 下点击图中的其他节点，仍然都在当前 region 内（region 不是 viewport），所以不需要“outside region”提示；
- 导出/复制仍保留当前 full graph 逻辑；lock/focus 不改变导出 region（region 导出后期再做）。

### lock -> focus：先不重算

用户可能误点，因此：

- `lock -> focus` 只切 mode，**不立即重新计算**；保持当前 locked graph + layout。
- 此时为“focus pending”状态：`focusArmed = false`。
- 下一次用户激活 node 时（即使再次点击 lock 时的同一个 anchor），才 `focusArmed = true`，按该 node 重新计算 focus。
- 如果用户 `lock -> focus` 后没点任何 node，又点回 `lock`：不重算，恢复原 lock。
- 但 focus pending 下如果用户主动改 layout/depth/filter：按主动设置操作处理，允许围绕 `anchorId` 重算；这不属于误操作。

### 退出 lock：full_or_focus

`full_or_focus` 由新 path 决定：

```text
新 path 能解析到存在的 node       -> focus（focusArmed = true，围绕该 node 重算）
path 没解析到 node，但 project 存在 -> full
project 也不存在/无效             -> 保持当前 lock，报错，不切模式
```

触发场景：

- 手动退出 lock；
- lock 下切换 project/path；
- lock 下 path/search 指向 locked graph 外节点（自动退出 lock，回 full_or_focus）。

状态与迁移：

```ts
type ViewMode = "full" | "focus" | "lock";

view.mode: ViewMode;
view.lockAnchorId?: string;  // 仅 lock；运行时态，不持久化
view.focusArmed?: boolean;   // lock -> focus 后为 false；下一次 node 激活才变 true
view.focusOnly // 旧字段，读取时 true -> focus，false -> full
```

转换规则：

| 当前 | 动作 | 结果 |
|---|---|---|
| full | 有选中后点 focus | focus |
| focus | 点 lock | lock（anchor = 当前激活 node；加载完整 calls 图） |
| focus | 清空选中 | full 或 focus 空态，按现有行为 |
| lock | 点 focus | focus pending，不重算 |
| focus pending | 点任意 node（含同一 anchor） | focus 激活，重算图 |
| focus pending | 改 layout/depth/filter | 围绕 anchor 重算（主动设置） |
| focus pending | 点回 lock | 恢复原 lock，不重算 |
| lock | 点 full | full |
| full | 点 lock | lock pending，下一次点 node 设 anchor |
| lock | 换 project/path | `full_or_focus` |
| lock | 改 depth/direction/layout/filter | 围绕 anchor 重算；选中节点不参与重算 |

实现拆分：

- [x] `src/lib/graph/view-mode.ts` 纯函数：`canLock`、`nextViewMode`、`anchorForLock`、`graphRootForMode`、`modeForPath(path)`。
- [x] `App.svelte`：`mode === "lock"` 时图根固定为 `lockAnchorId`；换选中节点跳过 `reloadGraph` / `setup.entry` 改写，只更新 selection/detail。
- [x] `mode === "focus" && !focusArmed` 时保持 locked data/layout；`selectGraphNode` 即使点的是同一个 node 也要触发 `focusArmed = true` + 重算（`focusEpoch` 失效一次缓存）。
- [x] 进入 lock 时以 anchor 加载完整 calls 图（depth `null` / ∞）；repository 已全量时直接复用。
- [x] `GraphView`：`focus && focusArmed` 用 `focusSubgraph(data, selectedId)`；`focus pending` / `lock` 用 `lockAnchorId` 锚点，不因 `selectedId` 改变 region。
- [x] `App.svelte` / `GraphViewControls` 用三态 `<select>` 替代 `focus` checkbox；`full -> lock` 进入 pending，下一次点 node 才设 anchor。
- [x] path 解析统一走 `modeForPath`；找不到 node 但 project 存在 -> full；project 不存在/无效 path -> 保持 lock + error；值未变化不退出 lock。
- [x] 旧 `focusOnly` 持久化字段迁移为 `mode`；`lock` 不持久化。
- [x] footer badge：`focus` / `locked`。

验收：

```text
focus 下换节点：region 和 layout 变化
lock 下换节点：region 和 layout 不变，只有高亮/详情变化
lock -> focus 不重算；点任意 node 才重算（同一 anchor 也算）
lock -> focus -> 不点 node -> lock：不重算，恢复原 lock
lock 下改 layout/depth：围绕 anchor 重算，不围绕新选中节点
lock 下换 path：能解析 node -> focus；只解析 project -> full；无效 project -> 保持 lock + error
lock 进入时加载完整 calls 图（depth ∞）
```

---

## 5. M3 — 查找与命令（2 天）

- [ ] 顶栏 `Cmd+P` QuickOpen：
  - Files / Folders / Symbols 分区
  - `src/ma`、`*.ts`、`a|b`、正则
  - Zoom to result / Only results / Symbols only
- [ ] `Cmd+K` CommandPalette：把 `lib/shortcuts.ts` 升级成命令注册表。
- [ ] `Cmd+/` 快捷键总览。
- [ ] URL state 扩展：`?edgeKind=`、`?collapsed=`、`?filter=`，与现有 `?path=` 并存。
- [ ] 新增状态可分享 URL 还原。

---

## 6. M4 — Changes / snapshot diff（原 `huge`）

> 原想法：`git/jujutsu worktree/commit diff`

放在这里的原因：需要先有 file/folder 模型、边 kinds、稳定选择模型；直接做 diff 会绑死在符号卡片上。

### 推荐方案：diff 的最小单元是 GraphSnapshot，不是 worktree

```text
GraphSnapshot = {
  meta: { root, commit?, change?, dirty?, schemaVersion, createdAt },
  files: [{ path, hash }],
  edges: [{ source, target, type, count }],
  // symbols?: 可选，后期再存
}

diffSnapshots(a, b) -> {
  filesAdded, filesRemoved, filesChanged,
  edgesAdded, edgesRemoved, edgesChanged,
}
```

优点：

- 同一套 diff 适用于 working tree、git commit、jj change、任意目录、离线缓存。
- worktree / `git archive` / jj 导出只是 **snapshot materializer**，不是 diff 模型本身。
- 已有 snapshot 时完全不需要临时 worktree；没有 snapshot 时才物化一次并缓存。
- UI 只需要“两个 snapshot”，不用知道 git/jj。

先复用已有能力：

> cbm 已经有 `compare_graphs(base_project, target_project)`，直接输出 node/edge 的 added/removed。不要先自己写符号级 diff 引擎。

最小实现：

- [ ] **文件级 snapshot 投影**：从 cbm repository-map 生成 `GraphSnapshot`（文件 + 文件级边）；`scripts/graph-snapshot.ts` 导出/导入 JSON（可 zstd）。
- [ ] `src/lib/graph/snapshot-diff.ts` 只做文件级 compare：按 `(source, target, type)` 比较；符号级交给 cbm `compare_graphs` 后再 roll up 到文件。
- [ ] CLI：`code-graph snapshot`、`code-graph diff --from A --to B`；优先调用 cbm `compare_graphs`。
- [ ] 每次索引后保存 snapshot（按 commit / dirty / content hash 命名）；保留最近 N 个，避免膨胀。
- [ ] UI：diff 模式叠加 added/removed/changed 颜色；先文件级，不先做符号级。
- [ ] snapshot 缺失时：git 用 `git archive`，jj 用 `jj workspace add` / `jj file` 导出，落到临时目录后索引；用完删除。
- [ ] 重命名先按 path 变化处理；相似度/rename 检测放后期，不阻塞 M4。
- [ ] 与 Code Canvas `Changes` 对齐：only changed、unchanged lines、context 后期再做。
- [ ] 工作区未提交变更可先复用 cbm `detect_changes` 做侧栏摘要，不把它当完整 graph diff。

分阶段：

- **M4a（小）**：两个 snapshot JSON + 文件级 diff + CLI；UI 只显示 added/removed 文件。
- **M4b**：cbm `compare_graphs` 符号级结果 roll up 到文件；边 kinds 着色。
- **M4c**：自动 snapshot 历史 + ref materializer（git archive / jj workspace）。
- **M4d（后期）**：rename 检测、unchanged lines、context、PR 注释。

为什么不是“以 worktree 为最小单元”：

- worktree 只是拿到另一份文件树的手段，成本高且绑定 git/jj。
- 用 snapshot 可以先缓存、离线比较、跨工具比较；worktree 只作为 fallback materializer。
- 文件级 snapshot 很小，适合先做；符号级 snapshot 很大，等需求明确再加。

---

## 7. M5 — 符号 / 语义 / 控制流（原 `huge`）

> 原想法：`if/while/try`、`align by timeline(concurrency)`、`data flow`

放在这里的理由：这些都需要符号级图层和更细的 cbm 数据；不应该阻塞 M1 文件级 UI。

### 符号层

- [ ] 从 cbm 按需加载选中文件的符号，不预渲染全量符号。
- [ ] 选中符号高亮 callers/callees，支持 Ask/Only 式逐层追链。
- [ ] 保持 `trace_path` / `GlobalSymbolPath` / 源码跳转。

### 控制流：if / while / try

目标：不新增一套 CFG 画布，先给现有 edge **叠加 control-flow 语义**。

数据模型（尽量小）：

```ts
interface FlowContext {
  groupId: string;       // 同一个 if/elif/else 或 try/catch/finally 组
  kind: "if" | "elif" | "else" | "while" | "try" | "catch" | "finally";
  role?: "branch" | "body" | "handler" | "cleanup";
  startLine: number;     // 控制块范围；while 激活用
  endLine: number;
}

// edge 上可选：
flow?: FlowContext;        // 最近/最内层控制结构，决定基础样式
line?: number;             // call site 行号；while body 判断用
```

注意：**不是**在 edge 旁边写 “CALL” 文字。edge 本来就有 `type: "CALLS"`；这里只是附加可选 style/metadata，默认不新增 label。

呈现方式 1：静态样式

- [ ] `if` edge：虚线。
- [ ] `while` edge：虚线 + `stroke-dashoffset` 循环动画。
- [ ] `try`：黄色；`catch`：红色；`finally`：绿色。
- [ ] 所有 flow 样式都是可选 class/data attribute；没有 flow 数据的 edge 保持现状。
- [ ] Edges 面板增加 `Flow` 分组和 overlay 开关；默认可以关闭，避免全图噪声。
- [ ] `code-graph.config.mjs` 可选提供 `edgeClass(edge)`；用户可覆盖/扩展 flow 样式，核心不引入样式 DSL。

呈现方式 2：激活态

- [ ] 点击/选中任意 flow edge，记为 `activeFlowGroup`。
- [ ] `if` 激活：高亮同组 `elif` / `else` 的边。
- [ ] `while` 激活：给 while body 内所有 edge 加循环动画。
- [ ] `try` / `catch` / `finally` 任一激活：高亮同组其他边。
- [ ] 只改 CSS class / opacity / animation，不重新布局、不重建边数组。
- [ ] `prefers-reduced-motion` 下关闭动画；动画边数设上限（如 200）。

嵌套规则（按“只高亮同级，嵌套不管”简化）：

- 基础样式取 `flow`（最近/最内层）。
- `if` / `try` 激活：只匹配 `edge.flow.groupId === activeFlowGroup` 的边；嵌套子组不动。
- `while` 激活：`edge.line` 落在该 while 的 `[startLine, endLine]` 内就加动画。这样 while body 里的嵌套 if 也会动，但不会高亮 if 的 else/elif 兄弟。
- 不再需要 `flowStack`；一条 edge 只带最近的 flow。
- 不在 v1 尝试“同一条边同时画 if 虚线和 while 动画”；嵌套的复合样式后期再定。

实现拆分：

- [ ] `src/lib/graph/control-flow.ts` 纯函数：`flowGroupKey`、`siblingsFor`、`edgeInWhileBody`、`resolveFlowClass`。
- [ ] `GraphView` 只加 class/data 属性 + CSS；不引入新布局算法。
- [ ] cbm 侧（或 graph-ui 的轻量 AST pass）只在 `CALLS` edge 上补 `flow` / `line`；USAGE/REFERENCES 不标，没有就不显示，保持兼容。
- [ ] 优先在 cbm 的 call 提取阶段记录祖先控制结构；graph-ui 不再重复全量解析源码。

已确认：

- 只标 **CALLS** edge；控制流与 symbol 无直接关系。
- `while` 用 `[startLine, endLine]` 覆盖 body 内嵌套 edge；`if`/`try` 只高亮同级。

### 数据流

- [ ] `data flow`：优先使用 cbm 的 `DATA_FLOWS`；没有时再考虑 tree-sitter/SCIP 补。
- [ ] 区分 read/write/param/return，避免把所有 USAGE 都画成 data flow。
- [ ] 先做 overlay 样式，不先做 taint/别名分析。

### 时间线 / 并发（暂不做）

> 原想法：`align by timeline(concurrency)`

结论：**暂缓，不进入 M5 的可执行列表。**

- 多任务时间线（应用启动时并行调用链、先后顺序、时序图）需要 trace/span、调用时间戳或运行时数据；当前 cbm 静态图不够，复杂度高，容易超出 code-graph 的定位。
- git/jj 提交时间线没有明确应用场景，暂不做。
- 如果以后做，优先做“静态 call depth + 人工顺序”的简化时间线，而不是完整时序图。

---

## 8. M6 — 互操作 / 导出（原 `huge`）

> 原想法：`raw mermaid text support`

### 先做导出，不做导入

- [ ] 文件级图导出 Mermaid `flowchart LR`：
  - 文件夹用 `subgraph`
  - 节点 id 用稳定 hash（避免 Mermaid 特殊字符）
  - 边 label 用 kind / count
  - `classDef` 映射颜色
  - 转义 `()[]{}|` 等 Mermaid 保留字符
- [ ] 导出入口：CLI `code-graph export --format mermaid` + UI Export 菜单。
- [ ] 只导出当前视图/选中子图，避免 blog 里出现 1,000 条边。
- [ ] 可选 `%% code-graph: ...` 注释保存极少量元数据，但不承诺可逆。

### Mermaid 导入（很后期，默认不做）

- Mermaid 文本不携带 cbm 的 symbol/edge metadata；要做可逆导入需要自定义 DSL，违背“代码小巧”。
- 因此先不做 import；如果未来做，另开 `mermaid-import` 实验，不进入主路径。

### 其他导出

- [ ] 统一 SVG / JSON / forAI / Mermaid 到同一导出模型。
- [ ] `code-graph.config.mjs` 只负责节点文本/HTML 渲染，不承担图导出格式。

---

## 9. v2 — Zig / WASM / WebGPU（不现在做）

- [ ] 抽象 `Scene`（typed arrays）+ `TextAtlas` + `Renderer` + `LayoutEngine`。
- [ ] v1 用 HTML/CSS/SVG + Canvas2D；v2 替换 renderer，不改数据层。
- [ ] 平板目标：
  - 首屏 heap ≤90MB / 元素 ≤3,000
  - 稳态 heap ≤150MB / 元素 ≤6,000 / 帧时 p95 ≤12ms
  - 切后台 0 rAF，恢复 ≤400ms
- [ ] 禁止现在把 UI 绑死 WebGPU；先验证文件级 UX。

---

## 10. 原 TODO 想法映射

| 原想法 | 新位置 | 说明 |
|---|---|---|
| `call flow` | **Done** | 已完成 |
| `no need for entry symbol` | **P0** | 不再作为必需入口；内部 QN 可保留 |
| `if/while/try` | **M5 控制流** | 叠加在原 edge 上；静态样式 + 激活态；不新增 CFG 画布 |
| `align by timeline(concurrency)` | **暂缓 / 不做** | 多任务时序需要运行时数据；commit 时间线无场景 |
| `data flow` | **M5 数据流** | 优先用 cbm `DATA_FLOWS`；先 overlay，不做 taint |
| `raw mermaid text support` | **M6 导出** | 先导出 blog；导入很后期，默认不做 |
| `git/jujutsu worktree/commit diff` | **M4 snapshot diff** | 最小单元是 GraphSnapshot；worktree 只是 materializer |

## 11. 已确认

- 新 path 的 project 无效：保持 lock + 报错，不切模式。
- `lock -> focus` 后、尚未点击 node 时改 layout/depth/filter：属于主动设置变化，允许围绕 anchor 重算。
- 下一次 node 激活（包括同一 anchor）才进入正常 focus 重算。
