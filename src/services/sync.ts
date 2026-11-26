import { db } from '@/db/db'
import { getMeta, setMeta } from '@/db/repositories/meta'
import type { BaseRecord } from '@/types/domain'
import { AppError } from '@/utils/errors'
import type { StudyBoxBundle } from '@/services/studybox'

/**
 * M6 的 MVP：用两份完整快照做实体级合并。
 * - 可编辑实体内容不同 -> 冲突，默认跳过，必须由用户逐项选择；
 * - 任一方软删除 -> 删除优先，避免 tombstone 复活；
 * - 追加型实体按 ID 去重；
 * - 合并写入单事务，失败整体回滚。
 *
 * 尚未使用 changeLog 做增量；当前通过 updatedAt + 内容比较判断。
 */

export const EDITABLE_ENTITIES = [
  'subjects',
  'knowledgeNodes',
  'tasks',
  'questions',
  'reviewItems',
  'plans',
  'materials',
] as const

export const APPEND_ONLY_ENTITIES = [
  'attempts',
  'reviewLogs',
  'studySessions',
  'inboxItems',
  'changeLog',
] as const

export type EditableEntity = (typeof EDITABLE_ENTITIES)[number]
export type AppendEntity = (typeof APPEND_ONLY_ENTITIES)[number]
export type SyncEntity = EditableEntity | AppendEntity
export type ConflictChoice = 'local' | 'remote' | 'skip'

export interface MergeRecord {
  entity: SyncEntity
  id: string
  label: string
  record: Record<string, unknown>
}

export interface MergeConflict extends MergeRecord {
  localUpdatedAt: number
  remoteUpdatedAt: number
  localSummary: string
  remoteSummary: string
}

export interface MergePreview {
  sourceDeviceId: string
  exportedAt: string
  checksum: string
  adds: MergeRecord[]
  deletes: MergeRecord[]
  conflicts: MergeConflict[]
  appends: MergeRecord[]
  skipped: number
  alreadyMerged: boolean
}

export interface MergeResult {
  added: number
  deleted: number
  appended: number
  keptLocal: number
  tookRemote: number
}

const TABLE_LABELS: Record<SyncEntity, string> = {
  subjects: '科目',
  knowledgeNodes: '知识点',
  tasks: '任务',
  questions: '错题',
  reviewItems: '复习项',
  plans: '计划',
  materials: '资料',
  attempts: '作答',
  reviewLogs: '复习记录',
  studySessions: '专注记录',
  inboxItems: '收集箱',
  changeLog: '变更日志',
}

function isRecord(value: unknown): value is BaseRecord {
  return Boolean(value) && typeof value === 'object' && typeof (value as BaseRecord).id === 'string'
}

function rowsOf(data: Record<string, unknown[]>, entity: SyncEntity): BaseRecord[] {
  const rows = data[entity]
  return Array.isArray(rows) ? rows.filter(isRecord) : []
}

function recordLabel(entity: SyncEntity, record: Record<string, unknown>): string {
  const text = [record.title, record.name, record.content].find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  )
  if (text) return text.trim().slice(0, 60)
  const date = typeof record.dueDate === 'string' ? record.dueDate : ''
  return `${TABLE_LABELS[entity]} ${date || String(record.id).slice(0, 8)}`
}

function summaryOf(entity: SyncEntity, record: BaseRecord): string {
  const updated = new Date(record.updatedAt).toLocaleString('zh-CN', { hour12: false })
  return `${TABLE_LABELS[entity]} · 更新于 ${updated} · ${recordLabel(entity, record as unknown as Record<string, unknown>)}`
}

function sameRecord(a: BaseRecord, b: BaseRecord): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
}

/** 比较内容而不是对象键顺序，避免 IndexedDB 与 JSON 反序列化顺序不同造成假冲突。 */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonical(item)]),
    )
  }
  return value
}

