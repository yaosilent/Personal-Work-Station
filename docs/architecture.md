# 架构说明与关键决策

> 目标：让下一位协作者在不读完全部代码的情况下，知道「东西放在哪、为什么这样分层、哪些地方不能碰」。
> 最后更新：2026-11-27

## 1. 总体形态

纯前端 SPA + PWA，无后端、无账号、无云数据库。所有业务数据在浏览器 IndexedDB；跨设备迁移靠手动 `.studybox` 文件。

```text
React 页面 / 组件
      │  useLiveQuery / 事件
      ▼
features/* ──调用──► services/*（跨仓储流程）
      │                 │
      │                 ▼
      └──────────► db/repositories/*（唯一数据访问层）
                        │
                        ▼
                  Dexie / IndexedDB
```

单向依赖：`features → services/repositories → db`。反向依赖（db 引 UI、repository 引 React）禁止。

## 2. 运行时组成

| 层         | 位置                                        | 职责                                                                       |
| ---------- | ------------------------------------------- | -------------------------------------------------------------------------- |
| 应用壳     | `src/app/App.tsx`、`src/components/layout/` | HashRouter、主导航（今日/计划/我的）、错误边界、离线横幅                    |
| 页面       | `src/features/*/`                           | 组合查询、交互、局部状态；不写 Dexie 查询细节                              |
| 通用 UI    | `src/components/ui/`                        | Toast、Modal、ConfirmDialog、状态徽章、空状态                              |
| Hooks      | `src/hooks/`                                | 计时状态（含 `now` 实时戳）、当前时间、异步动作、在线状态                  |
| 服务       | `src/services/`                             | Markdown/大纲解析、`.studybox`、合并、AI 建议（计划/出题/归因/大纲定位/掌握度）、AI 记忆 |
| 领域纯函数 | `src/domain/`                               | 计时推导、专注聚合、三层知识、大纲解析；不依赖 React/DOM                   |
| 仓储       | `src/db/repositories/`                      | CRUD、事务、软删除、统计查询                                               |
| Schema     | `src/db/db.ts`                              | 表、索引、版本与迁移                                                       |
| 校验       | `src/db/validation.ts`                      | Zod 表单/导入 schema                                                       |

## 3. 关键数据流

### 3.1 读

```text
组件 useLiveQuery(() => repo.listX(dep), [dep])
  → Dexie 查询
  → 返回新数组/对象
  → React 重渲染
```

`useLiveQuery` 的查询函数必须是纯读取；不要在里面对 db 写入，否则会自触发循环。

### 3.2 写

```text
用户操作 → feature handler
  → repository/service（Zod 校验 + 事务）
  → Dexie 写入 + appendChange(tx, entity, entityId, op) 追加变更指针
  → useLiveQuery 自动刷新
  → toast / 关闭弹窗
```

多表写入示例：删除科目 → 软删科目 + 级联软删知识点 + 解除任务关联，必须在同一事务。

### 3.3 计时

```text
startFocusSession: 写 StudySession(status=running, startedAt, lastResumedAt, accumulated=0)
useFocusTimer: 每 500ms 触发渲染，但秒数 = getElapsedSeconds(session, now)
pause: accumulated += now-lastResumedAt; lastResumedAt=null
resume: lastResumedAt=now
finish: elapsedSeconds = getElapsedSeconds(...); status=completed; endedAt=now
```

`setInterval` 只负责让界面重绘，不负责累加事实。刷新后从 IndexedDB 恢复会话并按当前时间重算。

### 3.4 AI 建议

```text
用户触发（导入弹窗 / 知识点详情 / 错题详情）
  → services/ai/{plan-suggest|question-suggest|error-attribution}
  → provider.complete（Mock 或 BYOK）
  → structured.requestStructured：提取 JSON + Zod 校验
  → 返回草稿/建议，仅展示
  → 用户逐条确认
  → 复用现有写路径：importParsedPlan / createQuestion / updateQuestionErrorType
```

任何 AI 失败都在展示层结束：计划解析回退确定性解析；出题/归因显示错误并保留原数据。建议函数本身不访问数据库写接口。

### 3.5 阶段 6：一天一条线

```text
今日页条目
  ├─ 开始/暂停/结束 ──▶ sessions repo（时间戳 + segments）──▶ 今日总时长/各科目时长
  ├─ 更新知识 ────────▶ setKnowledgeStatus（manual 评估同事务）
  ├─ 录错题 ──────────▶ QuestionDialog（预填科目/知识点/来源）
  └─ 知识点标签 ──────▶ /knowledge?node=…（返回今日）

知识页
  ├─ 新建/编辑 ───────▶ 三层校验（chapter/section，拒绝第四层）
  ├─ 旧节点提升 ──────▶ promoteKnowledgeToSection（挂最近 chapter，不迁移子孙）
  ├─ 导入大纲 ────────▶ parseOutline（纯函数）→ 预览/改层级/AI 定位草稿 → 人工确认 → importOutline（单事务、同名复用）
  └─ AI 评估 ────────▶ getMasteryEvidence（真实作答）→ 证据门槛 → AI 建议 → 用户确认 →
                        setKnowledgeStatusWithAssessment（档位 + 只追加评估，同事务）
```

