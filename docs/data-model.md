# 数据模型

> 数据库：IndexedDB `study-desk`（Dexie 4）。本文件与 `src/db/db.ts` 必须同步更新。
> 当前 schema：**v4**；Dexie 对应的浏览器 IndexedDB version 为 `40`（Dexie 版本号 ×10）。

## 1. 通用约定

- 主键：字符串 ID，由 `createId(prefix)` 生成（时间前缀 + 随机段），跨设备稳定、可读。
- 时间：毫秒时间戳（`number`）；业务日期：本地 `YYYY-MM-DD` 字符串（`ISODate`）。
- 软删除：`deletedAt: number | null`；默认查询排除非空值。删除父级时同事务处理子级/关联。
- 所有实体有 `createdAt`、`updatedAt`、`deletedAt`（`Attempt`、`ReviewLog`、`SettingRecord`、`MetaRecord` 例外）。
- 排序：科目/知识点用 `order: number` 升序；任务按 `startTime` 再按创建时间；错题按 `createdAt` 倒序。

## 2. 实体

### 2.1 Subject 科目

| 字段                          | 类型        | 说明                                    |
| ----------------------------- | ----------- | --------------------------------------- |
| id                            | string      | 主键                                    |
| name                          | string      | 1–30 字，唯一性由业务校验（当前仅提示） |
| color                         | string      | `#RRGGBB`，仅视觉区分                   |
| description                   | string      | ≤200                                    |
| order                         | number      | 展示顺序                                |
| createdAt/updatedAt/deletedAt | number/null | 通用                                    |

索引：`id, name, order, updatedAt, deletedAt`。

### 2.2 KnowledgeNode 知识点

| 字段      | 类型                                                | 说明                  |
| --------- | --------------------------------------------------- | --------------------- |
| id        | string                                              | 主键                  |
| subjectId | string                                              | 所属科目              |
| parentId  | string \| null                                      | 父知识点；null 为顶层 |
| title     | string                                              | ≤80                   |
| summary   | string                                              | 简介                  |
| goal      | string                                              | 学习目标              |
| tags      | string[]                                            | ≤12                   |
| status    | `not_started`/`learning`/`consolidating`/`mastered` | 学习状态              |
| notes     | string                                              | 笔记                  |
| order     | number                                              | 同级排序              |
| level     | `chapter`/`section`/`legacy`                         | v4；小章节即学习单元  |
| source    | `manual`/`outline`/`ai`                              | v4；来源仅用于展示    |

索引：`id, subjectId, parentId, order, updatedAt, deletedAt`。
层级规则（v4 起）：
- 新建只允许两层：父级为 null → `chapter`；父级是大章节 → `section`；在小章节/`legacy` 下再建子级会被拒绝。
- `legacy` 只来自 v4 之前的三层及更深节点，层级只读；用户可显式「提升为小章节」，挂到最近的 `chapter` 祖先下，不迁移子孙。
- 编辑旧节点时若未改变父级，允许改标题/笔记；一旦改变父级必须走提升流程。

删除策略：删除父节点时递归软删除整棵子树（当前实现）；不做物理删除，避免任务/错题悬空引用。

### 2.3 Task 任务

| 字段             | 类型                              | 说明                          |
| ---------------- | --------------------------------- | ----------------------------- |
| id               | string                            | 主键                          |
| title            | string                            | ≤120                          |
| description      | string                            | ≤2000                         |
| subjectId        | string \| null                    | 可无科目                      |
| date             | `YYYY-MM-DD` \| null              | null 表示未安排               |
| startTime        | `HH:mm` \| null                   | 开始时间                      |
| estimatedMinutes | number \| null                    | 1–1440                        |
| priority         | `low`/`medium`/`high`             | 默认 medium                   |
| status           | `todo`/`doing`/`done`/`cancelled` | 状态                          |
| source           | `manual`/`markdown`/`ai`          | 来源                          |
| knowledgeIds     | string[]                          | 多对多；Dexie multiEntry 索引 |
| completedAt      | number \| null                    | 完成时间                      |
| completionNote   | string                            | 完成备注                      |