function conflictKey(entity: SyncEntity, id: string): string {
  return `${entity}:${id}`
}

export async function buildMergePreview(bundle: StudyBoxBundle): Promise<MergePreview> {
  if (bundle.manifest.formatVersion !== 2) {
    throw new AppError('这是完整备份包，只能用“导入恢复”整体替换；合并请使用合并包')
  }

  const localData: Record<string, BaseRecord[]> = {}
  for (const table of db.tables) {
    localData[table.name] = (await table.toArray()) as BaseRecord[]
  }

  const adds: MergeRecord[] = []
  const deletes: MergeRecord[] = []
  const conflicts: MergeConflict[] = []
  const appends: MergeRecord[] = []
  let skipped = 0

  for (const entity of EDITABLE_ENTITIES) {
    const local = new Map(localData[entity]?.map((record) => [record.id, record]) ?? [])
    for (const remote of rowsOf(bundle.data, entity)) {
      const mine = local.get(remote.id)
      if (remote.deletedAt !== null) {
        if (!mine) {
          skipped += 1
        } else if (mine.deletedAt === null) {
          deletes.push({
            entity,
            id: remote.id,
            label: recordLabel(entity, remote as unknown as Record<string, unknown>),
            record: remote as unknown as Record<string, unknown>,
          })
        } else {
          skipped += 1
        }
        continue
      }
      if (!mine) {
        adds.push({
          entity,
          id: remote.id,
          label: recordLabel(entity, remote as unknown as Record<string, unknown>),
          record: remote as unknown as Record<string, unknown>,
        })
        continue
      }
      if (mine.deletedAt !== null) {
        // 本机 tombstone 不因对方还留着旧记录而复活。
        skipped += 1
        continue
      }
      if (sameRecord(mine, remote)) {
        skipped += 1
        continue
      }
      conflicts.push({
        entity,
        id: remote.id,
        label: recordLabel(entity, remote as unknown as Record<string, unknown>),
        record: remote as unknown as Record<string, unknown>,
        localUpdatedAt: mine.updatedAt,
        remoteUpdatedAt: remote.updatedAt,
        localSummary: summaryOf(entity, mine),
        remoteSummary: summaryOf(entity, remote),
      })
    }
  }

  for (const entity of APPEND_ONLY_ENTITIES) {
    const localIds = new Set((localData[entity] ?? []).map((record) => record.id))
    for (const remote of rowsOf(bundle.data, entity)) {
      if (localIds.has(remote.id)) continue
      if (
        entity === 'studySessions' &&
        'status' in remote &&
        remote.status !== 'completed' &&
        remote.status !== 'abandoned'
      ) {
        // 另一台设备残留的运行中会话不应阻塞本机；结束后的记录才追加。
        continue
      }
      appends.push({
        entity,
        id: remote.id,
        label: recordLabel(entity, remote as unknown as Record<string, unknown>),
        record: remote as unknown as Record<string, unknown>,
      })
    }
  }

  const lastChecksum = await getMeta<string>('sync.lastMergedChecksum', '')
  return {
    sourceDeviceId: bundle.manifest.sourceDeviceId,
    exportedAt: bundle.manifest.exportedAt,
    checksum: bundle.manifest.checksum.value,
    adds,
    deletes,
    conflicts,
    appends,
    skipped,
    alreadyMerged: lastChecksum === bundle.manifest.checksum.value,
  }
}

