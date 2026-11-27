# 测试策略与验收记录

> 原则：先保证「不丢数据 / 计时正确 / 导入可预测」，再补 UI 细节。
> 最后更新：2026-11-27

## 1. 测试分层

| 层          | 工具                              | 覆盖对象                      | 现状                     |
| ----------- | --------------------------------- | ----------------------------- | ------------------------ |
| 纯函数单测  | Vitest                            | 计时推导、Markdown 解析、去重 | 已覆盖                   |
| 服务/数据层 | Vitest + fake-indexeddb           | 导入事务、备份校验与恢复      | 已覆盖基础               |
| 组件测试    | Testing Library                   | 表单校验、列表交互、空状态    | 已覆盖 TaskItem 基础交互 |
| 端到端      | Playwright（待引入）              | 完整验收日、离线、移动视口    | 用无头 Chrome 手工替代   |
| 真机        | Android Chrome / HarmonyOS 浏览器 | 触控、安装、锁屏计时          | Android Chrome 已通过；HarmonyOS 未单独验证 |

## 2. 运行方式

```bash
npm test                 # 单次
npm run test:watch       # 监听
npm run typecheck        # tsc -b
npm run lint             # oxlint
npm run build            # 类型 + 生产构建
```

当前基线（2026-11-27，阶段 4 后）：

```text
Test Files  21 passed (21)
Tests       157 passed (157)
typecheck   passed
lint        0 errors / 0 warnings
build       passed；入口 JS 278.82 kB (gzip 89.77 kB)；CSS 30.75 kB；precache 35
```

> Vitest 在本机默认并发下 jsdom worker 偶发启动超时；`vite.config.ts` 固定 `test.maxWorkers: 2`，代价是单次全量约 130s。

## 3. 已覆盖用例

### 3.1 `src/domain/timer.test.ts`（6）

- 运行中按 `now - lastResumedAt` 推导，不依赖 tick。
- 暂停时 `lastResumedAt=null`，时间冻结。
- 不足 1 秒向下取整，不产生累计漂移。
- 剩余时间为 0 时截断；进度封顶 1。
- 到点判定 `isTimerFinished`。
- 跨午夜（23:50 → 00:20）只靠时间戳仍正确。

### 3.2 `src/services/markdown-import.test.ts`（8）

- 解析日期标题、科目标题、复选框、管道参数（分钟/优先级/时间/知识点）。
- 无日期标题时默认今天并给 warning。
- 文件内重复任务跳过。
- 未知行 warning 不阻断；无任务时 error。
- resolve：按标题匹配知识点、对库内重复任务标记 duplicate。
- import：创建任务/缺失科目/Plan 原文，`[x]` 写为 done。
- 全部重复时拒绝导入，任务数不增加。

### 3.3 `src/services/studybox.test.ts`（6）

- 合法包恢复：写入科目、保留本机 `deviceId`。
- 缺表拒绝（防止整体替换时静默清空该表）。
- `recordCounts` 与数据长度不一致拒绝。
- 篡改字节/无法解析时拒绝，数据库保持为空。
- 种子数据导出→恢复：14 张表逐表计数/内容比对，恢复前多出的数据被替换。
- 没有 `crypto.subtle` 时，SHA-256 包仍用纯 JS 算法校验通过。

### 3.4 `src/db/repositories/sessions.test.ts`（5）

- 60s 运行 + 暂停 30s + 90s 运行 → 结束 `elapsedSeconds=150`，暂停不计时。
- 同一设备第二个 `startFocusSession` 被拒。
- 刷新后 `findActiveSession` 恢复运行中会话，进行中秒数实时可见。
- 23:50 开始、次日 00:20 结束 → 只归入结束日，前一天为 0。
- 活动中的跨午夜会话按 `segments` 切分：26 日 600s、27 日 1200s，暂停后不再增长。

### 3.5 `src/db/repositories/repositories.test.ts`（3）

- 软删科目：知识点级联软删，任务保留但 `subjectId` 置空、`knowledgeIds` 清空。
- 软删知识点：只影响子树，其他任务关联保持不变。
- 软删任务：从按日列表/待重新安排消失，恢复后回到列表。

### 3.6 `src/services/sync.test.ts`（8）