AI 记忆（`ai.memory`）只读拼接到上述所有 AI 请求；AI 从不写回该设置或档位。

## 4. 关键决策（ADR）

### ADR-001：HashRouter 而非 BrowserRouter

- 背景：应用可能部署在 GitHub Pages、对象存储、任意静态目录，无法保证服务器把所有路径重写到 `index.html`。
- 决策：使用 `HashRouter`，URL 形如 `/#/plan`；PWA `start_url`/`scope` 用相对路径。
- 代价：URL 不如 History 模式干净；分享链接带 `#`。
- 结论：静态托管零配置优先，保留。

### ADR-002：原生 CSS 设计系统，不引 UI 框架

- 背景：移动端要求包体小、样式可控；页面数量有限。
- 决策：`tokens.css` 定义颜色/间距/圆角/阴影，`components.css`/`pages.css` 用语义类名；不引 Tailwind、CSS-in-JS、组件库。
- 代价：需要自己维护样式一致性；复杂组件要手写。
- 约束：新增颜色必须进 token；响应式断点统一在 `layout.css`。

### ADR-003：Repository 层隔离 Dexie

- 背景：UI 直接操作 IndexedDB 会导致事务散落、难以测试、迁移困难。
- 决策：所有表访问集中在 `src/db/repositories/`；跨表流程放 `services/`；组件只调函数。
- 收益：schema 变更影响面小；数据层可用 fake-indexeddb 单测。

### ADR-004：计时以时间戳为唯一事实

- 背景：移动端锁屏/切后台会暂停 `setInterval`，靠 tick 累加会少算。
- 决策：持久化 `startedAt/lastResumedAt/accumulatedSeconds`，显示时按 `now` 推导；tick 仅触发重绘。
- 代价：需要处理时钟回拨、暂停、跨午夜；已封装在 `domain/timer.ts` 并测试。

### ADR-005：备份恢复与合并是两条路径

- 背景：完整恢复必须整体替换，双设备合并需要冲突处理；二者混在一起最容易静默覆盖。
- 决策：`.studybox` v1 恢复先校验，再单事务清空全部表并写入，保留本机 `deviceId`；`.studybox` v2 是独立「合并包」，只走 `buildMergePreview → applyMerge`，不调用 `restoreStudyBox`。
- 代价：用户需要理解「恢复/合并」两个入口；合并包当前仍是整包快照。
- 后续：按 `docs/sync-design.md` 做 changeLog 增量，保留整包路径作为降级。

### ADR-006：Markdown 解析确定性，不依赖 AI

- 背景：导入是数据入口，必须可预测、可测试、离线可用。
- 决策：固定语法 + `parseMarkdownPlan` 纯函数 + `resolveParsedTasks` 纯函数 + 事务导入；确定性解析是离线基线，AI 解析仅作可选增强，失败/超时/非法输出一律回退确定性解析，结果必须人工确认。
- 代价：语法表达力有限；复杂计划可借助 AI，但需要用户逐条校对。

### ADR-007：Zod 作为边界校验

- 背景：表单、导入、备份都可能传入脏数据。
- 决策：表单草稿、Markdown 解析结果、备份 manifest 在进入数据层前校验；错误转中文首条消息。
- 注意：Zod 校验的是「形状/范围」，业务不变量（如父节点不能是自身）仍在仓储里判断。

### ADR-008：PWA 只在生产构建启用

- 背景：开发时 SW 缓存会让改动不生效，难以调试。
- 决策：`devOptions.enabled=false`；`npm run build && npm run preview` 验证离线/安装。
- 注意：`vite preview` 是 localhost，属于安全上下文，可用原生 `crypto.subtle` 与持久化存储 API；非安全上下文下 SHA-256 由 `utils/sha256.ts` 纯 JS 兜底。

### ADR-011：新版本由用户确认后再刷新

- **背景**：`autoUpdate` 会在新 SW 就绪时自动接管并刷新，可能打断计时，也让旧页面有混用新旧 chunk 的风险。
- **决策**：`registerType: 'prompt'` + `workbox.skipWaiting=false` + `clientsClaim=true`。`services/pwa-update.ts` 用 `registerSW` 的 `onNeedRefresh/onOfflineReady` 维护一份可订阅状态；`PwaUpdatePrompt` 弹全局 Toast，设置页显示同一状态；用户点击后调用 `updateSW(true)` 发送 skipWaiting，SW 接管后刷新。
- **代价**：必须由用户点一次；状态是进程内单例，页面刷新后重新从 SW 获取。
- **验证**：两次 build + preview；旧页在未刷新时继续使用旧 chunk，刷新后切换。

