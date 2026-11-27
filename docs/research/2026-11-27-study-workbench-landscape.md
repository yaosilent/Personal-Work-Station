# 同类开源项目调研：三层知识树、每日闭环、本地优先与 AI 边界

> 日期：2026-11-27
> 范围：GitHub 公开仓库、官方文档、公开技术文章；star / pushed_at 为 2026-11-27 通过 GitHub API 查询所得。
> 性质：**只读调研**。未改代码、未改 schema、未改现有文档；本文件是本次唯一新增文件。
> 口径：判断基于公开资料与本项目约束（本地优先、无后端、移动优先、数据不丢、AI 只建议），未做安装试用与用户访谈。文中的体积、耗时均为量级估算，不是基准测试。

---

## 0. 一页结论

| 问题 | 结论 | 置信度 | 建议 |
| --- | --- | --- | --- |
| 三层树是否合理 | 合理，但只能当**导航骨架**，不能当唯一检索方式 | 高 | 封顶 3 层；小章节即学习单元；用标签/别名做横向补充；不建第 4 层 |
| 是否存在更省心的模型 | 有，但不是“推倒重来”。卡片制适合复习，不适合做顶层信息架构；双链适合笔记，不适合课程顺序；标签是补充不是替代 | 高 | 采用「三层导航 + 标签 + 题目级卡片」的混合模型 |
| `memory.md` 是否合理 | 合理，本质是用户可编辑的背景资料，不是向量记忆库 | 高 | 结构化模板、限长、只读、显示“最近更新”；不做 RAG |
| 建议式 AI 是否合理 | 合理，符合本地优先与数据不丢的约束 | 高 | 保留人工确认与证据门槛；聚焦 2–3 个高频入口，不做聊天机器人 |
| 「一天一条线」是否有先例 | 有，且被验证过：Obsidian Daily Notes、Logseq Journal、Super Productivity Today | 高 | 今日是**视图 + 收件箱 + 操作台**，不是唯一容器；底部入口建议 2–3 个，不建议只留 1 个 |
| 不引后端的同步天花板 | 2 台设备、手动文件包、无实时、冲突人工处理；适合个人低频同步 | 高 | 先补 changeLog 保留策略与对端管理；需要自动化时先试 WebDAV/Syncthing，最后才考虑加密 relay |
| 不引后端的 RAG 天花板 | 文本检索可行；嵌入可行但移动端成本高；扫描版 PDF/OCR 不建议 | 中高 | 先做本地全文检索；嵌入延后；OCR 不做批量 |
| 哪些依赖值得引 | `ts-fsrs`（v5，shadow）、`MiniSearch` 值得试点；现有 Dexie/Zod 足够 | 高 | 不引 CRDT、向量库、WebLLM、Tesseract、全量 pdf.js |
| 下一步三件事 | 信息架构减法、知识模型封顶、复习 shadow + 本地检索 | 高 | 见第 8 节 |

---

## 1. 我们的现状与评判标准

### 1.1 现状（只读核对）

