# 双设备同步与冲突设计（v3 增量合并）

> 状态：**阶段 2B 已实现**（v3 增量合并包、基线校验、seq 缺口回退、tombstone、幂等、单事务回滚、v1/v2 兼容）。
> 目标：在不上后端、不依赖常开 PC 的前提下，让两台设备通过 `.studybox` 文件包只交换上次之后的变化。
> 最后更新：2026-11-27

## 1. 为什么用 changeLog 增量

整包快照直接合并会：

- 用旧数据覆盖新数据（无版本判断）；
- 让已删除记录「复活」；
- 重复追加型记录（Attempt、ReviewLog、StudySession）产生副本；
- 数据量越大，逐表对比越慢。

因此 v2 先做「实体级完整对比」，2A 再让所有业务写入在同一事务里追加 `changeLog` 指针，2B 用指针导出增量；完整快照始终保留为降级路径。

## 2. 范围

做：

- 同一用户两台设备（手机 + PC）通过文件包双向合并。
- 可编辑实体（Subject/KnowledgeNode/Task/Question/ReviewItem/Plan/Material/Setting）的增量应用与冲突检测。
- 追加型实体（Attempt/ReviewLog/StudySession/InboxItem/MasteryAssessment）按 ID 去重追加。
- 删除通过 tombstone 传播，避免复活。
- 合并前预览：新增/删除/冲突/追加/跳过；增量时显示「本次只需应用 N 条变更」。
- 合并失败事务回滚；重复导入幂等。
- v1 整体恢复、v2 旧合并包仍可读取；旧 schema 包缺少新表时按空表处理。

不做：

- 实时同步、自动后台同步、账号体系。
- 三方合并的字段级 diff；冲突仍是实体级人工选择。
- 服务端冲突解决。
- changeLog 裁剪/压缩（本次不定口径）。

## 3. 数据基础

- `changeLog: { id, deviceId, seq, entity, entityId, op(create|update|delete), changedAt, schemaVersion }`
- 索引：`[deviceId+seq]`、`[entity+entityId]`、`changedAt`。
- 所有业务写入在同一事务调用 `appendChange`；`seq` 由 `syncMeta.deviceSeq` 事务内自增。
- `attempts` / `reviewLogs` 也写 create 指针（首答、每次作答、每次复习记录），应用时仍按 ID 去重追加。
- `inboxItems` 暂无写入路径，只随快照传播。

## 4. 包格式 v3

```text
manifest.json
  format: study-desk-studybox
  formatVersion: 3
  appVersion / schemaVersion / exportedAt / sourceDeviceId
  mode: 'incremental' | 'snapshot'
  baseSnapshotChecksum  导出方认为导入方当前应处的公共基线
  snapshotChecksum      导出方应用完本次变化后的完整状态校验和
  changesFromSeq / changesToSeq / changeCount
  ackSeq                导出方已应用到的对方 seq（用于推进对方游标）
  recordCounts / checksum

data.json
  records:    { [entity]: { [id]: record } }   仅活记录，不含 tombstone 行
  tombstones: { [entity]: string[] }           删除清单

changes.json
  entries: ChangeLogEntry[]
```

`checksum` 覆盖 `data.json` 与 `changes.json` 的规范化文本（`<data>\n<changes>`），任一字节变化都会拒绝导入。

### 4.1 模式选择

导出时满足以下全部条件才走 `incremental`：

1. `sync.lastMergedDevice` 已知，且 `sync.baseChecksum` 非空；
2. `sync.baselineDirty` 为 false；
3. 自 `sync.peers[target].exportedSeq` 之后的变化连续（seq 无缺口）；
4. 变化条数 ≤ 5000。

否则自动改发 `snapshot`（完整活记录 + 全部 tombstone）。增量包里 `records` 只包含 changes 指向的当前版本。

## 5. 基线校验和

- 覆盖表：除 `changeLog`、`syncMeta` 外的全部可同步表；`settings` 只保留 `preferences.defaultFocusMinutes` 与 `ai.memory`，备份时间/AI provider 配置等设备本地设置不参与。
- 规范化：实体名排序、记录按主键排序、对象键排序后 `JSON.stringify`，再做 SHA-256；避免 IndexedDB/JSON 键顺序造成假不一致。
- 导入方把包里的 `baseSnapshotChecksum` 与本机 `sync.baseChecksum` 比较；相等才信任增量。

## 6. 导入流程

### 6.1 预处理

1. 校验 ZIP / JSON / formatVersion / schemaVersion / 表名 / 记录数 / checksum。
2. 校验 changes 条目结构与表名；`changeLog`、`syncMeta` 不允许出现在数据里。
3. 任何结构错误 → 终止，不写库。

### 6.2 增量路径（快速应用）

条件：`mode=incremental`、基线一致、seq 连续。