索引：`id, date, status, subjectId, priority, updatedAt, deletedAt, *knowledgeIds`。
规则：完成不等于提升掌握度；未完成过期任务不自动顺延。

### 2.4 Plan Markdown 导入快照

| 字段       | 类型     | 说明                    |
| ---------- | -------- | ----------------------- |
| id         | string   | 主键                    |
| title      | string   | 计划标题                |
| sourceName | string   | 文件名                  |
| rawText    | string   | 原始 Markdown（不可变） |
| importedAt | number   | 导入时间                |
| taskIds    | string[] | 本次生成的任务          |

索引：`id, importedAt, createdAt`。用于回溯与未来重新导入；当前 UI 只写不展示。

### 2.5 StudySession 专注会话

| 字段               | 类型                                       | 说明                                               |
| ------------------ | ------------------------------------------ | -------------------------------------------------- |
| id                 | string                                     | 主键                                               |
| taskId             | string \| null                             | 关联任务                                           |
| subjectId          | string \| null                             | 冗余，便于统计                                     |
| knowledgeIds       | string[]                                   | 冗余，便于统计                                     |
| status             | `running`/`paused`/`completed`/`abandoned` | 状态                                               |
| targetSeconds      | number                                     | 目标时长                                           |
| accumulatedSeconds | number                                     | 已结算秒数（不含当前运行区间）                     |
| startedAt          | number                                     | 首次开始                                           |
| lastResumedAt      | number \| null                             | 最近恢复时间                                       |
| pausedAt           | number \| null                             | 最近暂停时间                                       |
| endedAt            | number \| null                             | 结束时间                                           |
| elapsedSeconds     | number                                     | 结束时的实际秒数                                   |
| segments           | `{start,end}[]`（可选）                    | 每次运行区间，用于跨午夜按自然日切分；旧记录可缺省 |
| note               | string                                     | 备注                                               |

索引：`id, taskId, status, startedAt, endedAt, updatedAt, deletedAt`。
不变量：同一时刻最多一个 `running`/`paused` 会话；`elapsedSeconds` 只能由时间戳推导后写入；`segments` 只追加已结束的运行区间，暂停/结束时关闭当前区间。

### 2.6 Question 题目/错题

| 字段          | 类型           | 说明                          |
| ------------- | -------------- | ----------------------------- |
| id            | string         | 主键                          |
| subjectId     | string \| null | 科目                          |
| knowledgeIds  | string[]       | 关联知识点                    |
| content       | string         | 题干                          |
| userAnswer    | string         | 我的答案                      |
| correctAnswer | string         | 正确答案                      |
| explanation   | string         | 解析/错因                     |
| errorType     | 6 类枚举       | 概念/原理/实现/审题/计算/其他 |
| source        | string         | 来源（手动/试卷等）           |
| imageIds      | string[]       | 预留图片                      |

索引：`id, subjectId, createdAt, updatedAt, deletedAt, *knowledgeIds`。

### 2.7 Attempt 作答

| 字段            | 类型            | 说明            |
| --------------- | --------------- | --------------- |
| id              | string          | 主键            |
| questionId      | string          | 所属题目        |
| answer          | string          | 本次作答        |
| isCorrect       | boolean \| null | null 表示未判定 |
| durationSeconds | number \| null  | 用时            |
| createdAt       | number          | 作答时间        |

索引：`id, questionId, createdAt`。只追加，不覆盖；`createQuestion` 会写入一条 `isCorrect:false` 的首答记录。

### 2.8 ReviewItem 复习项

| 字段           | 类型                         | 说明     |
| -------------- | ---------------------------- | -------- |
| id             | string                       | 主键     |
| targetType     | `knowledge`/`question`       | 复习对象 |
| targetId       | string                       | 对象 ID  |
| dueDate        | `YYYY-MM-DD`                 | 到期日   |
| intervalDays   | number                       | 当前间隔 |
| lastReviewedAt | number \| null               | 最近复习 |
| status         | `pending`/`done`/`suspended` | 状态     |