- 预览分类：新增、删除、冲突、追加、完全相同；源设备/导出时间/校验和透传。
- 应用合并：新增 + 采用对方 + 追加；再次导入无变化（幂等）。
- 冲突默认跳过：不覆盖本机。
- 对象键顺序不同不产生假冲突。
- 科目删除级联知识点子树，并清空任务引用。
- 空合并包：五类结果均为空，应用后不写任何数据。
- 全冲突：科目/知识点/任务各一条冲突，默认全部保留本机；逐项选「采用对方」后 3 条全部替换。
- 只删除父知识点：子节点被级联归档，任务 `knowledgeIds` 清空但保留科目关联。

### 3.7 `src/services/ai/provider.test.ts`（6）

- Mock 返回 `isMock=true` 且不联网；对计划/出题/归因返回可被 Zod 校验的 JSON。
- OpenAI 兼容配置缺 Base URL 时拒绝。
- 密钥只进 sessionStorage，可读取/清除。
- 401/403 → 中文「API Key 无效或没有权限」。
- 网络/CORS 失败 → 中文 CORS 提示；`AbortError` → 中文超时提示。

### 3.8 `src/features/planner/TaskItem.test.tsx`（3）

- 展示元数据、最多 2 个知识点、Markdown 来源 badge。
- 勾选/编辑/删除回调。
- 完成状态 `aria-checked` 与 `.done` 样式。

### 3.9 `src/services/install-prompt.test.ts`（1）

- 模拟 `beforeinstallprompt` 在设置页懒加载之前触发。
- 应用入口的全局监听仍能拿到事件，`canInstall` 变为 true。
- 调用 `promptInstall()` 返回 `accepted`，事件消费后状态复位。

### 3.10 `src/utils/sha256.test.ts`（5）

- 空串、短 ASCII、多块长文本、56 字节填充边界、UTF-8 中文。
- 结果与 Node `crypto.createHash('sha256')` 的已知向量一致。
- 供局域网 HTTP 环境在无 `crypto.subtle` 时校验 SHA-256 包。

### 3.11 `src/db/repositories/questions.test.ts`（5，T-06）

- 「一般」：2 → 4 → 8 → 16 → 32 → 60 → 60，`dueDate` 同步推进。
- 「容易」：4 → 12 → 36 → 60 → 60 → 60。
- 「困难」：无论之前间隔多大都回到 1 天。
- `listDueReviews` 排除软删（suspended）与未来到期项。
- `listDueReviewQueue` 每日最多 20 条，`total` 保留 21 条真实到期数。

### 3.12 `src/domain/stats.test.ts`（2）+ `src/db/repositories/stats.test.ts`（7，T-07）

- 完成率：无任务返回 `null`；取消任务不计入；done/total 分开返回。
- 专注时长只累加 completed 会话的 `elapsedSeconds`，running 不计。
- 正确率只由已判定 Attempt 计算；只有 `isCorrect=null` 时返回 `null`。
- 修改错题/作答不影响专注时长，反之亦然（互不推导）。
- 知识点证据：无关联题目或无已判定作答返回 `null`；6 次作答聚合成正确率、次数、关联错题、最近复习与最近 5 次。
- 统计区间：7 天与 30 天的任务完成率不同；完成率变化不影响专注时长/正确率。
- 测试正确率只统计区间内已判定作答，未判定与区间外不计。
- 跨午夜会话在 1 天/2 天窗口中分别切分为 10/20/30 分钟。

### 3.13 `src/services/backup-reminder.test.ts`（8，S1-02）

- 空数据不提醒；刚备份且新增少不提醒；从未备份但有数据提醒。
- >7 天、>30 条任务/错题分别触发；关闭后 3 天内 `dismissedRecently=true`，4 天后恢复。
- `markBackupExported` 记录当时计数；之后新增 1 条只影响 `tasksSince`，不误报。

### 3.14 `src/services/sync-v3.test.ts`（9，阶段 2B）

- 两台设备改不同实体：导出包为 `incremental`，只含变化记录；对方导入走增量并正确应用。
- 反向同步同样只传变化，验证按对端游标与 ackSeq 推进。
- 两边改同一实体：增量预览产生冲突，默认保留本机；显式选择「采用对方」后覆盖。
- 删除后另一台修改：tombstone 应用为软删除，不复活；同一包第二次导入 0 变更。
- seq 缺口：自动回退完整对比，`fallbackReason='gap'`，仍能应用新增。
- 同一增量包导入两次：第二次 `alreadyMerged` 且五类结果全 0。
- 1000 条变更：增量导出/应用不阻塞（`tasks` 批量指针 + fake-indexeddb）。
- 示例重置后 `sync.baselineDirty=true`，导出强制 `snapshot`。
- v3 包篡改 data.json：checksum 校验失败，整包拒绝；v2 包头仍按完整对比读取。

