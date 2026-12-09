# TODO — graph-ui-svelte / code-graph

> 定位不变：**符号级、可跳转、持久索引、Agent 原生**。文件级 dependency 视图向
> Code Canvas 学习，但 v1 不追 WebGPU。
>
> 已完成的历史实现不再逐条保留；只维护“现状摘要 + 下一步可执行项”。

## 0. 现状摘要

- **数据/投影**：symbol、file、folder、compound layout、fold rollup、file-level
  dependency、`granularity × treeBy`、node label filter 已完成。
- **配置**：`built-in < global < workspace`；workspace 隐藏配置替代可见配置；
  `graph` / `labels.hide` / `ui` 写回 JSONC；Setup 显示 effective/ignored。
- **画布**：ELK compound、folder 容器、full/focus/lock、EdgeLayer SVG 批次、
  >2,000 边 Canvas2D、nearest-edge 命中。选择态只用两个 opacity 层：相关
  全亮、无关变淡；active 用强调色底 + 自适应文字，direct 用反色卡，path
  保持普通卡，手动 edge 用单强调色虚线 marching ants。
- **导出**：`renderGraphLayoutSvg()` 纯数据 snapshot，支持 folder/custom renderer/
  selection；GraphView 不再 clone 实时 DOM。
- **路径/搜索**：`?path=` 单一状态、全局符号路径、path-bar 模糊补全、跳转源码。
- **测试**：单元、web e2e、Fresh、VS Code webview 均有覆盖；性能 reporter 只告警。

未完成的设计确认：dock 上下顺序、Setup 关闭按钮方位、lock 是否持久化。它们不阻塞
下面的实现。

## 1. 近期（按执行顺序）

### 1.0 Layout / cancellation

- [x] `grid` 加入 layout 下拉框末尾；默认仍为 `layered`。
- [x] full 模式先画 grid，再用 AbortSignal + ELK Web Worker 异步替换。
- [x] 浏览器使用 `@openedges` WASM module worker；Node/TUI 使用其 native/WASM direct。
- [x] CSP 保留 `worker-src`；VSCode webview 暂用 `elkjs` fallback。
- [x] 相机中心限制在 current node bbox 向四周扩展 100% 的范围内；拖拽/键盘/wheel
  都经过同一个 clamp，边界基于 graph 坐标而非 viewport。
- [x] cbm 请求 / graph load 接入 AbortSignal：请求、BFS 重试与详情加载都可中断；
  `request-id` 继续作为结果正确性守卫。
- [x] ELK WASM/SIMD benchmark（2026-12-09，真实 1587 节点 fixture）：
  - `elkjs@0.12.2`：与 0.10.2 输出逐字节相同，性能约持平。
  - `kieler/elkjs#376`：自建 WASM，约 2.6x；仍是 draft/unpublished，不引入。
  - `@openedges/elk-layout`：WASM 约 40x、native 约 45x；layered/force 输出与
    elkjs 几何一致。浏览器 WASM ~5.6MB，需 `wasm-unsafe-eval` + SIMD + 许可证审查。
  - 结论：standalone web / Node/TUI 已接入；详情见
    [`docs/layout-benchmark.md`](docs/layout-benchmark.md)。
- [x] Web 构建仍有 main/WASM 双份 asset，后续去重。
- [ ] 若 VSCode 全量布局成为瓶颈，加 extension host native ELK
  `child_process.spawn` / `worker_threads` runner（webview 通过 postMessage
  转发 graph JSON）；桌面/远程 extension host 可行，vscode.dev 不可行。
  VSIX 需额外携带平台 `@openedges/elk-layout-*` addon；当前未做。

当前实现说明见 [`docs/layout-pipeline.md`](docs/layout-pipeline.md)。

### 1.1 CardLayer — HTML 节点卡片池

- [x] 标准节点改为 HTML overlay（file/folder/symbol 的标准卡片），SVG 只保留
  edge/folder/自定义 renderer；custom `nodeRender` 继续 `foreignObject`。
- [x] 只渲染可见 + 预取范围内的卡片，使用 `content-visibility: auto`；软预算
  240 卡，硬上限 400；超过 400 切换 LOD path（每种 relation 一条 SVG path）。
- [x] 保持 zoom/pan、选中/直连 ring、搜索命中、键盘 `Enter`/空格、双击跳转。
- [x] 导出继续走 `renderGraphLayoutSvg()`，绝不能依赖 HTML overlay。
- [x] 216/1587 节点确定性 fixture：`tests/card/budget.spec.ts`（独立 mock cbm
  repository，不依赖 daemon）；216 卡走 HTML，1587 走 LOD 且可点选。
