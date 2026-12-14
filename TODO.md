# TODO — graph-ui-svelte / code-graph

> 定位：**符号级、可跳转、持久索引、Agent 原生**。文件级视图向 Code Canvas
> 学习，但 v1 不追 WebGPU。
>
> 这是当前唯一活跃计划。旧的 `rules/cbm/TODO.md` 已移入回收站，不再维护。

## 0. 现状摘要

- **数据/投影**：symbol、file、folder、compound layout、fold rollup、file-level
  dependency、`granularity × treeBy`、node label filter 已完成。
- **配置**：`built-in < global < workspace`；workspace 隐藏配置替代可见配置；
  `graph` / `labels.hide` / `ui` 写回 JSONC；Setup 显示 effective/ignored。
- **画布**：ELK compound、folder 容器、unlock/lock、EdgeLayer SVG 批次、
  >2,000 边 Canvas2D、nearest-edge 命中、camera 边界。选择态用两个 opacity 层
  和三种卡片样式；手动 edge 用单强调色虚线 marching ants。
- **导出**：`renderGraphLayoutSvg()` 纯数据 snapshot，支持 folder/custom renderer/
  selection；GraphView 不 clone 实时 DOM。
- **路径/搜索**：`?path=` 单一状态、全局符号路径、path-bar 模糊补全、跳转源码。
- **二次分析**：`traffic` / `fragility` / `risk` / `balance` overlay；本地确定性
  metrics；空闲时 MDjson 按 overlay 排行并分页。`balance` 是调用树深宽平衡的
  review 候选，模型与来源见 [`docs/metric-balance.md`](docs/metric-balance.md)。
- **测试**：单元、web e2e、Fresh、VS Code webview 均有覆盖；性能 reporter 只告警。

已知结构基线（2026-12-11，cbm 自索引）：

```text
graph-ui-svelte: 2,964 nodes / 9,626 edges
App.svelte:       960 lines
layout.ts:        521 lines（engine/geometry 已拆出）
```

## 1. Agent-native 设计原则

Agent 当前更多在用 cbm MCP 查图，code-graph 主要作为视觉辅助。要真正做到
Agent 原生，优先级不是“再加一个面板”，而是让同一份图可以被稳定读取、复现和
审查。

1. **Text-first**：Agent 不应依赖截图、DOM 解析或浏览器点击才能拿到图数据。
2. **同一份事实**：UI、CLI、MCP adapter 共用纯分析函数和同一套 DTO；不在前端
   和 CLI 各写一套 `mapNode`。
3. **明确不知道**：区分“确认没有边”“没有解析到边”“当前投影不包含该类边”。
4. **可复现**：commit、索引时间、scope、overlay、depth 都要进入链接和 digest。
5. **稳定契约**：节点/边 ID、字段名、`schemaVersion` 稳定；破坏性变更显式升版。
6. **本地确定性**：metrics/digest 不依赖新的后端端点；可先由 CLI/Node 复用纯函数。
7. **CLI 消融格式参数**：digest 不设计 `--format md|json`；直接提供两个入口：
   `code-graph md` / `code-graph json`。
8. **不做通用查询语言**：Agent 需要 typed query（neighborhood/rank/diff），
   不是把 Cypher 暴露出去。

## 2. 实现步骤

### M0. 收尾与已知缺口

- [ ] CardLayer 验收：216 卡首帧 <400ms（已有 373ms 数据）；平移 60fps 实测。
- [ ] 核实/完成 web 构建 main/WASM 双份 asset 去重（旧 TODO 状态与文案不一致）。
- [x] web orchgraph 改用 ELK worker，不再加载 direct-WASM 的虚拟资产 URL；
      `tests/web/orchgraph.spec.ts` 覆盖。
- [x] 移除 orchgraph 的“focused graphs only”硬限制；full 会被执行。
- [x] >500 nodes 的 terminal 布局改用 bounded grid，避免 layered 的 28k 宽字符画；
      1912 nodes 现在是约 1650×415 格，可渲染。
- [ ] terminal LOD / 视口裁剪 / Canvas2D 文本层；大图仍会一次性生成完整字符画。
- [ ] 可选：VSCode extension host native ELK runner；仅在 webview 全量布局成为
      瓶颈时做。VSIX 需携带平台 `@openedges/elk-layout-*` addon。

### M1. Agent 数据面（P0）

