/**
 * 数据库 schema 与版本。
 *
 * 迁移规则（硬约束）：
 * 1. 只允许新增 `db.version(n+1)`，禁止修改已发布版本的 stores 定义。
 * 2. 每个新版本必须附带 `upgrade()` 或明确的“无需数据变换”注释。
 * 3. 不允许在升级中清空用户数据；破坏性迁移必须先导出备份。
 * 4. 任何 schema 变更同步更新 docs/data-model.md。
 */
import Dexie, { type Table } from 'dexie'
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
export const SCHEMA_VERSION = 2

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

  constructor() {
    super(DB_NAME)

    // v1：首个 schema。
    this.version(1).stores({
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
    })

    // v2：新增 plans，保存 Markdown 导入原文与任务映射。
    // 只新增 store，不需要数据变换；升级不会清空任何已有表。
    this.version(2).stores({
      plans: 'id, importedAt, createdAt',
    })
  }
}

export const db = new StudyDeskDatabase()

/** 仅用于测试与“清空本地数据”：逐表清空，不删除数据库本身。 */
export async function clearAllTables(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map((table) => table.clear()))
  })
}