- [ ] 验收：216 卡首帧 <400ms（production preview + 216 fixture 实测 373ms
  到出现首张卡）；平移 60fps 未测；缩放文字清晰、卡片 Tab 已覆盖。

当前第一刀已落地：标准卡片在 SVG 内的一层 HTML `foreignObject` 中，随同一
transform 缩放/平移，卡片是原生 `button`；默认 `code-graph.config.mjs` 不再
导出 `renderNodeHtml`，因此默认走卡片层，只有显式自定义 HTML 才走旧
`foreignObject`。`NodeCardLayer.svelte`、`tests/web/card-layer.spec.ts` 和
`tests/web/custom-renderer.spec.ts` 覆盖标准/自定义两条分支、键盘、wheel、拖动
和拖动不误选。`tests/card-layer.test.ts` 覆盖视口/预取预算、LOD path 和命中；
`tests/card/budget.spec.ts` 用独立 mock repository 固定 216/1587 两种规模。
下一步只剩首帧/平移性能测量与 LOD 的可访问性收口。

### 1.2.0 二次分析 / code quality overlay

定位：不改变图成员，只给当前图叠加解释性指标。`filter` 只用于改变可见集合，
`overlay` 用于装饰/解释。先做局部、确定性、无后端依赖的指标。

调研来源（2026-12-09）：