export async function applyMerge(
  preview: MergePreview,
  choices: Record<string, ConflictChoice>,
): Promise<MergeResult> {
  const result: MergeResult = {
    added: 0,
    deleted: 0,
    appended: 0,
    keptLocal: 0,
    tookRemote: 0,
  }
  const now = Date.now()

  await db.transaction('rw', db.tables, async () => {
    for (const item of preview.adds) {
      await db.table(item.entity).put(item.record as never)
      result.added += 1
    }

    for (const item of preview.appends) {
      await db.table(item.entity).put(item.record as never)
      result.appended += 1
    }

    for (const item of preview.deletes) {
      await db
        .table(item.entity)
        .put({ ...(item.record as object), deletedAt: now, updatedAt: now } as never)
      result.deleted += 1
    }

    for (const conflict of preview.conflicts) {
      const choice = choices[conflictKey(conflict.entity, conflict.id)] ?? 'skip'
      if (choice === 'remote') {
        await db.table(conflict.entity).put(conflict.record as never)
        result.tookRemote += 1
      } else if (choice === 'local') {
        result.keptLocal += 1
      }
    }

    await cleanupDanglingRelations(now)
    await setMeta('sync.lastMergedAt', now)
    await setMeta('sync.lastMergedDevice', preview.sourceDeviceId)
    await setMeta('sync.lastMergedChecksum', preview.checksum)
  })

  return result
}

/** 合并后修正失效的科目/知识点引用，避免任务指向已删除的节点。 */
async function cleanupDanglingRelations(now: number): Promise<void> {
  const [subjects, nodes, tasks, questions] = await Promise.all([
    db.subjects.toArray(),
    db.knowledgeNodes.toArray(),
    db.tasks.toArray(),
    db.questions.toArray(),
  ])
  const activeSubjectIds = new Set(
    subjects.filter((row) => row.deletedAt === null).map((row) => row.id),
  )
  const nodeById = new Map(nodes.map((node) => [node.id, node]))

  // 科目被删、父节点被删或父链断裂时，整个子树都应失效，避免留下指向不存在父级的活节点。
  const isNodeReachable = (node: (typeof nodes)[number]): boolean => {
    if (node.deletedAt !== null || !activeSubjectIds.has(node.subjectId)) return false
    const seen = new Set<string>([node.id])
    let parentId = node.parentId
    while (parentId) {
      if (seen.has(parentId)) return false
      seen.add(parentId)
      const parent = nodeById.get(parentId)
      if (!parent || parent.deletedAt !== null) return false
      parentId = parent.parentId
    }
    return true
  }

  const orphanNodes = nodes.filter((node) => node.deletedAt === null && !isNodeReachable(node))
  if (orphanNodes.length > 0) {
    await db.knowledgeNodes.bulkPut(
      orphanNodes.map((node) => ({ ...node, deletedAt: now, updatedAt: now })),
    )
  }
  const activeNodeIds = new Set(
    nodes.filter((node) => node.deletedAt === null && isNodeReachable(node)).map((node) => node.id),
  )

  const nextTasks = tasks
    .filter((task) => task.deletedAt === null)
    .map((task) => {
      const subjectId =
        task.subjectId && activeSubjectIds.has(task.subjectId) ? task.subjectId : null
      const knowledgeIds = task.knowledgeIds.filter((id) => activeNodeIds.has(id))
      if (subjectId === task.subjectId && knowledgeIds.length === task.knowledgeIds.length) {
        return null
      }
      return { ...task, subjectId, knowledgeIds, updatedAt: now }
    })
    .filter((task): task is NonNullable<typeof task> => task !== null)
  if (nextTasks.length > 0) await db.tasks.bulkPut(nextTasks)

  const nextQuestions = questions
    .filter((question) => question.deletedAt === null)
    .map((question) => {
      const subjectId =
        question.subjectId && activeSubjectIds.has(question.subjectId) ? question.subjectId : null
      const knowledgeIds = question.knowledgeIds.filter((id) => activeNodeIds.has(id))
      if (
        subjectId === question.subjectId &&
        knowledgeIds.length === question.knowledgeIds.length
      ) {
        return null
      }
      return { ...question, subjectId, knowledgeIds, updatedAt: now }
    })
    .filter((question): question is NonNullable<typeof question> => question !== null)
  if (nextQuestions.length > 0) await db.questions.bulkPut(nextQuestions)
}