### 3.15 `src/services/knowledge-sync.test.ts`（3，真机问题回归）

- 删除父节点子树后，导入对端在旧父节点下新建的子节点：新子节点被清理为归档，知识页无活孤儿。
- 对端仍持有旧父节点（改名）时，本机 tombstone 不复活，活节点数为 0。
- v1 坏备份含「父级已归档、子节点仍活」：恢复后自动清理孤儿并保留归档状态。

### 3.16 `src/features/knowledge/tree.test.ts`（2）

- 正常父子关系只从根节点开始。
- 父级已删除的活节点被提升为顶层并进入 `orphanIds`，不再静默消失。

### 3.17 `src/services/ai/plan-suggest.test.ts`（6，阶段 3.1）

- Zod 接受 `{tasks:[]}` 与裸数组；拒绝非 JSON、>30 条、空标题与不存在日期。
- 草稿转换为 `ParsedTask` 对齐结构（tempId/date/subject/priority/knowledgeTitles）。
- Mock 全流程返回可预览草稿，计划页数据不变（不写库）。
- 超 8000 字、401、非法 JSON、非法形状均回退，tasks/subjects/plans 计数为 0。

### 3.18 `src/services/ai/question-suggest.test.ts`（5，阶段 3.2）

- Zod 拒绝 >3 题、空答案与非法错误类型；接受 `{questions:[]}` 与裸数组。
- Mock 返回 1–3 题；只发送当前知识点，笔记按 1500 字截断；不写库。
- 逐题接受后才 `createQuestion(source=ai)`，知识点 `status` 保持 `not_started`。
- provider 失败时不写 questions/reviewItems。

### 3.19 `src/services/ai/error-attribution.test.ts`（6，阶段 3.3）

- Zod 拒绝非 JSON、非法错误类型与空原因。
- Mock 建议阶段只读取，题目 `errorType` 不变。
- 只发送本题四个文本字段，超长按 1500 字截断。
- 确认后只改 `errorType`，题干/我的答案/正确答案/解析不变，attempts/reviewItems 计数不变。
- provider 超时/失败时不写库。

### 3.20 阶段 6「一天一条线」新增/扩展（共 +42，2026-11-27）

- `src/domain/focus.test.ts`（4）：跨午夜按自然日切分、空区间、按科目/条目聚合（含 `subjectId=null` 归「未分类」）。
- `src/domain/knowledge.test.ts`（3）：v3 深层节点回填 chapter/section/legacy、保留已提升节点、父级缺失不死循环。
- `src/domain/outline.test.ts`（5）：Markdown 两层、深层折叠提示、纯文本缩进、同父级去重、注释/围栏忽略。
- `src/services/ai/outline-locate.test.ts`（3）：Mock 只返回给定标题/章节、编造项被白名单丢弃、空标题拒绝。
- `src/services/ai/memory.test.ts`（5）：结构化 Markdown 往返、未知行保留、4000 字上限、空记忆不注入、注入截断。
- `src/services/ai/mastery-assess.test.ts`（3）：证据全 0 拒绝、Mock 建议符合 schema、提示词含真实证据且禁止编造。
- `src/features/today/TaskFocusActions.test.tsx`（5）：今日分钟/档位回显、并发会话阻断、暂停/继续/结束、知识/错题入口。
- 扩展：`repositories.test.ts`（13）覆盖三层新建拒绝、legacy 只读与提升、大纲导入同名复用、评估只追加与同事务写指针；`change-log.test.ts` 增加 v3→v4 迁移回填与不清库；`sessions.test.ts` 增加显式科目与任务科目继承；`studybox.test.ts` 增加旧包缺新表按空表处理。

## 4. 测试补齐清单（按优先级）