索引：`id, targetId, dueDate, status, updatedAt`。
规则：困难 → 1 天；一般 → `interval × 2`（上限 60）；容易 → `interval × 3`（上限 60）。`done` 当前未使用，复习后仍保持 `pending` 并推进到期日。
每日队列是只读派生视图：按 `dueDate` 排序后最多返回 20 条；`total` 保留真实到期数，不写回任何表。

### 2.9 ReviewLog 复习记录

`id, reviewItemId, result(hard/ok/easy), reviewedAt, note`；索引 `id, reviewItemId, reviewedAt`。

### 2.10 其他表

| 表             | 字段                                                        | 状态                                                                                     |
| -------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Material       | `subjectId,title,kind(note/image/pdf/link),text,url` + 通用 | 预留，UI 未接入；当前没有写入路径                                                        |
| InboxItem      | `text,category,subjectId,knowledgeId,createdAt,processedAt` | 预留，UI 未接入                                                                          |
| SettingRecord  | `key,value,updatedAt`                                       | 已用：默认专注时长、上次备份时间、AI provider/baseUrl/model（不含 Key）                  |
| MetaRecord     | `key,value,updatedAt`                                       | 已用：`deviceId`、`deviceSeq`、`changeLog.baseline`、`sync.lastMergedAt/Device/Checksum`、`sync.baseChecksum`、`sync.baselineDirty`、`sync.peers`、`sync.lastMergedSeq` |
| ChangeLogEntry | 见 2.11                                                     | 已用：所有业务写入在同一事务追加指针                                                     |

### 2.11 ChangeLogEntry 变更指针（v3）

| 字段          | 类型                       | 说明                                        |
| ------------- | -------------------------- | ------------------------------------------- |
| id            | string                     | 主键                                        |
| deviceId      | string                     | 写入设备；与 `syncMeta.deviceId` 一致       |
| seq           | number                     | 同设备内单调递增；事务内由 `deviceSeq` 分配 |
| entity        | string                     | 表名（subjects/knowledgeNodes/tasks/...）   |
| entityId      | string                     | 实体主键；settings 用设置 key               |
| op            | `create`/`update`/`delete` | 变更类型；软删除记 `delete`                 |
| changedAt     | number                     | 毫秒时间戳                                  |
| schemaVersion | number                     | 写入时的 schema 版本（当前 4）              |

索引：`id, [deviceId+seq], [entity+entityId], changedAt`。

约定：

- **只存指针**，不复制实体 payload；同步时按 `entity + entityId` 读取当前版本。
- 每次业务写入必须在**同一事务**内调用 `appendChange(tx, ...)`；事务回滚时指针一并回滚。
- 多表流程按实体逐个记录（例如删除科目会记录科目 delete、知识点 delete、受影响任务 update）。
- `syncMeta.deviceSeq` 只在事务内自增，禁止 UI 直接改。
- v3 首次启动写 `syncMeta['changeLog.baseline'] = { schemaVersion: 3, startedAt, backfilled: false }`；v4 沿用该标记（不重写、不补历史），新库 populate 时记录当前版本。
  已有数据**不补历史**，第一次导出仍是完整快照。
- 追加型表 `attempts`、`reviewLogs` 现在也写 create 指针（`createQuestion` 的首答、`addAttempt`、`recordReview`）；
  应用时仍按 ID 去重追加，不参与内容冲突。`inboxItems` 暂无写入路径，仍只靠快照传播。
- 增量同步状态（阶段 2B）：
  - `sync.baseChecksum`：两台设备认可的公共基线校验和；
  - `sync.baselineDirty`：恢复/示例重置/清空/合并后清理悬空引用等非指针写入置为 `true`，下次导出强制 snapshot；
  - `sync.peers = { [deviceId]: { exportedSeq } }`：按对端记录已导出的本机 seq；
  - `sync.lastMergedSeq = { [deviceId]: seq }`：已应用的对端 seq，用于幂等与缺口检测。