目标：不打开浏览器也能拿到与 UI 一致、可复现、带新鲜度信息的图摘要。

#### M1.1 共享分析入口

- [x] 新建 `src/lib/analysis/` headless 入口；digest 直接复用
      `metrics.ts` 的 deterministic metrics / ranking，不再另写一套。
      `ai-context.ts` 的纯行构造仍待迁移。
- [x] 定义 `DigestDocument`：
      `schemaVersion`、`project`、`root`、`commit`、`dirty`、`indexedAt`、
      `scope`、`nodes`、`edges`、`coverage`、`truncatedReason`。
- [x] 节点字段：稳定 id（qualified name）、`kind`、`qualifiedName`、`name`、
      `path`、`file`、`line`、`column`、`metrics`、`reasons`。
- [x] 边字段：`source`、`target`、`type`、`count`；重复关系聚合计数。
- [x] 默认分页/截断：`page=1`、`pageSize=20`；返回 `total`、`returned`、
      `truncatedReason`；只把当前页诱导出的边放进 digest。
- [x] 增加 characterization tests：固定 fixture 的 JSON 字段、排序、分页、
      `pageSize=∞`、空图、截断图。

#### M1.2 CLI 入口（无 `--format`）

- [x] `code-graph md [scope...]`：输出 Markdown（适合直接进上下文）。
- [x] `code-graph json [scope...]`：输出 JSON（适合程序消费）。
- [x] 两个命令共享 scope 参数：
      `--project`、`--path`、`--depth`、`--overlay`、`--page`、`--page-size`、
      `--max-nodes`；不提供 `--format`。
- [x] 复用 deterministic 排行/分页语义；Markdown 保留有序列表和空 section
      的 `none` 约定。
- [x] 日志进 stderr，stdout 只放 digest；错误用非零退出码。
- [x] 增加 CLI 快照测试：`md` / `json` 各一份，保证字段和格式稳定。

#### M1.3 新鲜度与完整性

- [ ] digest 和 UI 都展示：`commit`、`dirty`、`indexedAt`、索引 schema、
      `truncated`、`coverage`。
- [ ] UI 加不打扰的 badge/banner：`indexed 12m ago · HEAD moved N files`。
- [ ] 区分 `unresolvedEdges` 与 `missingResolvers`；不要把“没解析到”渲染成
      “没有依赖”。
- [ ] cbm `index_status` 的覆盖信息接入 metadata；索引过期时允许一键重索引。

#### M1.4 可复现深链

- [ ] 扩展 URL state：`overlay`、`depth`、`direction`、`labels`、`page`、
      `edgeKind`、`collapsed`、`filter`。
- [ ] 支持文件 path 和符号级定位；稳定 id 可放进链接。
- [ ] 增加 `Copy link` / `Open in code-graph`；cbm MCP 结果可直接生成链接。
- [ ] 链接必须能恢复“当前选中节点 + overlay + 图范围”。

#### M1.5 Agent 自动化钩子

- [ ] 根节点提供 `data-graph-ready="true"`，只在 layout/card/edge 稳定后设置。
- [ ] 提供 `data-layout-state="grid|elk|settled"`。
- [ ] 测试模式关闭 marching ants/过渡动画/字体异步对布局的影响。
- [ ] 可选：standalone/dev 下只读 `window.__codeGraphAgent`（snapshot/selection/
      metrics/open）；不进 VSCode webview。
- [ ] 用 ready 信号替换 e2e 里的时序等待，消解 `edge.spec.ts`、
      `card/budget.spec.ts` 的偶发超时。

### M2. Snapshot diff（P0，提前）

Agent 的 review 工作流比 CanvasShell/v2 更依赖 diff。

- [ ] `GraphSnapshot`：`meta { root, commit, dirty, schemaVersion, createdAt }`、
      `files [{ path, hash }]`、`edges [{ source, target, type, count }]`。
- [ ] `scripts/graph-snapshot.ts` 导出/导入 JSON。
- [ ] `snapshot-diff.ts` 按 `(source, target, type)` 比较 added/removed/changed。
- [ ] CLI：`code-graph diff-md` / `code-graph diff-json`（沿用无 `--format` 约定）；
      `--from` / `--to`。
- [ ] UI diff overlay：先文件级，不接符号级；added/removed/changed 用不同线条/
      端点标记，不把颜色作为唯一通道。
