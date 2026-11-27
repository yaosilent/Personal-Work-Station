# 双设备同步与冲突设计（M6 增量版）

> 状态：**基础版已实现**（v2 合并包、实体级对比、tombstone 删除优先、冲突逐项选择、单事务、幂等）；本文档描述下一步的 changeLog 增量合并。
> 目标：在不上后端、不依赖常开 PC 的前提下，让两台设备通过 `.studybox` 文件包安全合并。
> 最后更新：2026-11-26

## 1. 为什么不能直接合并快照

两份完整快照直接 `bulkPut` 会：

- 用旧数据覆盖新数据（无版本判断）。
- 让已删除记录「复活」。
- 重复追加型记录（Attempt、ReviewLog、StudySession）产生副本。
- 无法解释「为什么这条赢了」，用户不敢用。

因此基础版先做：**实体级对比 + tombstone + 冲突预览 + 单事务**；下一步再引入 **changeLog 增量**，降低整包比较开销。

## 2. 范围

做：

- 同一用户两台设备（手机 + PC）通过文件包双向合并。
- 可编辑实体（Subject/KnowledgeNode/Task/Question/ReviewItem/Plan）的冲突检测。
- 追加型实体（Attempt/ReviewLog/StudySession/ChangeLog）去重追加。
- 删除通过 tombstone 传播，避免复活。
- 合并前预览：新增/更新/冲突/跳过数量与明细。
- 合并失败事务回滚；重复导入幂等。

不做：

- 实时同步、自动后台同步、账号体系。
- 三方合并（base/ours/theirs）的复杂 diff。
- 字段级自动合并（如两人同时改标题和描述）。
- 服务端冲突解决。

## 3. 数据基础

已有表：

- `changeLog: { id, entity, entityId, action(create|update|delete), changedAt, deviceId, schemaVersion }`
- 通用 `updatedAt`、`deletedAt`。
- 稳定 ID；`deviceId` 存于 `syncMeta`。

需要补充（M6 实现时）：

1. 所有写路径在**同一事务**里追加 changeLog（repository 统一封装，禁止 UI 手写）。
2. `ChangeLogEntry` 增加可选 `payloadHash`/`version`（实体 `updatedAt` 即可作为轻量版本）。
3. 删除只写 `deletedAt` + changeLog(action=delete)，不物理删。
4. 为追加型实体提供自然唯一键：
   - Attempt：`questionId + createdAt + deviceId`（或客户端生成 ID 本身全局唯一）。
   - ReviewLog：`reviewItemId + reviewedAt + deviceId`。
   - StudySession：`id` 已全局唯一。
   - ChangeLog：`id` 已全局唯一。

> 当前 `createId` 含时间前缀+随机段，跨设备碰撞概率可忽略；但同一逻辑记录在两台设备各生成一次仍会重复（例如离线各记一次同一道题），这类只能靠业务键或人工处理。

## 4. 文件包格式（v2 提案）

```text
manifest.json
  format: study-desk-studybox
  formatVersion: 2
  schemaVersion
  exportedAt
  sourceDeviceId
  baseCheckpointId?     上次成功合并的检查点（可选）
  recordCounts
  checksum

snapshot.json           当前全量（用于首次/修复）
changes.json            自 baseCheckpoint 以来的变更（可选，缺省用 snapshot 推导）
tombstones.json         已删除实体清单（id/entity/deletedAt/deviceId）
attachments/            预留（图片等）
```

兼容：v1 包仍按「整体替换」导入；只有 `formatVersion >= 2` 才进入合并流程。

## 5. 合并算法（草案）

### 5.1 预处理

1. 校验包（同现有：格式/版本/表/数量/checksum）。
2. 读取本机数据到内存索引：`entity:id -> record`。
3. 读取包内 snapshot/changes/tombstones，构建同样索引。
4. 任何结构错误 → 终止，不写库。

### 5.2 按实体分类

对每个实体 ID：

| 本机 | 包内                        | 处理                                                     |
| ---- | --------------------------- | -------------------------------------------------------- |
| 无   | 有（未删除）                | 新增                                                     |
| 有   | 无                          | 保留本机                                                 |
| 有   | 有，`updatedAt` 相同        | 跳过（幂等）                                             |
| 有   | 有，仅一方 `deletedAt` 非空 | 删除优先（tombstone 赢），除非本机更新更晚且明确「恢复」 |
| 有   | 有，内容不同且都未删除      | **冲突**，进入人工选择                                   |
| 无   | 有（已删除）                | 记录 tombstone，不创建                                   |

### 5.3 追加型实体

- 按 ID 去重；ID 不存在则追加。
- 若业务要求「同一次作答只记一次」，再用自然键去重（需产品确认）。
- 追加型实体不参与「最后写入覆盖」。

### 5.4 冲突呈现

冲突项展示：

- 实体类型与标题（任务/知识点/题目）。
- 本机版本：`updatedAt`、关键字段摘要。
- 包版本：`updatedAt`、关键字段摘要。
- 选项：保留本机 / 采用包 / 跳过（保留本机并记录待办）。
- **不提供「全部采用对方」以外的静默默认**；默认必须是「跳过」。

### 5.5 提交

- 单事务：应用用户选择的新增/更新/删除 + 追加变更 + 写 tombstone + 更新 `lastSyncAt`/`baseCheckpointId`。
- 任一写入失败 → 回滚，提示「未做任何修改」。
- 成功后写一条 ChangeLog（action=merge）便于审计。

### 5.6 幂等

- 同一包重复导入：所有实体 `updatedAt` 相同 → 全部跳过；追加型按 ID 去重。
- 合并完成后记录包 checksum，可在 UI 提示「这个包已经合并过」。

## 6. 冲突判定细节

- 版本比较用 `updatedAt`（毫秒）；相同时间但内容不同视为冲突，避免「时间相同就覆盖」。
- `deletedAt` 非空优先于同版本更新；如果本机 `updatedAt` 明显更晚且 `deletedAt=null`，视为「恢复」，需用户确认。
- 父节点删除与子节点新增冲突：以父节点 tombstone 为准，子节点进入「孤立项」列表让用户处理，不静默挂到根。
- 任务与知识点多对多：按 ID 集合合并；删除的知识点从 `knowledgeIds` 移除，但保留任务。
- 计划 `Plan.taskIds` 只追加不覆盖；原始 Markdown 不合并（同 ID 才视为同一计划）。

## 7. UI 流程

```text
我的 → 导入合并
  → 选择 .studybox
  → 校验与统计（新增 X / 更新 Y / 冲突 Z / 跳过 W）
  → 冲突列表（逐项选择，可批量「全部保留本机」）
  → 确认合并（危险操作文案：会修改本机数据，但可回滚）
  → 成功摘要 + 建议立即导出新备份
```

## 8. 测试计划

- 单元：冲突分类、tombstone 优先、追加型去重、父删子孤、幂等。
- 集成：A 导出 → B 修改 → A 导入 → 冲突选择 → 两边数据符合预期。
- 故障：事务中途抛错 → 数据完全不变；损坏包 → 不写库。
- 性能：1 万任务/5 万 Attempt 下的内存索引与合并耗时（目标 < 2s，移动端可接受）。

## 9. 开放问题

1. 追加型记录的自然键是否需要产品定义「同一次作答」？
2. 冲突时是否允许字段级选择（标题保留本机、描述采用对方）？MVP 建议实体级。
3. 合并后的 `changeLog` 保留多久？是否需要压缩/检查点？
4. 附件（图片）是否进入 v2 包，还是只存引用？
5. 用户误点「全部采用对方」如何撤销？建议合并前自动生成本地快照，保留 1 份。