- 当前是五个底部入口：今日 / 计划 / 知识 / 复习 / 我的，见 [requirements.md](../requirements.md#L52-L69)。
- 知识节点是任意 `parentId` 树，没有层级上限；复习项 `ReviewItem` 的 `targetType` 已支持 `knowledge` / `question`，见 [data-model.md](../data-model.md#L29-L45)、[data-model.md](../data-model.md#L133-L147)。
- 计时以 `StudySession` + 时间戳为唯一事实，不靠 `setInterval` 累加，见 [architecture.md](../architecture.md#L112-L117)。
- AI 是建议层：`services/ai/*` 不导入写仓储，输出经 Zod 校验，用户确认后才落库，见 [architecture.md](../architecture.md#L150-L182)。
- 同步是 changeLog 指针 + 快照回退 + 手动 `.studybox` 包，见 [sync-design.md](../sync-design.md#L1-L36)。
- 「一天一条线」、三层树、`memory.md` 目前是设计草案，见 [daily-loop-design.md](../daily-loop-design.md#L1-L30)。

### 1.2 评判标准

调研不按“项目名气”排序，而按以下五条打分：

1. **认知负担**：新用户能否在不读文档的情况下完成“今天做什么 → 开始计时 → 记错题 → 复习”。
2. **数据不丢**：写入是否事务化、删除是否可恢复、冲突是否可见。
3. **离线与移动**：390px、触控、锁屏、断网是否可用。
4. **可维护性**：是否要求重写数据层、引入重依赖或服务端。
5. **迁移成本**：能否在现有 Dexie schema 上渐进落地，而不是推倒重来。

---

## 2. 间隔复习与记忆类

### 2.1 对比表

| 项目 | 数据模型 | 调度 | 层级表达 | 存储 / 同步 | 许可证 | 一句话判断 |
| --- | --- | --- | --- | --- | --- | --- |
| [Anki](https://github.com/ankitects/anki) | `notes`（字段）→ `cards`（可多张）；`revlog` 每次作答只追加 | SM-2 与 FSRS 双算法；FSRS 用 4 档评分 | Deck 树，`A::B`；官方建议 Deck 只放**宽分类** | SQLite；AnkiWeb 同步 | AGPL-3.0（部分 BSD-3） | 最值得学的是 note/card 分离与 revlog，不是 Deck 树 |
| [AnkiDroid](https://github.com/ankidroid/Anki-Android) | 与 Anki 共用 collection 格式 | 跟随 Anki | 跟随 Anki | 本地 SQLite；可连 AnkiWeb | GPL-3.0 | 移动端离线复习的成熟样本；但它是原生 Android |
| [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) / [FSRS](https://github.com/open-spaced-repetition/fsrs4anki) | 每张卡保存 DSR（Difficulty / Stability / Retrievability）与复习日志 | FSRS；4 档 Again/Hard/Good/Easy；参数从复习历史拟合 | 不关心层级 | 纯 TS 库，无存储 | MIT | 适合做“影子调度”实验，不适合直接换算法 |
| [Mnemosyne](https://mnemosyne-proj.org/) | 卡片 + 复习历史 | SM-2 系调度 | 基本无层级 | 本地数据库；可选同步 | AGPL-3.0 | 早期开源 SRS 的活化石；验证了“简单评分 + 间隔”能长期用 |
| [Obsidian Spaced Repetition](https://github.com/st3v3nmw/obsidian-spaced-repetition) | 卡片写在 Markdown 里，也可复习整篇笔记 | FSRS 或 SM-2 可选 | Deck 用层级标签或文件夹 | 笔记是 Markdown；调度状态在插件数据里 | MIT | “标签/文件夹当 Deck”很适合我们借鉴 |
| [Mochi](https://mochi.cards/) | 卡片 + Deck + 标签；Markdown/LaTeX | 自有调度 | Deck 宽分类 + 标签 | 闭源 SaaS | 闭源 | 交互参考，不是代码参考 |
| [Hashcards](https://borretti.me/article/hashcards-plain-text-spaced-repetition) / [Etude](https://open-spaced-repetition.github.io/awesome-fsrs/) / [Agenki](https://agenki.app/local) | 纯文本或单 SQLite；卡片 | FSRS | 标签/目录 | 本地优先，无账号 | Etude/Agenki 标注 MIT；Hashcards 需核对仓库 | 证明“无后端的小型 SRS”可行，但都还小 |

### 2.2 五个关键发现

**发现 1：Anki 的核心不是 Deck 树，而是 note 与 card 分离。**
Anki 的一篇 note 可以生成多张 card，复习状态挂在 card 上，`revlog` 每次作答只追加，见 [Anki 官方 Getting Started](https://docs.ankiweb.net/getting-started.html#notes--fields)。我们的 `Question` + `Attempt` + `ReviewItem` + `ReviewLog` 已经具备同样的“内容 / 作答 / 调度 / 日志”四层，**不需要再引入一套 cards 表**。真正要补的是：调度状态（interval / due / 评分历史）是否足够支撑未来换算法。

**发现 2：Deck 树是导航，不是知识分类的真相。**
Anki 官方明确说 Deck 适合放“宽分类”，而不是“food verbs”“lesson 1”这种具体主题，见 [Anki 手册 Decks](https://docs.ankiweb.net/getting-started.html#decks)。这和我们的直觉相反：**层级越深，用户越容易在“该放哪”上犹豫**。三层封顶是对的，但要把“章节”当浏览路径，把标签当横向检索。

**发现 3：FSRS 需要 4 档评分与完整复习历史，直接切换会失真。**
FSRS 为每张卡维护 DSR，目标保留率默认约 90%；评分是 Again / Hard / Good / Easy，见 [Anki FAQ](https://faqs.ankiweb.net/what-spaced-repetition-algorithm)。我们当前是“困难 / 一般 / 容易”三档，没有显式“忘记”，见 [requirements.md](../requirements.md#L113-L119)。如果直接把三档映射成四档，失败信号会缺失，调度会偏乐观。**建议先 shadow，不改生产到期日。**

**发现 4：调度单元应该是“题目”，不是“章节”。**
Anki 的 card 是原子回忆单元；我们的 `ReviewItem.targetType` 已经支持 `question` 和 `knowledge`，这是对的。建议默认按 `question` 调度；`knowledge` 级别的“整章回顾”作为可选，不要和题目级复习混在一个统计口径里。

**发现 5：本地优先 SRS 不需要后端。**
Hashcards、Etude、Agenki 都是单机/单文件方案，说明“卡片 + 调度 + 日志”完全可以离线跑。我们不需要为了复习引入服务端；真正需要后端的是**多设备自动同步**，不是复习本身。

### 2.3 逐项判断

**Anki**
- 值得借鉴：note/card 分离；`revlog` 只追加；Deck 只做宽分类；FSRS 的 DSR 与目标保留率；成熟的备份/迁移意识。
- 不值得：把 Deck 树当知识体系；4 档评分对轻度用户偏复杂；AnkiWeb 账号体系；AGPL 代码不要直接复制。
- 对我们：保留现有 `Question/Attempt/ReviewItem/ReviewLog`；把“章节”当导航；不要新增第 4 层“知识点卡片”。

**AnkiDroid**
- 值得借鉴：移动端离线复习、触控目标、进度反馈、断网可用；同步冲突的“先快照后增量”思路与我们一致。
- 不值得：原生 Android/Kotlin 技术栈；AnkiWeb 依赖；它的 Deck 管理复杂度。
- 对我们：复习页的移动端交互可以对照，但不需要原生实现。

**ts-fsrs / FSRS**
- 值得借鉴：每项独立 DSR；目标保留率可调；用真实复习历史拟合参数；MIT、体积小（v5.4.2 解包约 0.7 MB）。
- 不值得：立即替换现有 1/2/3 倍间隔；在没有足够复习数据时启用参数优化；v6 要求 Node >= 24（我们 CI 是 Node 22）。
- 对我们：**影子模式**跑 3–6 个月，只计算“如果按 FSRS 会在哪天到期”，不改 `dueDate`；用同一批 `ReviewLog` 对比“预测到期 vs 实际忘记”。这是低风险验证。

**Mnemosyne**
- 值得借鉴：长期维护的复习日志、导出、研究导向；证明简单模型也能长期使用。
- 不值得：桌面 Python/Qt 技术栈；旧交互；无层级；AGPL。
- 对我们：只作为历史参照，不引代码。

**Obsidian Spaced Repetition**
- 值得借鉴：Deck 可以由层级标签或文件夹推导；支持“卡片复习”和“整篇笔记复习”；复习时显示 `笔记 > 标题 > 子标题` 的上下文；FSRS/SM-2 可选。
- 不值得：`Question::Answer` 这类 Markdown 语法脆弱；插件专用数据格式；Deck 标签容易膨胀。
- 对我们：**上下文面包屑**很值得做：复习一道题时显示“科目 / 章节 / 小章节”，降低“这题在考什么”的迷失。

**Mochi**
- 值得借鉴：卡片编辑体验、Deck + 标签的轻量组织、Markdown/LaTeX 支持。
- 不值得：闭源；无法复用实现；SaaS 同步不符合我们的约束。
- 对我们：只做交互参考。

**Hashcards / Etude / Agenki**
- 值得借鉴：单文件/单 SQLite、无账号、本地优先；FSRS 可以直接嵌入小产品。
- 不值得：项目规模小、移动端/PWA 成熟度未知；不适合作为依赖。
- 对我们：验证“无后端 SRS”可行，但我们的价值在“计划 + 计时 + 复习”闭环，不是纯 SRS。

---

## 3. 学习计划与时间追踪

### 3.1 对比表

| 项目 | 计划条目 | 计时口径 | 统计 | 存储 / 同步 | 许可证 | 一句话判断 |
| --- | --- | --- | --- | --- | --- | --- |
| [Super Productivity](https://github.com/super-productivity/super-productivity) | Task：`dueDay` / `dueWithTime`、`timeEstimate`、子任务、项目、标签 | 从任务直接开始；`timeSpentOnDay` 是 `YYYY-MM-DD → 毫秒` 的映射 | Today 视图、日程时间线、时间表/工时导出 | 本地优先；可选 WebDAV / Dropbox / SuperSync | MIT | 最接近我们「今日条目 → 计时 → 统计」的成熟样本 |
| [Kimai](https://github.com/kimai/kimai) | 无“计划条目”，以 timesheet 为核心 | timesheet 记录开始/结束/时长、项目、活动 | 报表、发票、按项目/活动汇总 | 服务端 PHP + 数据库 | AGPL-3.0 | 证明“实际工时必须独立于计划” |
| [ActivityWatch](https://github.com/ActivityWatch/activitywatch) | 无计划；自动记录窗口/应用 | 自动采集，支持 AFK 检测 | 时间线、分类汇总 | 本地服务 + 采集器 | MPL-2.0 | 自动追踪的思路可参考，但不适合手动学习会话 |
| [Habitica](https://github.com/HabitRPG/habitica) | Habits / Dailies / Todos / Rewards | 无计时 | 习惯 streak、任务完成 | 服务端 + 客户端 | GPL-3.0（代码） | 每日重复习惯的模型可参考，游戏化要慎用 |
| [Loop Habit Tracker](https://github.com/iSoron/uhabits) | 习惯 + 打卡 | 无计时 | streak、频率、提醒 | 本地 Android | GPL-3.0 | 极简打卡体验值得学，但不适合做学习计划 |
| Toggl（闭源） | 项目/标签 + 计时 | 一键开始/停止 | 报表 | SaaS | 闭源 | 一键计时的交互参考 |

### 3.2 关键发现

**发现 1：成熟产品都把“计划”和“实际”分开。**
Super Productivity 的任务有 `timeEstimate`，实际时间落在 `timeSpentOnDay`；Kimai 的 timesheet 是独立实体。我们的 `StudySession` 是实际时间的唯一事实，`Task.estimatedMinutes` 只是计划，这个方向是对的，见 [data-model.md](../data-model.md#L47-L66)、[data-model.md](../data-model.md#L81-L101)。

**发现 2：`timeSpentOnDay` 是“派生总量”，我们要避免照抄。**
Super Productivity 在每次写入时重算任务总时长，父任务再汇总子任务；这种“存储派生总量”在单机简单场景可行，但跨设备合并时容易漂移。我们坚持“会话是事实，统计是查询”更稳，见 [daily-loop-design.md](../daily-loop-design.md#L149-L159)。**不要新增 `task.timeSpent` 字段。**

**发现 3：“今日视图 + 从条目开始计时”被验证过。**
Super Productivity 的 Today 视图是核心入口，计时直接从任务开始；这正是我们「一天一条线」想要的交互。差别在于它按任务统计，我们按科目统计——对学习分析来说，科目维度更合理，因为任务是上下文，科目才是长期口径。

**发现 4：streak/游戏化会诱导“假数据”。**
Habitica/Loop 的 streak 很有效，但也容易让用户为了不断签而补打卡。我们的硬约束是“统计不造假”，见 [AGENTS.md](../../AGENTS.md)。建议用“连续性提示”而不是“断签惩罚”，不要做 XP/排行榜。

### 3.3 逐项判断

**Super Productivity**
- 值得借鉴：Today 视图；从任务直接开始计时；计划时长 vs 实际时长；日程时间线；本地优先 + 可选同步；MIT。
- 不值得：任务级时间作为主统计口径；`timeSpentOnDay` 这种派生总量存储；大量第三方集成带来的复杂度；Angular/Electron 技术栈。
- 对我们：把“从今日条目开始/暂停/结束”做成主路径；统计仍只认 `StudySession.subjectId`；不要存派生总量。

**Kimai**
- 值得借鉴：timesheet 作为独立事实；开始/结束/时长明确；按项目/活动汇总；报表可解释。
- 不值得：服务端/多用户/PHP；没有“计划条目”概念；AGPL。
- 对我们：计划与实际分离；不要用预计时长推算实际时长；统计从会话聚合。

**ActivityWatch**
- 值得借鉴：AFK/idle 检测、隐私优先、本地服务、事件分桶。
- 不值得：自动监控式采集；桌面 agent；与“手动学习会话”语义不同。
- 对我们：未来可做“长时间无操作时提示是否暂停”，但不要自动记入学习时长。

**Habitica / Loop**
- 值得借鉴：每日重复习惯、简单打卡、提醒。
- 不值得：游戏化/streak 压力；不适合一次性计划条目；服务端依赖（Habitica）。
- 对我们：把“每日重复”留给习惯类需求，不要污染学习计划；不做排行榜。

---

## 4. 本地优先知识库

### 4.1 对比表

| 项目 | 层级表达 | 存储 | 同步策略 | 许可证 | 一句话判断 |
| --- | --- | --- | --- | --- | --- |
| [Obsidian](https://obsidian.md/) + [Daily Notes](https://help.obsidian.md/plugins/daily-notes) + [Spaced Repetition](https://github.com/st3v3nmw/obsidian-spaced-repetition) + [Dataview](https://github.com/blacksmithgu/obsidian-dataview) | 文件夹可选；链接、标签、MOC；日记是核心插件 | Markdown 文件是权威 | 文件同步 / Obsidian Sync；插件状态独立 | 客户端闭源；插件 MIT | “文件是真相、视图是派生”的最佳样本 |
| [Logseq](https://github.com/logseq/logseq) | 大纲块；页面 + 命名空间 `a/b/c`；Journal 是默认页 | OG 版 Markdown 权威；DB 版 SQLite 权威 | Git / 文件同步 / 内置同步 | AGPL-3.0 | 日记 + 块级原子性值得学；不要照抄大纲模型 |
| [AppFlowy](https://github.com/AppFlowy-IO/AppFlowy) | 页面 + 数据库；页面树 | 本地 SQLite/RocksDB + Yjs CRDT | WebSocket / 可选协作 | AGPL-3.0 | 本地优先 + 协作的完整实现，但对我们是重装 |
| [Anytype](https://anytype.io/faq/) | 对象 + 类型 + 关系 + Set；没有文件夹树 | 本地加密 Vault | AnySync（CRDT，协议 MIT） | 应用 source-available；协议 MIT | 关系/集合可以替代层级，但复杂度高 |

### 4.2 关键发现

**发现 1：成熟知识库都把“层级”降级为导航，把“链接/标签/查询”升级为检索。**
Obsidian 的文件夹是可选的，Dataview 从 frontmatter 派生视图；Logseq 的命名空间只是页面名约定；Anytype 用对象关系与 Set 代替文件夹。**没有一个是“必须把每条内容放进唯一父节点”的。** 这对我们很重要：三层树可以保留，但任务/错题不应该因为“没挂知识点”而无法创建。

**发现 2：Daily Note / Journal 是“今日入口”的成熟形态。**
Obsidian 的 Daily Notes 是核心插件，Logseq 默认打开 Journal；它们都把“今天”当成捕获与回顾的入口，但 durable 内容仍然住在自己的页面里。**今日是视图，不是容器。** 这直接支持我们的「一天一条线」，但也提醒我们：不要把计划/知识/复习全部藏进今日。

**发现 3：文件权威 vs 数据库权威，是两种代价不同的路线。**
Logseq OG 以 Markdown 为权威，DB 版以 SQLite 为权威；官方已经宣布拆分两条产品线，见 [Logseq 公告](https://logseq.io/p/e3YDyX5AYr)。文件权威易于导出/版本控制，但结构化查询弱；数据库权威查询强，但迁移/同步复杂。我们已经是 Dexie/IndexedDB 权威，**不需要再引入文件权威**；导出 `.studybox` 作为可移植副本即可。

**发现 4：CRDT 是协作工具，不是单机数据层的免费升级。**
AppFlowy 用 Yjs + SQLite/RocksDB，Anytype 用 AnySync CRDT；它们是为了多端并发编辑。我们目前是单用户、实体级冲突、手动合并；引入 CRDT 意味着重写 repository、事务、changeLog 和合并 UI，收益与成本不匹配。

### 4.3 逐项判断

**Obsidian + Daily Notes + Spaced Repetition + Dataview**
- 值得借鉴：Markdown/文件为权威；Daily Notes 作为今日入口；Dataview 派生视图而不是复制状态；复习上下文面包屑；Deck 由标签/文件夹推导。
- 不值得：客户端闭源；插件生态复杂；Dataview 查询语言有学习成本；插件数据格式不可移植。
- 对我们：坚持“状态只存一份，今日/统计/待复习都是查询”；今日页不要存“今天的状态快照”。

**Logseq**
- 值得借鉴：Journal 默认入口；块级原子性；命名空间是软层级；本地优先。
- 不值得：大纲唯一模型；OG/DB 双版本迁移；同步复杂；AGPL。
- 对我们：日记式入口可借鉴；但我们的数据是结构化实体，不需要块级 outliner。

**AppFlowy**
- 值得借鉴：本地优先 + 可选协作；页面/数据库分离；Yjs 的成熟用法。
- 不值得：Rust/CRDT/SQLite 重栈；AGPL；单用户场景过度设计。
- 对我们：如果未来真要做协作，Yjs 是首选参考；现在不引。

**Anytype**
- 值得借鉴：对象 + 关系 + Set；本地加密 Vault；协议开放。
- 不值得：图模型复杂；密钥管理；应用 source-available；学习成本高。
- 对我们：用标签/关系补足横向检索即可，不要做图数据库。

---

## 5. 浏览器端 RAG 与 AI

### 5.1 技术栈对比表

| 组件 | 作用 | 体积 / 成本（量级） | 许可证 | 判断 |
| --- | --- | --- | --- | --- |
| [Transformers.js](https://github.com/huggingface/transformers.js) | 浏览器内跑 ONNX 嵌入/小模型 | 库解包约 9.5 MB；模型另算 | Apache-2.0 | 嵌入试点可用，现在不引 |
| [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) | 英文小嵌入，384 维 | 量化后约 23 MB | Apache-2.0 | 英文基线；中文效果一般 |
| [bge-small-zh-v1.5](https://huggingface.co/BAAI/bge-small-zh-v1.5) | 中文小嵌入，512 维，约 24M 参数 | fp32 约百 MB 级，int8 更小 | MIT | 中文场景更合适；仍待定 |
| [WebLLM](https://github.com/mlc-ai/web-llm) | 浏览器内跑 LLM（WebGPU） | 模型 GB 级；依赖 WebGPU | Apache-2.0 | 不作为默认能力 |
| [hnswlib-wasm](https://www.npmjs.com/package/hnswlib-wasm) | WASM HNSW 向量索引 | 解包约 3 MB | Apache-2.0 | 1 万段以内不需要 |
| [MiniSearch](https://github.com/lucaong/minisearch) | 内存全文检索 | 解包约 0.79 MB | MIT | 先做这个 |
| [pdf.js](https://github.com/mozilla/pdf.js) | PDF 文本层/渲染 | 解包约 35.9 MB（含多套构建与资源） | Apache-2.0 | 只做文本层，且延后 |
| [Tesseract.js](https://github.com/naptha/tesseract.js) | 浏览器 OCR | 库约 1.35 MB；core 解包约 30.6 MB；语言包另算 | Apache-2.0 | 现在不做 |
| [Zod](https://zod.dev/) | 结构化输出校验 | 已在项目内 | MIT | 保留并继续用 |

### 5.2 成本量级

**嵌入与索引**
- 1 万段文本 × 512 维 × 4 字节 ≈ 20.5 MB（384 维约 15.4 MB），不含元数据与索引开销；对 IndexedDB/OPFS 不算大。
- 1 万段 × 512 维的暴力余弦检索约 512 万次乘加/查询；在 WASM/JS 里通常是毫秒到几十毫秒级。**这个规模不需要 HNSW/向量数据库。**
- 首次建索引：移动端每段几十到几百毫秒，1 万段是分钟级到十几分钟；必须增量、后台、可中断。桌面端快很多。
- 模型下载：20–100 MB 级；首次打开要缓存（Cache API/OPFS），否则每次冷启动都痛苦。

**中文检索的特殊问题**
- `MiniSearch` 默认按空白/标点分词，中文整句会变成一个 token；需要自定义分词（`Intl.Segmenter` 或字符 bigram）。这是必须做的适配，不是“装上就能用”。
- 中文嵌入建议用 `bge-small-zh-v1.5` 这类中文模型；`all-MiniLM-L6-v2` 是英文导向，直接用于中文会有明显召回损失。

**PDF / OCR**
- 有文本层的 PDF：`pdf.js` 直接抽文本，通常几百毫秒级；这是可行的。
- 扫描版/图片型 PDF：需要把页面渲染到 canvas，再跑 Tesseract；10 页在手机上通常是分钟级，公式、手写、竖排、表格准确率低，且内存峰值高。
- Tesseract 语言包实测（tessdata_fast）：英文 `eng` 约 4.1 MB，简体中文 `chi_sim` 约 2.5 MB；`tessdata_best` 更大。**“装个 OCR 就能读教材”是不现实的。**
- 结论：**首期只支持文本层 PDF；检测不到文本时明确提示“扫描版暂不支持”，不要静默 OCR。**

### 5.3 结构化输出校验

我们已经在做对的事情：AI 输出统一提取 JSON + Zod 校验，失败不落库，见 [architecture.md](../architecture.md#L76-L88)。建议再补三条：

1. **Schema 小且扁平**：枚举、数组上限、必填依据字段；避免深层 union/递归。
2. **一次修复重试**：把 Zod 错误回传给模型，要求只输出修正后的 JSON；仍失败就回退确定性逻辑或让用户手填。
3. **展示“依据”与“不确定”**：尤其是掌握度建议，没有已判定作答时只能建议 `learning` 或保持，不给出 `mastering`，见 [daily-loop-design.md](../daily-loop-design.md#L134-L141)。

不要依赖 provider 的 `json_object` 模式一定可靠；不同 OpenAI 兼容服务的实现差异很大。参考 [OpenAI Structured Outputs](https://platform.openai.com/docs/guides/structured-outputs) 只作为能力上限，不作为保证。

### 5.4 判断

- **先检索，后生成**：本地全文检索能解决“找自己的笔记/错题”的大部分需求，成本 0.8 MB、无模型下载；先做这个，再谈 RAG。
- **嵌入是增强，不是基线**：如果全文检索的召回不够，再考虑中文嵌入 + 混合检索（关键词 + 向量）。不要一上来做向量库。
- **生成仍走远程 BYOK**：本地 LLM（WebLLM）模型 GB 级、依赖 WebGPU，手机端不适合作为默认；保持“可选 provider + Mock 默认”。
- **OCR 不做批量**：如果未来做，只做“单页、用户主动触发、可取消、显示进度”，不做整本 PDF 自动入库。
- **AI 不自动写**：继续坚持 `services/ai/*` 不导入写仓储；接受建议也必须走现有事务 + changeLog。

### 5.5 逐项判断

**Transformers.js**：值得未来做嵌入试点；现在不引，因为模型下载/移动端算力/中文模型选择都还没定。
**all-MiniLM-L6-v2**：适合英文小基线；中文不推荐作为唯一模型。
**bge-small-zh-v1.5**：中文场景优先候选；MIT；仍需评估包体与移动端耗时。
**WebLLM**：交互演示可以，不作为产品默认；GB 级模型与 WebGPU 门槛太高。
**hnswlib-wasm**：当前数据规模不需要；暴力检索更简单、可解释。
**MiniSearch**：最值得先做；注意中文分词。
**pdf.js**：只做文本层，且等“PDF 导入”成为真实需求；不要为了“支持 PDF”引入 35 MB 级依赖。
**Tesseract.js**：成本高、收益不确定；现在不做。
**Zod**：继续作为 AI/导入/备份的统一边界。

---

## 6. 本地优先同步

### 6.1 对比表

| 方案 | 模型 | 冲突处理 | 运维成本 | 许可证 | 判断 |
| --- | --- | --- | --- | --- | --- |
| 我们的 changeLog v3 | 实体级指针 + seq + 快照回退 + 手动包 | 实体级人工选择；删除优先 | 无服务端 | 自有代码 | 继续用；补保留策略与对端管理 |
| [Automerge](https://github.com/automerge/automerge) | JSON-like CRDT，保留完整历史 | 自动合并 | 需要接入 Repo/存储；历史体积大 | MIT | 适合富文本协作；不适合我们现在的记录模型 |
| [Yjs](https://github.com/yjs/yjs) | Y.Map/Y.Array/Y.Text 等 CRDT | 自动合并 | 需要 provider/持久化；GC 策略 | MIT | 协作编辑器首选；我们不需要 |
| [ElectricSQL](https://github.com/electric-sql/electric) | Postgres ↔ 客户端同步 | 服务端权威/部分同步 | 需要 Postgres 与后端 | Apache-2.0 | 与“无后端”冲突 |
| [PowerSync](https://www.powersync.com/) / [Turso](https://turso.tech/) | SQLite 与后端数据库同步 | 服务端/同步引擎 | 需要后端数据库 | 商业/开源混合，需核对 | 重；不适合当前阶段 |
| WebDAV / [Syncthing](https://syncthing.net/) | 文件同步，把 `.studybox` 放进同步目录 | 文件冲突副本 | 无自建服务端；需用户配置 | Syncthing MPL-2.0 | 可作为“自动化传输”的低成本试点 |
| 最小加密 relay | 上传/下载加密 blob，服务端不解析 | 仍由客户端合并 | 需要认证、托管、配额、密钥恢复 | 取决于实现 | 最后手段，不是第一步 |

### 6.2 我们方案的天花板

现有方案的上限很清楚，见 [sync-design.md](../sync-design.md#L150-L157)：

1. **手动**：用户必须记得导出/导入；忘了就不同步。
2. **两台设备**：新设备第一次只能收快照；多设备游标管理会变复杂。
3. **无实时**：不能边用边同步；运行中会话不合并。
4. **冲突人工**：同一实体两边都改，默认跳过，需要用户逐项选择；长期不合并会积累冲突。
5. **changeLog 无界**：本次不裁剪；长期使用需要保留窗口/压缩策略。
6. **包丢失**：丢失的增量不会自动重传；只能再发快照。
7. **时钟/设备身份**：tombstone 时间取 change 条目的 `changedAt`，设备时钟偏差会影响“谁删的/何时删的”解释。

这**不是缺陷清单**，而是“无后端、手动包”的必然边界。对“一个人、两台设备、每周同步一次”的场景，它是合适的；对“每天手机/电脑切换、像网盘一样自动”的期待，它不够。

### 6.3 引入最小后端能换来什么，代价是什么

| 方案 | 换来 | 代价 |
| --- | --- | --- |
| 继续手动包 | 零运维、隐私最好、实现最简单 | 靠用户记得；无实时；冲突人工 |
| WebDAV/Syncthing 文件夹 | 自动传输；仍无服务端代码 | 用户要配置；移动端后台限制；文件冲突副本；不是原子同步 |
| 加密 blob relay（无服务端合并） | 自动上传/下载、备份、多设备；服务端看不到明文 | 账号/设备令牌、托管、配额、滥用、密钥恢复、隐私政策；仍不解决冲突 |
| 真正同步引擎（Electric/PowerSync/Turso） | 实时、部分同步、服务端权威、多人协作 | 需要后端数据库、认证、schema 协调、运维；违背“无后端”约束 |

**建议顺序**：手动包（现在）→ WebDAV/Syncthing 传输（如果“忘记导出”是主要痛点）→ 加密 relay（如果多设备自动同步是刚需）→ 真正的同步引擎（只有做协作/多用户才考虑）。**无论哪一步，都不要把合并逻辑搬到服务端**；我们的价值是“客户端权威 + 可解释冲突”。

### 6.4 判断

- **现在不引后端**。用户的约束是本地优先、无账号；引入后端会把“数据不丢”的责任从本地事务转移到服务端可用性，成本和风险都上一个台阶。
- **先补 changeLog 保留策略**：例如“所有对端都已确认的 seq 之前，保留 N 天/N 条；超出后下次强制 snapshot”。这比后端便宜得多。
- **WebDAV/Syncthing 可以作为过渡**：它不改变数据格式，只改变“文件怎么到另一台设备”。
- **CRDT 不作为默认**：Automerge/Yjs 都很好，但它们要求把数据模型改成可合并的共享类型；我们的实体/事务/changeLog 已经能工作，重写不划算。

---

## 7. 四个问题的直接回答

### Q1：三层树 + `memory.md` + 建议式 AI 这套是否合理？是否有更省心的模型？

**结论：合理，但要做三处收口。**

1. **三层树合理，但要“导航化”**：科目 → 大章节 → 小章节，封顶 3 层；小章节是学习单元；任务/错题可以没有知识点；标签/别名用于横向检索。不要再加第 4 层“知识点节点”，那会把用户拉回“无限树”。
2. **`memory.md` 合理，但要“资料化”**：它是用户写给 AI 的背景，不是 AI 自动积累的记忆库。建议固定结构（我是谁 / 当前目标 / 学习偏好 / 约束 / 最近重点），≤4000 字，用户手动编辑，AI 只读；显示“最近更新”，并提醒它可能过期。
3. **建议式 AI 合理，但要“入口化”**：不要做万能聊天框；聚焦“解析计划 / 出题 / 错题归因 / 今日总结与下一步”四个高频、低风险入口；每次都给依据、置信度、可拒绝；绝不自动写掌握度/计划。

**更省心的模型不是“卡片制/双链/标签”三选一，而是混合：**

| 模型 | 适合 | 不适合 | 对我们的结论 |
| --- | --- | --- | --- |
| 卡片制（Anki/Mochi） | 原子回忆、间隔复习 | 课程规划、章节进度、长期目标 | 题目级已经像卡片；不要把它当顶层导航 |
| 双链（Obsidian/Logseq） | 笔记关联、发现意外联系 | 有明确顺序的课程、移动端快速操作 | 可未来加“相关知识点”，现在不做图 |
| 标签（Obsidian/Anki） | 跨章节主题、题型、考试范围 | 替代课程顺序与进度 | 现在就该加；与三层树并存 |
| 三层树 + 标签 + 题目卡片 | 学习计划 + 复习 + 统计 | 需要复杂知识图谱的场景 | **推荐** |

### Q2：「一天一条线」的信息架构有没有被验证过的组织方式？

**有，而且不止一个。**

- **Obsidian Daily Notes**：核心插件，今天是一个以日期命名的笔记，用来捕获任务、日志、想法，并链接到长期笔记，见 [官方文档](https://help.obsidian.md/plugins/daily-notes)。
- **Logseq Journal**：默认打开当天 Journal，块级记录，页面/命名空间承载长期内容。
- **Super Productivity Today**：Today 视图 + 日程时间线，任务有 `dueDay`，计时从任务开始；今天是一个过滤视图，不是任务的家。
- **Sunsama / TickTick / Things（闭源）**：同样把 Today 作为“今天做什么”的入口，长期项目/任务仍在自己的容器里。

**共同模式**：`Today = 今天到期的任务 + 待复习 + 今天的会话/日志`，它是一个**投影 + 收件箱 + 操作台**；durable 对象（任务、章节、题目）仍住在自己的地方。没有一个是“今天唯一容器”。

**对我们的建议**：
- 采纳“今日默认入口 + 条目即操作台”。
- 但**不建议只留 2 个底部入口**。研究样本都保留了全局访问（侧栏、搜索、项目/页面列表）。建议 3 个：**今日 / 计划 / 我的**，知识/复习从今日与计划进入；或者 2 个 + 常驻搜索/命令面板。移动端 390px 下，3 个入口比“全部塞进今日”更不容易迷路。
- 保留深链 `/plan`、`/knowledge`、`/review`，不要删除路由；先降级入口，观察一版。

### Q3：不引后端的前提下，同步与 RAG 的天花板在哪？最小后端能换来什么，代价是什么？

**同步天花板**：手动文件包、2 台设备、无实时、实体级人工冲突、changeLog 无界、包丢失不可重传。适合个人低频同步，不适合“每天多设备切换”的期待。
**RAG 天花板**：文本检索可行；中文嵌入可行但模型 20–100 MB、移动端建索引慢；扫描版 PDF/OCR 成本高、准确率不稳；本地 LLM 需 GB 级模型与 WebGPU。适合“找自己的文本”，不适合“读整本教材/图片 PDF”。

**最小后端（加密 blob relay）能换来**：自动上传/下载、备份、多设备、服务端看不到明文。
**代价**：账号/设备令牌、托管与配额、滥用防护、密钥恢复、隐私政策、可用性责任；而且**不解决冲突**，合并仍在客户端。真正解决实时/多人，需要服务端权威或 CRDT，成本和架构变化更大。
**结论**：现在不引；先用 WebDAV/Syncthing 这类“文件传输”过渡；只有多设备自动同步成为刚需，才做加密 relay；永远不要把合并逻辑搬到服务端。

### Q4：哪些依赖值得引、哪些不值得？

见第 8 节前的依赖表。核心判断：
- **值得**：`ts-fsrs` v5（shadow，MIT，约 0.7 MB）、`MiniSearch`（MIT，约 0.79 MB）。
- **待定**：中文嵌入（`bge-small-zh-v1.5`，MIT）、`pdf.js` 文本层、WebDAV 传输。
- **不值得现在引**：Automerge/Yjs（CRDT 重写）、Transformers.js/WebLLM（模型与算力）、Tesseract.js（OCR 成本）、hnswlib-wasm（规模不够）、任何图表库（热力图用 CSS Grid）。

### 依赖与许可证速查

| 依赖 / 项目 | 体积（量级） | 许可证 | 活跃度（2026-11-27） | 结论 | 理由 |
| --- | --- | --- | --- | --- | --- |
| `ts-fsrs` v5.4.2 | 解包约 0.7 MB | MIT | 895 stars；2026-11-27 有推送 | **值得试点（shadow）** | 小、纯 TS、MIT；v6 要求 Node >= 24，我们 CI 是 Node 22，锁 v5 或先升级 CI |
| `MiniSearch` | 解包约 0.79 MB | MIT | 6.2k stars；2025-09 最后推送 | **值得试点** | 内存全文检索，适合小数据；中文需自定义分词 |
| `bge-small-zh-v1.5` | 约 24M 参数；fp32 百 MB 级 | MIT | 模型卡长期可用 | 待定 | 中文嵌入优先候选；移动端成本待测 |
| `Transformers.js` | 库约 9.5 MB；模型另算 | Apache-2.0 | 16.5k stars；活跃 | 待定 | 只有确定做嵌入时才引 |
| `pdf.js` | 解包约 35.9 MB（多构建） | Apache-2.0 | 54.2k stars；活跃 | 待定（仅文本层） | 只为文本层 PDF；不做 OCR |
| `Tesseract.js` | 库 1.35 MB；core 30.6 MB；语言包另算 | Apache-2.0 | 38.9k stars；2026-05 推送 | 不引 | 移动端 OCR 成本高、准确率不稳 |
| `hnswlib-wasm` | 解包约 3 MB | Apache-2.0 | 可用 | 不引 | 1 万段以内暴力检索足够 |
| `Automerge` | WASM 库 | MIT | 6.8k stars；活跃 | 不引 | CRDT 需要重写数据层；单用户不需要 |
| `Yjs` | 库 + provider | MIT | 23.1k stars；活跃 | 不引 | 协作编辑器强，但不是记录同步的最优解 |
| `ElectricSQL` | 服务端 + 客户端 | Apache-2.0 | 10.4k stars；活跃 | 不引 | 需要 Postgres/后端，违背约束 |
| `Dexie` | 已在项目内 | Apache-2.0 | 活跃 | 保留 | 现有数据层 |
| `Zod` | 已在项目内 | MIT | 活跃 | 保留 | AI/导入/备份边界校验 |

> 许可证提醒：Anki、Logseq、AppFlowy、Kimai、Mnemosyne 是 AGPL；AnkiDroid、Habitica、Loop 是 GPL。**参考设计可以，复制代码要谨慎**；AGPL 还涉及网络服务义务。MIT/Apache 项目也要保留版权与许可声明。

---

## 8. 我们下一步该改的三件事

### 第一件：信息架构减法 + 今日闭环（不改 schema）

**目标**：让“打开应用 → 今天做什么 → 开始计时 → 结束后沉淀”在 2–3 次点击内完成，同时不丢失全局入口。

**最小改动**：
- 底部导航从 5 个收敛到 3 个：今日 / 计划 / 我的；知识、复习从今日与计划进入，保留深链。
- 今日条目直接支持：开始 / 暂停 / 结束；结束后弹出轻量面板：更新知识档位 / 记一道错题 / 完成条目 / 稍后。
- 条目状态由 `task.status` + 当天会话 + 关联知识点状态派生，不新增字段。
- 没有科目的条目，开始前强制选科目；自由专注也必须选科目。
- 不做“只留今日一个入口”；保留计划页与搜索/深链，避免用户失去全局视野。

**验收**：
- 390px 无横向溢出；触控目标 ≥44px；重要操作不依赖 hover。
- 从打开应用到开始计时 ≤3 次点击；结束后能回到今日看到“本条今日投入 + 知识点状态”。
- 现有路由与深链不失效；不新增表、不改 schema。

**风险**：入口收得太狠会让“批量整理知识树/计划”变难；因此保留计划页与知识页的深链，并在今日提供“进入计划/知识”的次级入口。

### 第二件：知识模型封顶（三层 + 标签/别名，schema v4）

**目标**：把“任意深树”收敛为“科目 → 大章节 → 小章节”，小章节即学习单元；旧深层节点保留但标 `legacy`。

**最小改动**：
- 按 [daily-loop-design.md](../daily-loop-design.md#L110-L132) 的口径 A：`chapter` 父级为空，`section` 父级必须是 `chapter`，`legacy` 只读、不可作为新父级。
- 迁移时按深度回填 `level`；不删、不重建、不改 `parentId`；`legacy` 显示“旧层级”徽章与“提升为小章节”手动操作。
- 给小章节加 `tags`（已有字段）与可选 `aliases`（检索用；若不想改 schema，可先只做标签 + 标题搜索）。
- Markdown 导入的 `####` 及更深内容追加到最近小章节的 `notes`，不建第 4 层。
- 任务/错题允许不挂知识点；不要为了“树完整”强迫关联。

**验收**：
- 仓储层拒绝“第 4 层新建”；旧数据可见、可编辑、可提升；迁移测试通过。
- 导入预览对深层标题给出 warning，不静默丢失内容。
- 移动端树只渲染“科目页签 → 大章节 → 小章节”，不出现无限缩进。

**风险**：小章节太粗时用户会想再加一层； escape valve 应该是“拆成多个小章节”或“挂多道题”，不是恢复第 4 层。若用户强烈反对，再评估口径 B，但不要两套并存。

### 第三件：复习 shadow + 本地全文检索（不碰 RAG/OCR）

**目标**：在不改变现有复习行为的前提下，验证 FSRS 是否值得切换；同时用最低成本解决“找不到自己的笔记/错题”。

**最小改动**：
- 保留现有“困难/一般/容易”三档与 1/2/3 倍间隔，作为生产调度。
- 引入 `ts-fsrs` **v5.4.2**（Node >=20，适配我们 CI 的 Node 22），只做 **shadow**：每次复习后计算“如果按 FSRS 会在哪天到期”，写入独立的实验记录/内存日志，**不改 `dueDate`、不改 `intervalDays`**。
- 定义 3→4 档的保守映射并记录两套预测；3–6 个月后用真实 `ReviewLog` 对比“预测到期 vs 实际忘记”。若差距稳定且用户认可，再讨论上线与“忘记”档。
- 用 `MiniSearch` 做本地全文检索，覆盖任务标题、知识点标题/笔记、题目题干/解析；中文用 `Intl.Segmenter` 或字符 bigram 分词；结果高亮并可直接跳到条目。
- 不做嵌入、不做 OCR、不引 `pdf.js`/`Tesseract.js`/`Transformers.js`。

**验收**：
- shadow 计算不改变任何 `dueDate`；关闭实验后无残留影响；单测覆盖映射与幂等。
- 1 万条文本检索 P95 <100ms（桌面/中端手机量级），包体增加 <1 MB gzip。
- 搜索能命中中文短语（如“二叉树 遍历”）并高亮；无结果时有明确空状态。

**风险**：FSRS 三档映射本身有争议；shadow 阶段不要向用户展示“FSRS 推荐日期”，避免误导。搜索的收益取决于数据量；如果用户主要数据是图片/PDF，全文检索帮助有限，这也是为什么先不做 OCR。

---

## 9. 参考与许可证

> 访问日期均为 2026-11-27。许可证以仓库 `LICENSE` / 官方页面为准；“source-available”不等于 OSI 开源。

| 项目 | 链接 | 许可证 | 备注 |
| --- | --- | --- | --- |
| Anki | https://github.com/ankitects/anki | AGPL-3.0（部分 BSD-3） | 桌面/核心；`notes`/`cards`/`revlog`；FSRS 与 SM-2 |
| Anki 手册 | https://docs.ankiweb.net/getting-started.html | 文档 | Deck 树、note/card、Deck 宽分类建议 |
| Anki FAQ | https://faqs.ankiweb.net/what-spaced-repetition-algorithm | 文档 | SM-2 与 FSRS 的差异、4 档评分、DSR |
| AnkiDroid | https://github.com/ankidroid/Anki-Android | GPL-3.0 | Android 离线复习 |
| ts-fsrs | https://github.com/open-spaced-repetition/ts-fsrs | MIT | v6 要求 Node >=24；v5.4.2 支持 Node >=20 |
| fsrs4anki | https://github.com/open-spaced-repetition/fsrs4anki | MIT | FSRS 的 Anki 实现/资料 |
| Mnemosyne | https://mnemosyne-proj.org/ | AGPL-3.0 | 老牌开源 SRS |
| Obsidian Spaced Repetition | https://github.com/st3v3nmw/obsidian-spaced-repetition | MIT | 标签/文件夹当 Deck；FSRS/SM-2 |
| Obsidian Dataview | https://github.com/blacksmithgu/obsidian-dataview | MIT | 派生视图 |
| Mochi | https://mochi.cards/ | 闭源 | 交互参考 |
| Hashcards | https://borretti.me/article/hashcards-plain-text-spaced-repetition | 需核对仓库 | 纯文本 + FSRS |
| Etude | https://open-spaced-repetition.github.io/awesome-fsrs/ | MIT（列表标注） | FSRS 生态项目 |
| Agenki | https://agenki.app/local | MIT（页面标注） | 单 SQLite 的本地 SRS |
| Super Productivity | https://github.com/super-productivity/super-productivity | MIT | Today 视图、任务计时、可选同步 |
| Super Productivity Task 模型 | https://github.com/super-productivity/super-productivity/blob/master/src/app/features/tasks/task.model.ts | MIT | `timeSpentOnDay` / `timeEstimate` / `dueDay` |
| Kimai | https://github.com/kimai/kimai | AGPL-3.0 | timesheet / 报表 |
| ActivityWatch | https://github.com/ActivityWatch/activitywatch | MPL-2.0 | 自动时间追踪 |
| Habitica | https://github.com/HabitRPG/habitica | GPL-3.0（代码） | 习惯/每日任务；素材另有许可 |
| Loop Habit Tracker | https://github.com/iSoron/uhabits | GPL-3.0 | 极简习惯打卡 |
| Obsidian | https://obsidian.md/ | 客户端闭源 | Vault 是 Markdown；插件 MIT |
| Obsidian Daily Notes | https://help.obsidian.md/plugins/daily-notes | 文档 | 今日入口的核心插件 |
| Logseq | https://github.com/logseq/logseq | AGPL-3.0 | 大纲、Journal、命名空间；OG/DB 拆分 |
| Logseq 拆分公告 | https://logseq.io/p/e3YDyX5AYr | 文档 | OG（Markdown）与 DB 两条线 |
| Logseq DB FAQ | https://logseq.io/page/e87c7359-51f7-44fe-87b3-4a0cd9f2dee3/695feeec-88be-4c5b-8bf2-572513c2f730 | 文档 | DB 版以数据库为权威 |
| AppFlowy | https://github.com/AppFlowy-IO/AppFlowy | AGPL-3.0 | Yjs CRDT + 本地 SQLite/RocksDB |
| Anytype | https://anytype.io/faq/ | 应用 source-available；协议 MIT | 对象/关系/Set；AnySync |
| AnySync 协议 | https://tech.anytype.io/any-sync/overview | 协议 MIT | CRDT、本地优先 |
| Transformers.js | https://github.com/huggingface/transformers.js | Apache-2.0 | 浏览器内 ONNX |
| all-MiniLM-L6-v2 | https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2 | Apache-2.0 | 384 维英文小嵌入 |
| bge-small-zh-v1.5 | https://huggingface.co/BAAI/bge-small-zh-v1.5 | MIT | 中文小嵌入 |
| WebLLM | https://github.com/mlc-ai/web-llm | Apache-2.0 | WebGPU 本地 LLM |
| hnswlib-wasm | https://www.npmjs.com/package/hnswlib-wasm | Apache-2.0 | WASM HNSW |
| MiniSearch | https://github.com/lucaong/minisearch | MIT | 内存全文检索 |
| pdf.js | https://github.com/mozilla/pdf.js | Apache-2.0 | PDF 文本层/渲染 |
| Tesseract.js | https://github.com/naptha/tesseract.js | Apache-2.0 | 浏览器 OCR |
| Zod | https://zod.dev/ | MIT | 结构校验 |
| Dexie | https://dexie.org/ | Apache-2.0 | IndexedDB 封装 |
| Ink & Switch: Local-first software | https://www.inkandswitch.com/local-first/ | 文章 | 本地优先的七条理想 |
| Automerge | https://github.com/automerge/automerge | MIT | JSON CRDT |
| Yjs | https://github.com/yjs/yjs | MIT | 协作 CRDT |
| ElectricSQL | https://github.com/electric-sql/electric | Apache-2.0 | Postgres 同步 |
| PowerSync | https://www.powersync.com/ | 商业/开源混合，需核对 | SQLite 同步引擎 |
| Turso | https://turso.tech/ | 需核对 | SQLite 同步/边缘数据库 |
| Syncthing | https://syncthing.net/ | MPL-2.0 | 文件同步，可做零后端传输 |
| OpenAI Structured Outputs | https://platform.openai.com/docs/guides/structured-outputs | 文档 | 结构化输出能力参考 |

---

## 10. 方法与局限

- 资料来自公开 GitHub 仓库、官方文档与技术文章；未安装 Anki/Logseq/AppFlowy/Anytype 做 hands-on 对比，也未做用户访谈。
- star 数、`pushed_at` 只表示热度与近期活动，不代表质量、许可证合规或长期维护承诺；Logseq 主仓的 API 数据显示 `pushed_at=2023-11-25`，但官方已宣布 OG/DB 拆分，引用时需核对具体仓库。
- 体积为 npm `dist.unpackedSize` 或模型文件量级，不等于最终 gzip 后的包体；PDF/OCR 的实际耗时依赖设备、页面复杂度与语言包。
- 许可证只做工程判断，不构成法律意见；AGPL/GPL 代码复用、Anytype 的 source-available、Mochi 的闭源，都需要在引入前单独确认。
- 本文的“采纳/不采纳/待定”是建议，不是已批准的产品决策；涉及 schema、复习口径、导航调整的改动，仍按 [AGENTS.md](../../AGENTS.md) 的流程先评审再实施。