- [ ] snapshot 缺失时再 materialize git archive / jj workspace；重命名先按 path
      变化处理。
- [ ] 工作区摘要可复用 cbm `detect_changes`，但不能替代完整 graph diff。

### M3. 指标 rollup 与解释（P1）

- [x] 新增 `balance` 二次分析 demo：CALLS 子树的 `reachable` / `callDepth` /
      `idealDepth`，用平衡 b 叉树做 null model；区分 `deep` / `flat` / `leaf`。
      UI 用长虚线/点线 + 文本编码方向；CLI `md|json --overlay balance`；
      digest 增加 `balance`、`balanceKind`、`reachable`、`callDepth`、`idealDepth`
      与 review reason。测试节点按 DAMP 原则排除，不强行“修”测试复用。
- [ ] 为 `balance` 建 GitHub/corpus 反馈循环：snapshot + review/refactor 结果，
      拟合 `branching` / `deepWeight` / `flatWeight` 与阈值；训练/保留集、
      分语言切片、参数版本进入 snapshot/digest。
- [ ] 把 `balance` 与 duplication/interface complexity/provenance 合并前，先补
      “缺边会让链条看起来更短”的 coverage 提示，避免把缺数据当结构结论。
- [ ] file / package rollup 后的同一套 metrics：fan-in、fan-out、instability、
      cycle、dead、PageRank。
- [ ] 每个结论带 `reasons`：dead 的无 caller/非 export/test/entry 判定；
      cycle 的 SCC 成员；instability 的 `Ce/(Ca+Ce)` 分子分母。
- [ ] 明确 `candidate`，不把指标当质量判决；避免 dead-code false positive。
- [ ] 指标只在当前可见图/明确 scope 计算，并在 digest 中给出 scope 和分母。
- [ ] 补 backlog：betweenness/articulation、transitive fan-in、reachability、
      cycle ratio、hub score、coupling/cohesion、density、clustering coefficient。
- [ ] 需要 git 时间窗口的指标（churn、author count、change coupling）单列，不能
      阻塞本地确定性指标。
- [ ] 需要 cbm/文件级数据的指标（complexity、LOC、documentation）单列。

### M4. 可信度与 resolver（P1）

文件级图“少边”比多边更危险；先让缺口可见，再补 resolver。

- [ ] 边 provenance：resolver 类型、置信度、原始位置；未解析边单独统计。
- [ ] `coverage` overlay/图例：unresolved、ambiguous、excluded by projection。
- [ ] Svelte / Vue / Astro 的 `Renders`。
- [ ] barrel / re-export / re-export pair。
- [ ] tsconfig paths / Vite alias。
- [ ] HTML / CSS / Markdown / 资源引用。
- [ ] Go / Rust / C / C++ / Java 文件级边验证。
- [ ] 符号图按需展开，不预渲染全量 symbol 卡。

### M5. 控制面、导航与配置（P2）

#### M5.1 边与选择

- [ ] `EdgesPanel`：每种 kind 一行（布局勾选 / 仅隐藏 / count），hover 高亮；
      选中文件只亮自己的边。
- [ ] `Which pairs`：Type-only / Re-exports / Barrels；无 cbm 数据时灰置 + tooltip。
- [ ] backwards edge 标红 + Within/Between folder 子开关。
- [ ] 选择模型：点击、Cmd/Ctrl+click、Shift+click、Shift+drag、Esc。
- [ ] `SelectionPanel`：按 kind 列 callers/callees，可逐条勾选。
- [ ] `NoticeStack`：右下角显示隐藏规则/过滤数量，可一键撤销。
- [ ] off-screen dependency 边缘提示；footer 预算徽章 `cards / edges / lod`。

#### M5.2 导航

- [ ] `Cmd+P` QuickOpen：Files / Folders / Symbols 分区，支持 `src/ma`、`*.ts`、
      `a|b`；结果可 zoom/filter。
- [ ] `Cmd+K` CommandPalette：把 `lib/shortcuts.ts` 升级成命令注册表。
- [ ] `Cmd+/` 快捷键总览。
- [ ] `E` / `C` 展开/折叠一层，`Shift+E` / `Shift+C` 全量；`r` 保持 reload。
- [ ] `F` 指针处放大，`Shift+F` fit all，双击 fly-in。
- [ ] 平板预算：卡片 ≤400、图层元素 ≤6,000、默认聚合视图 216 卡。

#### M5.3 Runtime 交互统一