### ADR-009：AI 只做可拒绝的建议层

- **背景**：AI 会引入密钥、CORS、数据外发、结果可靠性问题，不能阻塞核心闭环。
- **决策**：`services/ai/provider.ts` 定义 provider 接口；默认 Mock 不联网；OpenAI 兼容 BYOK 只存 sessionStorage。AI 输出只作为建议展示，不自动写任务/复习/掌握度，必须人工确认。
- **实现（阶段 3）**：
  - `services/ai/structured.ts` 统一从模型文本中提取 JSON 并用 Zod 校验；非法 JSON/形状直接报错，不把半成品交给 UI。
  - `plan-suggest.ts`：AI 解析计划 → 与确定性解析并排预览 → 用户逐条勾选/改标题/改日期 → 确认后仍调用 `importParsedPlan`；超 8000 字、超时、401/403、CORS、非法输出自动回退确定性解析。
  - `question-suggest.ts`：只发送当前知识点的标题/简介/目标/笔记摘要，返回 1–3 题；接受后由用户确认调用 `createQuestion({source:'ai'})`，不改知识点状态。
  - `error-attribution.ts`：发送题干/我的答案/正确答案/已有解析，返回建议错误类型与一句话原因；确认后调用 `updateQuestionErrorType`，只改错误类型、不覆盖用户答案。
  - `config.ts` 从 settings + sessionStorage 组装配置；Key 不进 IndexedDB、`.studybox` 与日志。
- **代价**：真实 provider 依赖对方 CORS；不同模型输出需 Zod 校验；Mock 结果必须在 UI 标注 `Mock AI`。

### ADR-010：合并包按实体对比，不按时间戳猜

- **决策**：本地与远端快照逐实体比较；一方 tombstone 则删除优先；两边都活但内容不同 -> 冲突，默认跳过并由用户选择；追加型实体按 ID 去重；单事务写入，失败回滚。
- **收益**：不会静默最后写入覆盖；重复导入幂等；可直接解释每个变更。
- **代价**：整包快照比较，数据量大时开销高；尚未使用 changeLog 增量。

### ADR-012：changeLog 是写入契约，不是业务数据副本

- **背景**：增量同步需要知道「自上次导出后哪些实体变过」，但把整条 payload 写进 changeLog 会造成数据翻倍与隐私扩散。
- **决策**：`src/db/change-log.ts` 提供 `appendChange(tx, entity, entityId, op)`，只存指针（deviceId + seq + entity + entityId + op）。所有业务写入必须与指针在**同一事务**内提交；`seq` 由 `syncMeta.deviceSeq` 事务内自增。
- **约束**：调用方必须把 `db.changeLog`、`db.syncMeta` 加入事务作用域（可展开 `CHANGE_LOG_TABLES`）；软删除同样记 `delete`；v3 之前的既有数据不补历史，首次导出仍为完整快照。
- **边界**：本阶段不改变 `services/sync.ts` 的整包合并逻辑，合并写入也不补指针（changeLog 增量留到下一阶段）。
- **收益**：指针体积小、事务内一致；回滚不会留下孤儿记录；后续按 `[deviceId+seq]` 直接导出增量。
- **代价**：多表流程需要逐实体记录；合并/演示数据等批量路径暂不写指针，需在增量同步阶段补齐或继续走整包快照。

### ADR-013：AI 建议与业务写入分离

- **背景**：把「生成」和「落库」写在同一个服务里，最容易在超时重试或用户取消时悄悄写数据。
- **决策**：`services/ai/*` 只做请求、Zod 校验与草稿转换，不导入任何写仓储；所有落库仍由 feature 在用户点击「确认/接受/采用」后调用已有仓储（且事务 + changeLog 不变）。
- **收益**：取消、超时、401/403/CORS、Zod 失败都天然不写库；测试可直接断言数据库计数不变。
- **代价**：UI 需要维护草稿状态（勾选、标题/日期编辑、逐题接受），代码量增加。

### ADR-014：掌握度只由证据与人工确认驱动

- **背景**：掌握度最容易变成「看起来很科学」的假分数。
- **决策**：`getMasteryEvidence` 只读真实作答/错题；证据全 0 时拒绝 AI 评估并显示「暂无足够数据」。AI 输出 `judgement/rationale/suggestedStatus/confidence`，用户可改档位与依据；确认后 `setKnowledgeStatusWithAssessment` 在同一事务里更新节点并追加 `masteryAssessments`（含来源与证据快照）。手动改档同样留 manual 记录。
- **代价**：评估历史会累积；因此只追加、不更新，历史量随用户操作增长（当前无裁剪策略）。

