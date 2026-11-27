/**
 * 数据库 schema 与版本。
 *
 * 迁移规则（硬约束）：
 * 1. 只允许新增 `db.version(n+1)`，禁止修改已发布版本的 stores 定义。
 * 2. 每个新版本必须附带 `upgrade()` 或明确的“无需数据变换”注释。
 * 3. 不允许在升级中清空用户数据；破坏性迁移必须先导出备份。
 * 4. 任何 schema 变更同步更新 docs/data-model.md。
 */
import Dexie, { type Table, type Transaction } from 'dexie'
import type {
  Attempt,
  ChangeLogEntry,
  InboxItem,
  KnowledgeNode,
  Material,
  MetaRecord,
  Plan,
  Question,
  ReviewItem,
  ReviewLog,
  SettingRecord,
  StudySession,
  Subject,
  Task,
} from '@/types/domain'

export const DB_NAME = 'study-desk'
export const SCHEMA_VERSION = 3

/** v1 已发布 schema；迁移测试复用同一份定义，禁止修改内容。 */
export const SCHEMA_V1_STORES: Record<string, string> = {
  subjects: 'id, name, order, updatedAt, deletedAt',
  knowledgeNodes: 'id, subjectId, parentId, order, updatedAt, deletedAt',
  tasks: 'id, date, status, subjectId, priority, updatedAt, deletedAt, *knowledgeIds',
  studySessions: 'id, taskId, status, startedAt, endedAt, updatedAt, deletedAt',
  questions: 'id, subjectId, createdAt, updatedAt, deletedAt, *knowledgeIds',
  attempts: 'id, questionId, createdAt',
  reviewItems: 'id, targetId, dueDate, status, updatedAt',
  reviewLogs: 'id, reviewItemId, reviewedAt',
  materials: 'id, subjectId, createdAt, deletedAt',
  inboxItems: 'id, createdAt, processedAt',
  settings: 'key, updatedAt',
  syncMeta: 'key',
  changeLog: 'id, entity, entityId, changedAt, deviceId',
}

/** v2 已发布 schema：新增 plans；迁移测试复用。 */
export const SCHEMA_V2_STORES: Record<string, string> = {
  plans: 'id, importedAt, createdAt',
}

/** v3 首次启动写入的基线标记；表示此前的数据不补 changeLog 历史。 */
export const CHANGE_LOG_BASELINE_KEY = 'changeLog.baseline'

async function writeChangeLogBaseline(tx: Transaction): Promise<void> {
  const meta = tx.table<MetaRecord, string>('syncMeta')
  if (await meta.get(CHANGE_LOG_BASELINE_KEY)) return
  const now = Date.now()
  await meta.put({
    key: CHANGE_LOG_BASELINE_KEY,
    value: { schemaVersion: SCHEMA_VERSION, startedAt: now, backfilled: false },
    updatedAt: now,
  })
}

export class StudyDeskDatabase extends Dexie {
  subjects!: Table<Subject, string>
  knowledgeNodes!: Table<KnowledgeNode, string>
  tasks!: Table<Task, string>
  plans!: Table<Plan, string>
  studySessions!: Table<StudySession, string>
  questions!: Table<Question, string>
  attempts!: Table<Attempt, string>
  reviewItems!: Table<ReviewItem, string>
  reviewLogs!: Table<ReviewLog, string>
  materials!: Table<Material, string>
  inboxItems!: Table<InboxItem, string>
  settings!: Table<SettingRecord, string>
  syncMeta!: Table<MetaRecord, string>
  changeLog!: Table<ChangeLogEntry, string>

  constructor(name: string = DB_NAME) {
    super(name)

    // v1：首个 schema。
    this.version(1).stores(SCHEMA_V1_STORES)

    // v2：新增 plans，保存 Markdown 导入原文与任务映射。
    // 只新增 store，不需要数据变换；升级不会清空任何已有表。
    this.version(2).stores(SCHEMA_V2_STORES)

    // v3：changeLog 改为指针表（deviceId+seq / entity+entityId / changedAt）。
    // 只调整 changeLog 索引并写基线标记；不清库、不为已有数据补历史。
    this.version(3)
      .stores({
        changeLog: 'id, [deviceId+seq], [entity+entityId], changedAt',
      })
      .upgrade((tx) => writeChangeLogBaseline(tx))

    // 全新数据库不会触发 upgrade，用 populate 补写同一基线标记。
    this.on('populate', (tx) => writeChangeLogBaseline(tx))
  }
}

export const db = new StudyDeskDatabase()

/** 仅用于测试与“清空本地数据”：逐表清空，不删除数据库本身。 */
export async function clearAllTables(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map((table) => table.clear()))
  })
}