目标：web D3、web orchgraph、Fresh 共享同一套 user action 语义，只有 camera/
viewport 实现不同。

- [ ] 把节点/边点击、激活、跳转、清除选择收敛到纯 action 模块；渲染器只负责
      命中测试和调用 `GraphViewHandle`。
- [x] orchgraph web 暴露 `fit` / `focusNode` / `panScreen` / `zoomBy`，与 D3 的
      `GraphViewHandle` 同名。
- [ ] Fresh 的 camera adapter 补齐同一组 API；`snapshot` 仍未统一。
- [x] 抽出 `clickEdge()` 两步语义，D3 已使用。
- [ ] orchgraph 边命中与 Fresh 边操作接入同一个 helper。
- [ ] orchgraph web 增加边命中（沿用 `TerminalCanvas.edges[].cells`）并复用
      统一 action；未命中时清除选择。
- [ ] Fresh 的 camera/action adapter 与 web 同名 API；Fresh 只保留 `editor.*`
      side effects。
- [x] Fresh 顶部改为 `[?] Help`；鼠标点击或 native cursor 在该 label 上按 Enter
      都进入帮助界面，Fresh e2e 覆盖。
- [x] Fresh 的 `[?]`、toolbar hit testing 已收敛到 `panel-chrome`。

#### M5.4 配置平台化

- [ ] 删除 storage 中仍重复的 `view/ui` 缓存，只保留 session 状态。
- [ ] `platform / hosts` 分组：cbm baseUrl/端口等机器级字段收敛到 global-only；
      workspace 出现本机端口时 warning/拒绝。
- [ ] 决定 VS Code `source` / `cbmBaseUrl` 保留为 host bootstrap，还是迁入 global
      JSONC；不要把 `vscode/fresh/web` 做成顶层命名空间。
- [ ] workspace 只放 `backends.*` 身份映射；global 放 UI 默认值和 endpoint。
- [ ] `treeBy=module` 等真实 module path，待 cbm 提供。

### M6. 符号 / 控制流 / 数据流（P2）

- [ ] 选中文件按需加载符号，不预渲染全量。
- [ ] 选中符号逐层追 callers/callees，保留 `trace_path` / `GlobalSymbolPath` / 跳转。
- [ ] `src/lib/graph/control-flow.ts` 纯函数：`flowGroupKey`、`siblingsFor`、
      `edgeInWhileBody`、`resolveFlowClass`。
- [ ] 只给 `CALLS` edge 加 `flow?: { groupId, kind, role, startLine, endLine }`；
      `if/while/try` 用 class/data 叠加，不新增 CFG 画布。
- [ ] `if` 虚线；`while` 虚线 + 可选循环动画；`try/catch/finally` 颜色；全部可用
      overlay 关闭。
- [ ] 激活只高亮同级 flow 组；`while` 按 `[startLine, endLine]` 覆盖 body；
      `prefers-reduced-motion` 关闭动画，动画边数上限 200。
- [ ] 数据流优先 cbm `DATA_FLOWS`；区分 read/write/param/return；先 overlay，不做
      taint。

### M7. 导出与可选画布（P3）

- [ ] Mermaid `flowchart LR`：folder → subgraph；稳定 hash id；edge kind/count；
      `classDef`；只导出当前视图或选中子图。
- [ ] CLI `code-graph export-mermaid` + UI Export 菜单；沿用无 `--format` 约定。
- [ ] Mermaid 导入暂不做（不可逆，需要自定义 DSL）。
- [ ] CanvasShell（可选）：顶栏 + 左 rail + 左面板 + 画布 + 右面板 + 右 rail；
      只在 CardLayer 稳定后做，不改数据契约。
- [ ] v2（可选）：抽象 `Scene`（typed arrays）+ `TextAtlas` + `Renderer` +
      `LayoutEngine`；v1 保持 HTML/SVG + Canvas2D。
- [ ] 平板目标：首屏 heap ≤90MB / 元素 ≤3,000；稳态 heap ≤150MB /
      元素 ≤6,000 / p95 ≤12ms；后台 0 rAF，恢复 ≤400ms。

### M8. 自举重构（持续）

- [ ] 拆 `terminal.renderCanvas` 的 node/edge/canvas 段落；TUI snapshot 逐字节不变。
- [ ] 继续拆 `layoutGraphView` / `layoutCompoundGraph` 的 compound tree 与 flatten。
- [ ] `symbol-path` / `url-sync` fan-in 高但语义稳定：优先补 characterization tests，
      不为降 fan-in 强行拆。