### 2.12 派生统计视图（阶段 4，无新表）

阶段 4 不新增表，也不改已发布 schema；以下均为只读查询：

| 视图                      | 数据来源                                                     | 规则                                                                 |
| ------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------- |
| `getKnowledgeEvidence`    | questions(*knowledgeIds) + attempts + reviewItems            | 只算已判定作答；无关联题目或无已判定作答返回 `null`；最近 5 次按时间倒序 |
| `getTaskCompletionSummary`| tasks(date 区间)                                             | 排除已取消；按任务 date 归属；无任务时 `rate=null`，不显示 0%         |
| `getAttemptSummary`       | attempts(createdAt 区间) + questions                         | 只算已判定且题目未删除的作答；未判定不计入                           |
| `getFocusSummary`         | studySessions(completed)                                     | 只算真实会话；按 `segments` 与自然日交集切分，跨午夜不整段计入一天     |
| `getKnowledgeBreakdown`   | knowledgeNodes                                               | 当前快照，不随 7/30 天区间变化                                        |
| `listDueReviewQueue`      | reviewItems                                                  | 每日最多 20 条；`total` 为真实到期数                                 |

完成率、专注时长、测试正确率三者互不推导；知识点证据不使用学习时长估算。

### 2.13 MasteryAssessment 掌握度评估（v4，只追加）

| 字段       | 类型                                                              | 说明                                   |
| ---------- | ----------------------------------------------------------------- | -------------------------------------- |
| id         | string                                                            | 主键                                   |
| knowledgeId| string                                                            | 关联知识点                             |
| fromStatus | `not_started`/`learning`/`consolidating`/`mastered`               | 变更前档位                             |
| toStatus   | 同上                                                              | 变更后档位                             |
| source     | `manual`/`ai-confirmed`/`evidence`                                | 来源，必需且不可改                     |
| rationale  | string                                                            | 用户确认的依据或 AI 建议理由（≤800）   |
| evidence   | 证据快照 \| null                                                  | attempts/correct/correctRate/错题数/最近作答 |
| ai         | `{isMock, model, confidence}` \| null                             | AI 参与的模型与置信度                  |
| createdAt  | number                                                            | 追加时间                               |

索引：`id, knowledgeId, createdAt, [knowledgeId+createdAt]`。

硬约束：
- 只追加，不更新、不软删；档位变更必须与评估记录同事务写入。
- 证据不足时不得生成评估（`getMasteryEvidence` 全 0 即拒绝 AI 评估）。
- `ai.isMock=true` 的记录必须保留标记，不能伪装成真实模型结论。

## 3. 关系

```text
Subject 1 ── N KnowledgeNode（parentId 自关联形成树）
Subject 1 ── N Task
Task N ── M KnowledgeNode（tasks.knowledgeIds multiEntry）
Task 1 ── N StudySession
Question N ── M KnowledgeNode
Question 1 ── N Attempt
ReviewItem N ── 1 Question | KnowledgeNode（targetType + targetId）
ReviewItem 1 ── N ReviewLog
Plan 1 ── N Task（taskIds 快照）
```

没有独立 `TaskKnowledgeLink` 表：多对多用 `tasks.knowledgeIds` 数组 + Dexie `*knowledgeIds` 索引表达。如果未来需要关联元数据（权重、创建时间），再迁移到独立关系表。

## 4. 索引与查询

| 查询         | 实现                                                                          |
| ------------ | ----------------------------------------------------------------------------- |
| 今日任务     | `tasks.where('date').equals(today)` + 过滤软删/取消                           |
| 待重新安排   | `tasks.where('date').below(today)` + 过滤 done/cancelled                      |
| 待复习       | `reviewItems.orderBy('dueDate')` + `dueDate <= today` + pending               |
| 今日会话     | `studySessions.where('startedAt').between(...)` 后按 `endedAt` 过滤           |
| 知识点任务数 | `tasks.where('knowledgeIds').equals(id)`（multiEntry）                        |
| 科目时间分配 | 近 7 天 completed sessions，按 `subjectId` 聚合                               |
| 设备变更序列 | `changeLog.where('[deviceId+seq]').between([deviceId, from], [deviceId, to])` |
| 实体变更轨迹 | `changeLog.where('[entity+entityId]').equals([entity, id])`                   |
| 掌握度证据   | `questions`(knowledgeIds 命中) → `attempts`；只算真实作答，空则返回 0 快照    |
| 评估历史     | `masteryAssessments.where('knowledgeId')` 后按 `createdAt` 倒序取前 N 条      |