| ID   | 用例                                               | 价值                             |
| ---- | -------------------------------------------------- | -------------------------------- |
| T-01 | 暂停 → 刷新 → 恢复 → 结束，`elapsedSeconds` 正确   | ✅ sessions.test                 |
| T-02 | 第二个 `startFocusSession` 被拒绝                  | ✅ sessions.test                 |
| T-03 | 导出 → 恢复 → 逐表 deep equal（含"恢复替换"）      | ✅ studybox.test                 |
| T-04 | 软删除科目级联知识点并解除任务关联                 | ✅ repositories.test             |
| T-05 | 软删除父知识点递归处理子树、合并后清理悬空引用     | ✅ repositories.test / sync.test |
| T-06 | 复习间隔 2/3 倍与 60 天统一上限；每日队列 20 条；`listDueReviews` 过滤 suspended/未来 | ✅ questions.test |
| T-07 | 统计口径：完成率、专注时长、正确率互不推导；只算 completed | ✅ domain/stats.test + stats.test |
| T-08 | 合并边界：空包、全冲突、父节点删除后的引用清理 | ✅ sync.test |
| T-09 | Markdown 同名多义知识点不误连                      | 导入正确性                       |
| T-10 | 移动端任务完成/删除/撤销组件行为                   | ✅ TaskItem.test                 |
| T-11 | `beforeinstallprompt` 在设置页懒加载前触发仍被捕获 | ✅ install-prompt.test           |
| T-12 | 无 `crypto.subtle` 时 SHA-256 包仍能校验           | ✅ sha256.test / studybox.test   |
| T-13 | v3 增量：双设备、冲突、tombstone、缺口、幂等、1000 条 | ✅ sync-v3.test（9 例）       |
| T-14 | 知识树删除/孤儿/恢复清理；390px 弹窗与归档入口        | ✅ knowledge-sync.test / tree.test；浏览器实测 |

## 5. 手工验收清单

### 5.1 桌面（>=1200px）

- [ ] 侧栏五项可切换；当前项高亮；键盘 Tab 可达。
- [ ] 今日三张统计卡数字与数据一致；完成率不把取消任务算入。
- [ ] 新建任务表单：空标题/超长/非法时间有错误提示；保存后列表即时刷新。
- [ ] 专注：开始 → 暂停 → 刷新 → 继续 → 结束；今日统计增加真实分钟。
- [ ] Markdown 导入：粘贴示例 → 预览 → 取消勾选 → 确认；重复导入被拒。
- [ ] 知识：新建科目/知识点、移动父节点、删除父节点；任务关联多个知识点。
- [ ] 复习：记录错题 → 出现在待复习/错题本 → 困难/一般/容易推进日期；超过 20 条时出现「明天继续」。
- [ ] 知识 → 选中知识点：证据面板显示正确率/次数/关联错题/最近复习/最近 5 次；新知识点显示「暂无足够数据」。
- [ ] 今日 → 统计：切换 7/30 天，四块数字变化；逐个点开能看到任务/会话/作答/知识点来源；科目时间与会话明细一致。
- [ ] 我的：导出 `.studybox` → 清空 → 导入 → 数据恢复；损坏包被拒且原数据不变。
- [ ] 我的：导出合并包 → 修改本机一条 → 导入合并 → 冲突项保留本机/采用对方各试一次；再次导入无重复追加。
- [ ] v3 增量：完成一次快照往返后，手机改一条 → 电脑导入时控制台出现「增量应用 1 条变更」；两设备改不同实体只传变化。
- [ ] v3 回退：清空或恢复后导出包，电脑导入时控制台/预览显示「基线不一致，已切换完整对比」；删除记录后另一台修改不会复活。
- [ ] 知识页：树行能直接看到「归档」；桌面与 390px 下编辑弹窗的「保存」始终可见，长表单只滚 body。
- [ ] 孤儿修复：导入一份父级已归档的旧数据后，知识页把不可达节点显示为顶层并提示；重新指定上级或归档后提示消失。
- [ ] 我的：AI 选 Mock → 测试连接返回 Mock 文本；保存配置后刷新页面，Key 为空（sessionStorage 随标签页）。
- [ ] 计划 → Markdown 导入 → AI 解析：Mock 生成建议并与确定性解析并排显示；取消/返回修改后任务数为 0；改 Key 或断网后重试会回退确定性解析。
- [ ] 知识 → 选中知识点 → 生成练习题：Mock 返回 1–2 题；编辑/删除后逐题接受；错题本出现新题且来源为 AI；知识点状态不变。
- [ ] 复习 → 错题本 → AI 归因：采用建议后错误类型变化，我的答案与解析不变；点「不采用」不修改任何字段。
- [ ] 我的 → 安装到设备：Chrome 菜单能安装（或显示正确指引）；安装后独立窗口打开。
- [ ] 快速连点侧栏五项 10 次，最终页面与高亮一致，不出现“卡住不动”。