- [ ] 每次拆分先补测试；功能改动和模块化重构分开提交。

### M9. Web 布局系统（远期，独立基础库）

- [x] 不做 dockview；目标是 niri 式滚动平铺 + 自定义重设计。
- [x] 评估结论：不 fork dockview。dockview-core 约 96.5KB gzip + 12.8KB CSS、
      43k 生产 LOC，其中约 60% 是 tab/group/floating/popout；固定视口 + tab 模型
      与 niri 的滚动列冲突。Golden Layout / FlexLayout / rc-dock / Lumino 仍是
      tab/视口模型，不能省掉重写。plancia 只作为 niri 交互参考。
- [ ] 方向：独立 `graph-layout` 基础库，headless TS core（LayoutDoc + 命令 +
      校验/迁移）+ Svelte 5 adapter；先做纯命令与 round-trip 测试，再接 UI。
- [ ] 面板可调整大小、拖动、重排、折叠；布局状态可序列化。
- [ ] 预计单独开一个基础库 git 仓库；code-graph 只消费它，不把布局算法塞进
      graph-ui-svelte。
- [ ] 在基础库出现前，不为了未来布局改动当前数据契约或 GraphView API。

### M10. 多实例 code-graph 与工作台面板（准备）

目标：一个宿主页面/workbench 可以同时挂多个 code-graph 实例，并允许用
code-graph 审视 code-graph 自己。当前仍是单个 `codeGraph` + 单个 `GraphLoader`
+ 单个 `GraphView`，不要在第 0 个实例上继续叠隐式全局状态。

#### M10.1 数据结构

建议用**有序数组承载实例，Map 只做 id 查找**，而不是把裸 `Array<Map>` 当作
状态容器直接塞进 Svelte：

```ts
interface GraphInstanceRuntime {
  id: string;                    // stable; main 固定为 "main"
  label: string;
  state: GraphUiState;           // JSON-safe，单实例
  loader: GraphLoader;           // 每实例独立 request id / abort / repository cache
  persistenceKey: string;        // 每实例独立 UI storage key
  viewHandle?: GraphViewHandle;  // runtime only，不进 state/snapshot
}

interface GraphWorkspace {
  instances: GraphInstanceRuntime[]; // [0] 永远是 main
  activeId: string;
  byId: Map<string, GraphInstanceRuntime>; // 只做查找，不作为持久化形状
}
```

理由：

- 数组负责**顺序/main 不变量/布局槽位**，Map 负责**按 id 查找**；两者职责不同。
- `GraphUiState` 继续保持 JSON-safe；不能把 loader、DOM handle、camera、abort
  controller 放进实例 state。
- 每实例必须独立：path、selection、view controls、detail、loader cache、
  progress、persistence；共享的是只读 `ExtensionApi` 和静态配置读取。
- repository map / source 可以 workspace 级缓存，但投影、camera、selection、
  overlay 仍按实例隔离；先不要为了复用把 `GraphViewData` 变全局可变。

#### M10.2 代码结构

- [ ] 第一步不是改 UI，而是从 `App.svelte` 抽出
      `createGraphController(initial): GraphInstanceRuntime`：state、loader、
      actions、persistence、detail request 都归实例；`App` 只做组合和布局。
- [ ] 第二步引入 `GraphWorkspace`（ordered instances + active id），先让
      `App` 继续只挂一个 `main`，所有测试保持通过；确认没有行为变化再挂第二个。
- [ ] 第三步改持久化：`UI_STATE_VERSION` 升到 6，旧单实例快照迁移为
      `instances[0]`；storage key 可按实例分区，但第 0 个必须稳定为 main。
- [ ] URL 仍用单一 `?path=` 表示 main；多实例链接用可选 `instance=<id>`，
      不把 panel/camera 等高频状态塞进 URL。
- [ ] `window.codeGraph` 保留 main 兼容入口；新增
      `window.codeGraphWorkspace` 或只读 `instances` 调试入口。
- [ ] 每个实例的 `GraphLoader` 自己管理 abort/request id；不要共享一个
      `graphRequestId`，否则一个实例的加载会取消另一个。
- [ ] 多实例测试矩阵：两个实例不同 path/view/label filter，互相操作不串值；
      reload 后各自恢复；main 永远 index 0；删除实例不影响 main。