- 以 `sync.lastMergedSeq[source]` 过滤已应用的条目；重复导入同一包时 `changesToSeq <= lastMerged`，直接 0 变更。
- 只读取 changes 指向的 ID：
  - 本机无记录 → 新增；
  - 本机已删除 → 跳过（不复活）；
  - 内容相同 → 跳过；
  - 内容不同：本机自上次向该对端导出后（`sync.peers[source].exportedSeq`）改过这条 → **冲突**，默认跳过；否则直接采用对方版本。
- tombstone：本机有活记录则软删除，`deletedAt` 取 change 条目的 `changedAt`；删除优先，即使本机也改过。
- 追加型实体只按 ID 去重追加，不产生冲突。
- 应用后：写 `sync.lastMergedSeq[source]=changesToSeq`，`sync.baseChecksum=snapshotChecksum`，并按 `ackSeq` 推进本机对 source 的导出游标。

### 6.3 回退路径（完整对比）

触发：基线不一致、seq 缺口、或包本身是 `snapshot`。

- 复用 v2 的实体级完整对比逻辑（新增/删除/冲突/追加），UI 提示「基线不一致，已切换完整对比」。
- 冲突仍走 `SyncMergeDialog`，默认「跳过」（保留本机），可逐项选择。
- 删除优先，避免 tombstone 复活。
- 应用后写 sync 元数据；若本次有清理悬空引用等**不经过 changeLog** 的写入，标记基线失效并清空导出窗口，下次导出强制 snapshot。

### 6.4 回滚与幂等

- 所有写入在一个 Dexie 事务中；任一步失败整体回滚。
- 成功后写 `sync.lastMergedAt/Device/Checksum`。
- 同一包再次导入：增量按 seq 直接 0 变更；快照按内容对比全部跳过。

## 7. 基线失效（非指针写入）

以下路径不经过 `changeLog`，统一调用 `invalidateSyncBaselineInTx`：置 `sync.baselineDirty=true`、清空 `sync.peers`、清空 `sync.baseChecksum`，使下次导出强制 snapshot：

- `restoreStudyBox`（v1 整体恢复）；
- `seedDemoData` / `resetToDemoData`；
- `clearAllUserData`；
- 合并后 `cleanupDanglingRelations` 实际改写了行（例如删除科目后清理任务引用）。

普通 v3 合并写入的是对端已有记录，基线可用发送方的 `snapshotChecksum` 对齐，不会无条件触发 snapshot；只有真正产生本地新内容且无指针的路径才失效。

## 8. 追加型实体与「不漏」

- `Attempt` / `ReviewLog` 现在有 create 指针；导出时按 ID 读取当前行。
- `MasteryAssessment`（v4）只追加、不更新、不删除；create 指针 + 按 ID 去重，冲突不存在。
- `StudySession` / `InboxItem` 没有删除语义，按 ID 去重追加；运行中的会话不参与合并。
- 旧包（schemaVersion < 当前）缺少 v4 新表时按空表处理；导入后按 parentId 链补齐 `level/source`，结果两端一致。
- 合并旧包时若补了 `level/source`，强制失效基线，下一次导出走快照，避免两端字段不一致。
- 软删除只写 `deletedAt` + changeLog(delete)，不物理删。
- 删除后的行不进入 `records`，只进入 `tombstones`；导入方按 change 条目的 `changedAt` 写 `deletedAt`。
- 已有历史数据（v3 基线之前）没有指针：第一次同步走快照；之后的新写入都有指针。

## 9. UI 与日志

- 导入预览顶部：
  - 增量：「本次只需应用 N 条变更」；
  - 回退：「基线不一致，已切换完整对比」/「seq 缺口，已切换完整对比」/「这是完整快照包，已切换完整对比」，并显示冲突数。
- 控制台明确输出路径：`[sync] 导出 v3 合并包：增量/完整快照…`、`[sync] 导入路径：增量应用 N 条变更` / `…已切换完整对比`。
- 应用失败提示「合并失败，本地数据未被改动」。

## 10. 已知限制

1. `lastExportedSeq` 按对端 deviceId 记录；未同步过的新设备第一次只能收到快照。
2. 包丢失即丢失该批变化；如有疑虑，直接再导出一次完整快照。
3. changeLog 本次不裁剪；长期使用需要后续定义保留窗口。
4. 冲突跳过后两边内容仍不同，下一次增量会再次呈现冲突，直到人工选择。
5. 运行中会话不跨设备合并，结束后才追加。

## 11. 测试

`src/services/sync-v3.test.ts`（8）：

- 两台设备改不同实体 → 只传变化并增量应用；反向同样增量。
- 两边改同一实体 → 冲突默认保留本机；选择「采用对方」后覆盖。
- 删除后另一台修改 → tombstone 不复活；重复导入 0 变更。
- seq 缺口 → 自动切回完整对比并提示原因。
- 同一增量包导入两次 → 第二次 0 变更。
- 1000 条变更增量导出/应用不阻塞。
- 示例重置后强制导出完整快照。
- v3 包篡改 → 整包拒绝；v2 包仍按完整对比读取。

v1/v2 读取与恢复由 `src/services/studybox.test.ts`、`src/services/sync.test.ts` 覆盖。