### 5.2 手机（320/360/390/430，触控）

- [ ] 底部导航不遮挡内容；safe-area 生效。
- [ ] 无横向滚动；长标题换行；按钮/勾选框/图标按钮命中区 >=44px。
- [ ] 任务勾选、删除、撤销可单手完成。
- [ ] 快速连点底栏五项 10 次，最终页面与高亮一致；不触发双击缩放。
- [ ] Chrome 菜单可安装；夸克只作快捷方式时，应用内说明能解释差异。
- [ ] 计时开始后锁屏 1 分钟，回来时间仍前进；锁屏超过目标时长后回到页面会自动结算一次。
- [ ] 导入文件选择器可用；预览列表可滚动。
- [ ] toast 不遮挡主要操作（当前可能遮挡最后一行，见 pitfalls F-02）。

> 无头审计（2026-11-26）：320/360/390/430/768/1024/1440 七档 `scrollWidth == clientWidth`；390px 触控仿真下 `.task-actions` 可见；主要按钮/勾选框/图标按钮命中区已补到 44px。该结果不能替代真机。

### 5.2.1 真机执行步骤（Android 已执行）

1. 推荐 USB + ADB：`adb reverse tcp:4173 tcp:4173`，手机 Chrome 打开 `http://localhost:4173`，确认可安装/添加到主屏幕。只能用局域网 HTTP 时，跳过安装/离线，只测 UI、计时、导入导出。
2. 安装后从桌面图标启动，确认独立窗口、状态栏颜色、图标不糊。
3. 手机与 PC 各导入同一份 Markdown，确认重复检测按设备独立生效。
4. 手机开始 25 分钟专注 → 锁屏 2 分钟 → 解锁，确认剩余时间正确；再锁屏至超过目标，回页面确认只结算一次。
5. 断网刷新，确认应用壳打开、可新增任务、离线横幅出现；恢复网络后数据仍在。
6. HarmonyOS 7 平板用系统浏览器重复 1、4、5，记录内核/版本与差异。
7. 结果写回本节并更新第 7 节声明；发现问题进 `docs/pitfalls.md`。

> **执行结果（2026-11-27，用户真机）**：Android Chrome 安装、离线、锁屏计时、快速连点底栏、手机导出合并包 → PC 导入合并均通过。手机在安全上下文导出的包为 SHA-256；PC 若用局域网 HTTP 打开，应用会用纯 JS SHA-256 校验，不再要求 localhost。PWA 安装与 Service Worker 仍只在 HTTPS/localhost 生效。
> **线上复验（2026-11-27，Android Chrome + `https://yaosilent.github.io/Personal-Work-Station/`）**：安装、离线打开、更新提示与刷新后数据不丢均通过；v3 增量往返（预览 N 条变更、删除不复活、冲突默认保留本机、同包二次导入 0 变更）通过。详见 5.6。

### 5.3 离线/PWA

- [x] `npm run build && npm run preview` 后首次在线加载，再断网刷新，应用壳可打开（无头 Chrome 已验证）。
- [x] 离线时显示离线横幅；核心页面可读，写入本地成功（无头 Chrome 已验证）。
- [x] 线上离线（2026-11-27，Android Chrome + HTTPS 域名）：联网打开一次后断网，从桌面图标重开，应用壳与今日页正常。
- [x] 安装到桌面后独立窗口打开，主题色/图标正确（Android Chrome 真机已验证；含 2026-11-27 HTTPS 线上域名）。
- [ ] 清空缓存/注销 SW 后能恢复正常加载。
- [x] 更新提示（2026-11-27，无头 Chrome）：先 build `0.1.0` 并 preview，旧页注册 SW；替换为 `0.2.0` 构建后重载，旧 SW 继续服务旧 chunk（`index-b1jH1tAD.js`）并出现「有新版本可用」；点击「立即刷新」后 chunk 切到新构建。未刷新时不会混用新旧 chunk。
- [x] 线上更新（2026-11-27，Android Chrome + HTTPS 域名）：出现更新提示 → 点击刷新 → 新版本生效，刷新后数据不丢。

### 5.4 边界