#### M10.3 niri 宽屏布局

- [ ] niri layout 落地后，优先做「左侧 full / 右侧 local」：
      full 实例保持 repository/overview，local 实例跟随选中节点或独立 path。
- [ ] 明确右栏 local 是“同一 graph 的第二个 view”还是“独立 GraphInstance”。
      当前倾向独立实例：camera、selection、overlay、history 都需要分开；
      repository/source 读取可共享缓存。
- [ ] full 面板在 locked 下激活节点仍保持 full；local 面板才进入局部图。
      这正是本次修复的行为，实例化后必须在两个面板分别成立。
- [ ] 布局槽位/尺寸/折叠状态归 niri-layout 的 LayoutDoc，不写进
      `GraphUiState`；实例只提供 `id` 和不透明 slot 绑定。

#### M10.4 niri 之后的三块面板

- [ ] **Search panel**：持久查询、结果列表、键盘上下选择、按实例限定 scope；
      不复用当前顶部临时 search bar 的“只高亮”语义作为完整面板。
- [ ] **History panel**：每实例的 navigation path、path commit、mode/lock 变更、
      overlay 切换；支持 back/forward 和“跳到某次选择”。
- [ ] **Guidance panel**：上下文引导/快捷键/当前选择能做什么；允许 dismiss 并
      记住，不阻塞画布；优先解释 full/local、lock/unlock、projection。
- [ ] 三块面板都应由 niri layout 管理（可拖、可折叠、可序列化），不要继续做成
      `App.svelte` 里的固定 overlay；入口和面板 id 稳定化后再接多实例。

## 3. 已确认决策

- 新 path 的 project 无效：保持 lock + 报错，不切模式。
- `lock -> unlock` 后改 layout/depth/filter：允许围绕当前 active node 主动重算。
- lock 下换选中节点不重算 region/layout；换 project/path 走 `full_or_focus`。
- snapshot diff 以 `GraphSnapshot` 为单元；worktree 只是 materializer。
- 控制流只标 `CALLS`；嵌套只高亮同级，不展开 flow stack。
- 视图只有 `unlock` / `lock`；默认 `lock`。unlock 跟随当前 node，无 active node 时
  显示项目根/全图；通过清空选择或 `project//` 回到根。`full` 不再是独立模式。
  lock target = 进入 lock 时的 active node；没有 active node 时就是当前已加载
  的整张图（包括 full repository / roots overview）。没有 pending 步骤；
  selection 变化不改变 target。改 depth/layout/labels/granularity/treeBy 会围绕
  target 重新计算；path commit 离开 lock。切到 lock 本身不重新加载/布局。
- depth 胶囊 sync 形态只有一个 both input + `🔗`；unsync 形态是 caller input +
  `{` + callee input；两种形态 capsule 总宽度固定。
- 交互语义（节点/边点击、reveal、help）必须跨 runtime 共用；camera 实现可不同。
- direction 用箭头/端点/线宽编码，颜色只辅助。
- edge ≤2000 走 SVG 批处理，>2000 走 Canvas2D；命中用图坐标 `nearestEdge()`。
- 导出必须走纯数据 `renderGraphLayoutSvg()`。
- 默认只导出 `renderNodeText`；`renderNodeHtml` opt-in。
- 二次分析是 review 候选，不是质量判决；本地确定性计算。
- MDjson 面板：`{MD}` 单一 copy 目标，跟随 raw/preview→Markdown、json→JSON。
- 空闲排行按 overlay 排序；page 默认 1，pageSize 默认 20，空 pageSize = ∞。
- Greenfield：`persisted.ts` 的 `UI_STATE_VERSION` 是唯一 schema，旧快照丢弃不迁移。
- CLI 的 digest/diff/export 不共享 `--format`；用独立命令表达输出类型。
- cbm 负责索引和原始图查询；code-graph 负责投影/rollup/metrics/digest/diff/UI。
- 不给 Agent 暴露通用 Cypher；提供 typed neighborhood/rank/diff 入口。

## 4. 待确认

- dock 上下顺序。
- Setup 关闭按钮方位。
- lock 是否持久化。
- VSCode native ELK 是否进入 VSIX（取决于全量布局性能）。
- `window.__codeGraphAgent` 是否只限 standalone/dev（当前倾向仅这些环境）。