## 5. 迁移历史

| schema | 变更                                                                                                                                            | 数据变换                     |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| v1     | 13 张表：subjects/knowledgeNodes/tasks/studySessions/questions/attempts/reviewItems/reviewLogs/materials/inboxItems/settings/syncMeta/changeLog | 初始                         |
| v2     | 新增 `plans`（`id, importedAt, createdAt`）                                                                                                     | 无；不清库                   |
| v3     | `changeLog` 改为指针表（`id, [deviceId+seq], [entity+entityId], changedAt`）；写 `changeLog.baseline` 基线标记                                  | 无数据变换；不清库、不补历史 |
| v4     | 新增 `masteryAssessments`（`id, knowledgeId, createdAt, [knowledgeId+createdAt]`）；`knowledgeNodes` 增 `level`/`source`（不建索引）            | 升级时按 parentId 链回填 depth 0/1/≥2 → `chapter`/`section`/`legacy`；可重复执行、不清库、不自动提升 |

迁移规则：

1. 只追加 `db.version(n+1)`，禁止修改已发布版本的 stores。
2. 每次升级写注释说明「是否有数据变换」；有则写 `upgrade()`，且必须可重复执行/失败回滚。
3. 升级不得清空用户数据；破坏性变更先提示导出备份。
4. 同步更新本文件与 `SCHEMA_VERSION`。

## 6. 备份格式

`.studybox` = ZIP：

```text
manifest.json  格式/版本/schema/exportedAt/sourceDeviceId/recordCounts/checksum
data.json      { 表名: 行数组 }
README.txt     人读说明
```

`formatVersion=1` 是完整备份，只允许整体恢复；`formatVersion=2` 是旧版合并包（仍可读取，按实体级完整对比）；`formatVersion=3` 是增量/快照合并包：

```text
manifest.json  格式/版本/schema/exportedAt/sourceDeviceId/recordCounts/checksum
               mode(incremental|snapshot)/baseSnapshotChecksum/snapshotChecksum
               changesFromSeq/changesToSeq/changeCount/ackSeq
data.json      { records: { 实体: { id: 当前行 } }, tombstones: { 实体: [id] } }
               records 不含 tombstone 行；删除时间以 changes 条目的 changedAt 为准
changes.json   { entries: ChangeLogEntry[] }
README.txt     人读说明
```

校验顺序：ZIP 可解 → JSON 可解析 → format/formatVersion → schemaVersion ≤ 当前 → 表名/记录数 → checksum（v3 覆盖 data.json + changes.json）。v3 只接受可同步表，`changeLog`/`syncMeta` 不得出现在 records 中。任一失败不写库。SHA-256 优先用 `crypto.subtle`，不可用时用 `src/utils/sha256.ts` 纯 JS 实现，算法不降级；FNV 仅兼容旧包。

恢复：单事务 `clear()` 所有表 → `bulkPut()` → 恢复本机 `deviceId` → 标记同步基线失效（下次导出强制 snapshot）。失败整体回滚。**不是合并**。合并走 `buildMergePreview` / `applyMerge`，支持 v2 完整对比与 v3 增量/回退。

## 7. 数据安全要点

- 备份文件包含全部笔记与题目，等同隐私数据；不要上传到公共位置。
- 浏览器可能回收存储；「我的」提供 `navigator.storage.persist()` 与导出提醒。
- 导入文件限制 100 MB；解析失败给中文错误，不抛原始异常。
- 日志/错误提示不打印笔记、题目、答案全文。