- [x] 跨午夜计时（改系统时间或 mock）：活动/已结束会话都按自然日区间切分（sessions.test + 统计逻辑）。
- [x] 合并包冲突：默认跳过不覆盖；选择采用对方后本机更新；重复导入幂等（sync.test）。
- [x] 合并后悬空引用：删除科目/父知识点会软删子树，并清空任务/错题引用（sync.test）。
- [ ] 导入 100 MB 以上文件被拒；空文件被拒。
- [ ] 导入旧 schema 包（schemaVersion < 当前）可恢复；更高版本被拒。
- [x] 删除知识点后，任务的 `knowledgeIds` 不出现悬空展示（含只删父节点：子节点归档、任务引用清空）。
- [ ] 刷新时正在运行的会话恢复为运行中，不重复计时。

### 5.5 阶段 1 补充验证（2026-11-27，无头 Chrome + CDP）

- [x] 390/1440 两档逐页（今日/计划/知识/复习/设置）`scrollWidth == clientWidth`，无横向溢出。
- [x] 弹窗键盘：打开聚焦标题输入；Tab 8 次不逃逸；Esc 关闭且焦点回「新建任务」；危险确认默认聚焦「取消」；纯键盘完成新建→保存。
- [x] 大列表：1000 条任务首屏渲染 100 条，「加载更多」后 200 条；500 知识点默认只渲染 11 个根节点，展开一个根后 60 行；搜索「压测子节点」命中被截断为 100 条并提示。
- [x] axe color-contrast：设置页/复习页在 light/dark 下均 0 violation（各 1 条 incomplete，属无法自动判定的背景）。
- [x] 自定义对比度计算：light/dark 的 muted、amber、green、red、blue 文本组合 4.80–6.62，均 ≥ 4.5。

### 5.6 阶段 5 线上真机验收（2026-11-27）

- **环境**：Android Chrome，直接访问 `https://yaosilent.github.io/Personal-Work-Station/`（GitHub Pages，HTTPS，子路径部署；不连接电脑）。
- **仓库侧前置**：Pages Source 已设为 GitHub Actions；工作流 [pages.yml](../.github/workflows/pages.yml) 的 build（四项校验 + 带 base 构建）与 deploy 均成功；站点根路径与全部引用资源返回 200，引用前缀为 `/Personal-Work-Station/`，SW 注册 URL 与 scope 同前缀。

| 验收项           | 结果 | 说明                                                         |
| ---------------- | ---- | ------------------------------------------------------------ |
| 安装             | [x]  | Chrome 菜单安装到桌面，独立窗口打开                          |
| 离线打开         | [x]  | 联网加载一次后断网，从图标重开，应用壳与页面正常              |
| 更新提示与刷新   | [x]  | 出现「有新版本」提示，点击刷新后加载新版本                    |
| 刷新后数据不丢   | [x]  | 业务数据仍在 IndexedDB，未被 SW 更新影响                      |
| v3 增量往返      | [x]  | 预览显示 N 条变更；删除不复活；冲突默认保留本机；同包二次导入 0 变更 |

- **未覆盖**：HarmonyOS 平板、iOS Safari、真实 AI provider（仅 Mock 与失败回退路径）。真机结果来自用户反馈，未保留设备型号与系统版本。

## 6. fake-indexeddb 注意事项

- 每个测试文件独立进程/环境；`beforeEach` 调 `clearAllTables()`，不要依赖文件间顺序。
- Dexie 单例在同一测试文件内复用；不要 `db.delete()` 后继续用旧实例。
- 事务在 fake-indexeddb 中仍是异步的，断言前必须 `await`。
- `crypto.subtle` 在 Node 24 可用；无 subtle 的 SHA-256 回退由 `sha256.test.ts` 与 studybox 用例覆盖。
- `File`/`Blob` 由 jsdom 提供；`file.arrayBuffer()` 正常。

## 7. 无真机声明模板

> 本次验证环境：Windows 11 + Chrome Headless（1440×1000、390×844 DPR2）+ Vitest/fake-indexeddb + Android Chrome 真机 + GitHub Pages HTTPS 线上站点。
> **已执行** Android Chrome 真机：安装、离线、锁屏计时、双设备合并包往返（含 v3 增量）、快速切页；2026-11-27 在 `https://yaosilent.github.io/Personal-Work-Station/` 复验安装、离线打开、更新提示与刷新后数据不丢。
> **未单独验证** HarmonyOS 平板、iOS Safari、真实 AI provider（仅 Mock 与失败回退路径）。
> 真机结果来自用户反馈，未保留设备型号与系统版本；不能替 HarmonyOS/iOS 背书。