- [Code Health Meter (ACM TOSEM)](https://dl.acm.org/doi/10.1145/3737670)：graph density、
  centrality、instability、SCC cycle、community detection；用图指标做 code health。
- [Evolution patterns of software-architecture smells](https://jacobkrueger.github.io/assets/papers/Gnoyke2024ArchitectureSmellEvolution.pdf)：
  cyclic dependencies、unstable dependencies、hub-like dependencies 的演化。
- [codeknit graph analyze](https://awslabs.github.io/codeknit/guides/graph-commands/)：
  22 个图算法，含 Tarjan SCC、hub/orphan、instability、betweenness、articulation、
  PageRank、transitive fan-in、reachability、change propagation。
- [OXD Labs: Your codebase is a graph](https://labs.oxd.com/experiments/your-codebase-is-a-graph/)：
  21 个 code-graph 指标，含 cyclic、god class、dead code、coupling/cohesion、
  size distribution、documentation、connectivity；强调 dead-code false positive 要保守。
- [Meta: Code Improvement Practices](https://www.arxiv.org/pdf/2504.12517v1)：
  code centrality 可由 dependency + author + co-change 网络组合计算。
- [HN: Measuring the sloppiness of code](https://news.ycombinator.com/item?id=49658311) /
  [cyclomatic complexity](https://news.ycombinator.com/item?id=39300629)：可理解性、
  dependency graph 可解释性；单一指标容易被 Goodhart's law 利用。
- [CodeCharta](https://github.com/MaibornWolff/codecharta)：用 area/height/color 编码
  loc/complexity/churn/authors，用 temporal coupling 找隐式耦合。

指标 backlog：

- [x] fan-in / fan-out（distinct CALLS neighbor）
- [x] instability `I = Ce / (Ca + Ce)`
- [x] PageRank（24 轮，damping 0.85）
- [x] SCC cycle membership（Tarjan）
- [x] dead-code candidate（无 caller 且非 entry/export/test/route/file）
- [ ] betweenness centrality / articulation points（瓶颈/单点故障）
- [ ] transitive fan-in（blast radius）与 reachability from entries
- [ ] cycle ratio（in-cycle nodes / all nodes）
- [ ] hub score（高 fan-in + 高 fan-out 的组合）
- [ ] architectural smell：unstable dependency、hub-like dependency、god class
- [ ] coupling/cohesion、density、clustering coefficient
- [ ] change coupling / churn / author count（需要 git 时间窗口）
- [ ] complexity / LOC / documentation（需要 cbm 或文件级分析）
- [ ] file/package rollup 后的同一套指标

已实现的 v1 可视化（`src/lib/graph/metrics.ts` + `MetricLayer.svelte`）：

- `traffic`：caller+callee 越多，节点外圈越粗；卡片显示 `in N · out N`
- `fragility`：instability 越高越不稳定；stable 实线，unstable 虚线；显示 `I 0.xx`
- `risk`：SCC 成员红色虚线，dead-code candidate 灰色点线；卡片显示 `cycle` / `dead`
- 指标只在当前可见图计算；ring 不是唯一通道，卡片同时给数值/文字
- 未做：LOD 的逐节点数值标签、阈值/图例配置、backend 指标合并


### 1.2.1 自举审计（2026-12-09）

用重新索引后的 cbm 图（2,964 nodes / 9,626 edges；1,011 functions / 1,671 CALLS）
审计自身。以下只是 review 候选，不是质量判决。

事实：

- `src/App.svelte` 曾是最大热点：61 个函数、约 900 行函数体、跨 23 个文件发出 62 次
  CALLS；文件当时约 1,490 行，超过 1,000 行软上限。
- 跨文件 fan-in 最高的是 `src/lib/symbol-path.ts`（29 calls / 9 peers）、
  `src/lib/config.ts`（25 / 6）、`src/lib/state/url-sync.ts`（15 / 1）。
- 大函数：`terminal.renderCanvas` 210 行 / complexity 29；
  `neighborhood.loadNeighborhood` 169 / 26；`layout.layoutCompoundGraph` 146 / 15；
  `layout.layoutGraphView` 125 / 15；hosts 的 `createExtensionApi` 122–166 行。
- SCC 只有 2 个：`config.parse ↔ parseJsonc`、`CodeInput.focus ↔ activate`。
- TUI 的 `tui/plugin.ts` 789 行、59 个函数，但 TUI 仍是独立路径，暂不与 GUI 同批重构。

本轮已做：

- [x] 从 `App.svelte` 抽出 held-key camera loop 到
  `src/lib/actions/viewport-input.ts`，提供注入式 scheduler 和 4 个单测。
- [x] 抽出 load/source/repository-cache/reload orchestration 到
  `src/lib/state/graph-loader.ts`；保留 graph `AbortSignal`、request-id 与
  repository-map 复用边界。
- [x] 抽出 projection/layout/depth/labels/view-mode 控制到
  `src/lib/state/view-controls.ts`，用显式 context 而不是 App 内闭包。
- [x] `App.svelte` 从约 1,490 行降到约 960 行；函数体口径 1,023 → 约 430 行。
- [x] 把 layout 的 ELK worker 生命周期抽到 `layout-engine.ts`，坐标/边路由
  抽到 `layout-geometry.ts`；`layout.ts` 669 → 521 行，engine/geometry 单测边界不变。
- [x] 命名与 vocabulary 对齐：`symbol-kind.ts` → `node-kind.ts`；
  `node-label.ts` → `node-subtitle.ts`（前者是 cbm label 归一化，后者是卡片副标题，
  不再和 UI 的 labels 控件/`node-label` CSS 混淆）。

下一轮候选（按收益/风险排序）：

- [ ] 拆 `terminal.renderCanvas` 的 node/edge/canvas 段落；TUI 输出 snapshot 必须逐字节
  不变。
- [ ] 继续拆 `layoutGraphView` / `layoutCompoundGraph` 的 compound tree 与 flatten 阶段。
- [ ] `symbol-path` 与 `url-sync` 的 fan-in 高但语义稳定，优先补 characterization
  tests，不为了降 fan-in 强行拆。

### 1.2 Edges / Selection 控制面

- [ ] `EdgesPanel`：每种 kind 一行（布局勾选 / 仅隐藏 / count），hover 高亮，
  选中文件只亮自己的边。
- [ ] `Which pairs`：Type-only / Re-exports / Barrels；无 cbm 数据时灰置 + tooltip。
- [ ] backwards edge 标红 + Within/Between folder 子开关。
- [ ] 选择模型：点击、Cmd/Ctrl+click、Shift+click、Shift+drag、Esc。
- [ ] `SelectionPanel`：按 kind 列 callers/callees，可逐条勾选。
- [ ] `NoticeStack`：右下角显示隐藏规则/过滤数量，可一键撤销。
- [ ] off-screen dependency 边缘提示；footer 预算徽章
  `cards / edges / lod`。

### 1.3 文件级 resolver 缺口

- [ ] Svelte / Vue / Astro 组件 `Renders`。
- [ ] barrel / re-export / re-export pair。
- [ ] tsconfig paths / Vite alias。
- [ ] HTML / CSS / Markdown / 资源引用。
- [ ] Go / Rust / C / C++ / Java 文件级边验证。
- [ ] 保持符号图按需展开，不在 full repository 预渲染全部 symbol 卡。

### 1.4 配置平台化

- [ ] 删除 storage 中仍重复的 `view/ui` 缓存，只保留 session 状态。
- [ ] `platform / hosts` 分组：cbm baseUrl/端口等机器级字段收敛到 global-only；
  workspace 出现本机端口时 warning/拒绝。
- [ ] 决定 VS Code `source` / `cbmBaseUrl` 保留为 host bootstrap，还是迁入 global
  JSONC；不要把 `vscode/fresh/web` 做成顶层命名空间。
- [ ] workspace 只放 `backends.*` 身份映射；global 放 UI 默认值和 endpoint。
- [ ] `treeBy=module` 等真实 module path，待 cbm 提供。

### 1.5 导航与快捷键

- [ ] `Cmd+P` QuickOpen：Files / Folders / Symbols 分区，支持 `src/ma`、`*.ts`、
  `a|b`；结果可 zoom/filter。
- [ ] `Cmd+K` CommandPalette：把 `lib/shortcuts.ts` 升级成命令注册表。
- [ ] `Cmd+/` 快捷键总览。
- [ ] URL state 扩展：`?edgeKind=`、`?collapsed=`、`?filter=`。
- [ ] `E` / `C` 展开/折叠一层，`Shift+E` / `Shift+C` 全量；`r` 保持 reload。
- [ ] `F` 指针处放大，`Shift+F` fit all，双击 fly-in。
- [ ] 平板预算：卡片 ≤400、图层元素 ≤6,000、默认聚合视图 216 卡。

### 1.6 CanvasShell（可选，Code Canvas 式）

- [ ] 顶栏 + 左 rail + 左面板 + 画布 + 右面板 + 右 rail。
- [ ] 只在 CardLayer 稳定后做；不要为了 shell 改数据契约。

## 2. M4 — Snapshot diff

diff 的最小单元是 `GraphSnapshot`，不是 worktree。

```text
GraphSnapshot = {
  meta: { root, commit?, change?, dirty?, schemaVersion, createdAt },
  files: [{ path, hash }],
  edges: [{ source, target, type, count }],
}
```

- [ ] 文件级 snapshot 投影 + `scripts/graph-snapshot.ts` 导出/导入 JSON。
- [ ] `snapshot-diff.ts`：按 `(source, target, type)` 比较 added/removed/changed。
- [ ] CLI：`code-graph snapshot` / `code-graph diff --from A --to B`；优先复用 cbm
  `compare_graphs`。
- [ ] UI diff overlay：先文件级，不接符号级；added/removed/changed 颜色。
- [ ] snapshot 缺失时再用 git archive / jj workspace materialize；重命名先按 path
  变化处理。
- [ ] 工作区变更摘要可先复用 cbm `detect_changes`，不把它当完整 graph diff。

## 3. M5 — 符号 / 控制流 / 数据流

### 符号层

- [ ] 选中文件按需加载符号，不预渲染全量。
- [ ] 选中符号逐层追 callers/callees，保留 `trace_path` / `GlobalSymbolPath` / 跳转。

### 控制流

- [ ] `src/lib/graph/control-flow.ts` 纯函数：`flowGroupKey`、`siblingsFor`、
  `edgeInWhileBody`、`resolveFlowClass`。
- [ ] 只给 `CALLS` edge 加 `flow?: { groupId, kind, role, startLine, endLine }`；
  `if/elif/else`、`while`、`try/catch/finally` 用 class/data 叠加，不新增 CFG 画布。
- [ ] `if` 虚线；`while` 虚线 + 可选循环动画；`try/catch/finally` 颜色；全部可用
  overlay 关闭。
- [ ] 激活只高亮同级 flow 组；`while` 按 `[startLine, endLine]` 覆盖 body；
  `prefers-reduced-motion` 关闭动画，动画边数上限 200。

### 数据流

- [ ] 优先 cbm `DATA_FLOWS`；区分 read/write/param/return；先 overlay，不做 taint。

### 暂不做

- `align by timeline` / 多任务时序：需要运行时 trace，暂缓。
- git/jj 提交时间线：无明确场景，暂缓。

## 4. M6 — 导出

- [ ] Mermaid `flowchart LR`：folder → subgraph；稳定 hash id；edge kind/count；
  `classDef`；只导出当前视图或选中子图。
- [ ] CLI `code-graph export --format mermaid` + UI Export 菜单。
- [ ] Mermaid 导入暂不做（不可逆，需要自定义 DSL）。

## 5. v2 — Zig / WASM / WebGPU

- [ ] 抽象 `Scene`（typed arrays）+ `TextAtlas` + `Renderer` + `LayoutEngine`。
- [ ] v1 保持 HTML/SVG + Canvas2D；v2 只替换 renderer，不改数据层。
- [ ] 平板目标：首屏 heap ≤90MB / 元素 ≤3,000；稳态 heap ≤150MB /
  元素 ≤6,000 / p95 ≤12ms；后台 0 rAF，恢复 ≤400ms。

## 6. 已确认决策

- 新 path 的 project 无效：保持 lock + 报错，不切模式。
- `lock -> focus` 后未点 node 时改 layout/depth/filter：允许围绕 anchor 主动重算。
- lock 下换选中节点不重算 region/layout；换 project/path 走 `full_or_focus`。
- snapshot diff 以 `GraphSnapshot` 为单元；worktree 只是 materializer。
- 控制流只标 `CALLS`；嵌套只高亮同级，不展开 flow stack。