### ADR-015：AI 记忆是用户资产，AI 只读

- **背景**：长期偏好（可用时长、休息日、考试）能显著改善建议质量，但也可能变成模型偷偷改写的状态。
- **决策**：`ai.memory` 存结构化 Markdown（≤4000 字），设置页编辑/导出 `memory.md`；随同步迁移。每次 AI 请求只拼截断后的只读片段（≤1200 字），没有任何 AI→记忆的写路径。
- **代价**：记忆靠人工维护；内容过长时只注入前段，需要用户自己取舍。

### ADR-016：大纲导入先草稿、再确认，绝不静默建

- **背景**：用户会粘贴整本书目录，直接建树容易产生大量重复与错误层级。
- **决策**：`parseOutline` 纯函数把 Markdown/纯文本折叠成两层草稿；用户在预览里改标题/层级、勾选条目；AI 定位只提供建议且被白名单过滤；确认后 `importOutline` 单事务写入，同名（同父级）自动复用并报告数量。
- **代价**：第四层及更深会被折叠为小章节并提示；纯文本缩进不规范时可能降级为大章节。

## 5. 路由

| 路径         | 页面          | 说明                                      |
| ------------ | ------------- | ----------------------------------------- |
| `/`          | TodayPage     | 今日工作台（含条目操作台、科目时长）      |
| `/plan`      | PlannerPage   | 日视图、任务、Markdown 导入、待重新安排   |
| `/knowledge` | KnowledgePage | 下一层：科目/三层大纲、详情、导入、掌握度 |
| `/review`    | ReviewPage    | 下一层：待复习、错题本、记录错题          |
| `/settings`  | SettingsPage  | 我的：偏好、AI 与 AI 记忆、备份/恢复、合并 |
| `*`          | NotFoundPage  | 404 回首页                                |

主导航只有 `/`、`/plan`、`/settings`；`/knowledge`、`/review` 保留深链，
从今日条目（知识点标签/更新知识/录错题）进入，页头提供「返回今日」，支持 `?node=`、`?knowledgeId=`、`?subjectId=` 定位。

## 6. 状态管理

- 服务端状态（实际是 IndexedDB）：`useLiveQuery`，无额外缓存层。
- 页面局部状态：`useState`；跨组件少量用 props。
- 全局只读上下文：`ToastProvider`（`useToast` 在 `hooks/useToast.ts`）。
- 跨页运行时状态：PWA 更新事件用 `services/pwa-update.ts` 的订阅通道（`useSyncExternalStore`），不放进 IndexedDB。
- 不引入 Redux/Zustand；如果未来需要跨页临时状态，优先放 URL 或 IndexedDB。

## 7. 错误处理

- 数据层抛 `AppError`（中文、可展示）；未知错误统一转「操作失败，请重试」。
- 全局渲染错误由 `AppErrorBoundary` 兜底，提供「重试 / 回到今日」；路由级另有 `PageErrorBoundary`，捕获 `useLiveQuery` 在渲染期抛出的查询错误，重试即重新挂载并重新查询。
- 异步动作：`useAsyncAction` 管 busy；按钮禁用防重复提交。
- 导入/恢复：先校验后写入；失败不改变现有数据。

## 8. 构建与部署

```bash
npm run build     # tsc -b && vite build → dist/
npm run preview   # 本地预览生产包
```

部署：把 `dist/` 放到任意静态站点根目录；必须 HTTPS（localhost 例外）才能启用 SW、安装与持久化存储。`.studybox` 校验不依赖安全上下文：原生 `crypto.subtle` 不可用时用纯 JS SHA-256，算法不降级。若部署在子路径，保持 `base` 默认相对路径并确认 `start_url: './'`。

## 9. 已知架构债

- 入口已路由级 lazy（278.67 kB / gzip 89.68 kB）；设置页 chunk 仍较大，可按「备份/合并/AI」继续拆。
- `TodayPage` 同时承担较多查询与展示逻辑，后续可拆 `useTodayData`。
- `demo.ts` 的种子数据是手写映射，新增字段时容易漏；后续可改为 fixtures JSON。
- 合并包是整包快照对比，不是 changeLog 增量；数据量大时需按 `docs/sync-design.md` 演进。
- 备份恢复仍是字段级 shallow 校验；脏字段可能到写入阶段才失败（有事务回滚，但提示不够精确）。
- 统计仅近 7 天与全量知识点计数，未做时间序列/缓存。
- 备份恢复未做「表内记录 schema 级」校验，仅校验顶层形状与 checksum；恶意但 checksum 正确的包仍可能写入异常字段（Dexie 会按索引写入）。
