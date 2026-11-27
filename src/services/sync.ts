import { assignMissingKnowledgeLevels } from '@/domain/knowledge'
import { db } from '@/db/db'
import { getMeta, setMeta } from '@/db/repositories/meta'
import {
  invalidateSyncBaselineInTx,
  readSyncState,
  SYNC_META_KEYS,
  SYNC_EXCLUDED_TABLES,
  type PeerSyncStates,
  type SeqMap,
} from '@/services/sync-state'
import type { BaseRecord, ChangeLogEntry } from '@/types/domain'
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
  'masteryAssessments',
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
  /** incremental：只应用 changes 指向的记录；full：按实体级完整对比。 */
  kind: 'incremental' | 'full'
  /** v3 回退原因；v2 包为空。 */
  fallbackReason?: 'baseline' | 'gap' | 'snapshot'
  /** 包内变化条数（v3）；v2 为 0。 */
  changeCount: number
  changesFromSeq?: number
  changesToSeq?: number
  /** v3：对端声明已应用到的本机 seq，用于推进本机导出游标。 */
  ackSeq?: number
  snapshotChecksum?: string | null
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
  masteryAssessments: '掌握度评估',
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
  if (bundle.manifest.formatVersion === 1) {
    throw new AppError('这是完整备份包，只能用“导入恢复”整体替换；合并请使用合并包')
  }
  if (bundle.manifest.formatVersion === 3) {
    return buildV3Preview(bundle)
  }
  if (bundle.manifest.formatVersion !== 2) {
    throw new AppError(`不支持的合并包版本：${bundle.manifest.formatVersion}`)
  }
  return buildFullPreview(bundle, { kind: 'full', changeCount: 0 })
}

async function buildFullPreview(
  bundle: StudyBoxBundle,
  options: {
    kind: 'incremental' | 'full'
    changeCount: number
    fallbackReason?: 'baseline' | 'gap' | 'snapshot'
    changesFromSeq?: number
    changesToSeq?: number
    ackSeq?: number
    snapshotChecksum?: string | null
    alreadyMerged?: boolean
  },
): Promise<MergePreview> {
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
    alreadyMerged: options.alreadyMerged ?? lastChecksum === bundle.manifest.checksum.value,
    ...options,
  }
}

async function buildV3Preview(bundle: StudyBoxBundle): Promise<MergePreview> {
  const manifest = bundle.manifest
  const source = manifest.sourceDeviceId
  const allChanges = [...(bundle.changes ?? [])].sort((left, right) => left.seq - right.seq)
  const toSeq = manifest.changesToSeq ?? 0
  const fromSeq = manifest.changesFromSeq ?? toSeq
  const state = await readSyncState()
  const lastMerged = state.lastMergedSeq[source] ?? 0

  if (manifest.mode === 'incremental' && toSeq <= lastMerged) {
    console.info('[sync] 导入路径：该包已应用过，本次 0 条变更')
    return {
      sourceDeviceId: source,
      exportedAt: manifest.exportedAt,
      checksum: manifest.checksum.value,
      kind: 'incremental',
      changeCount: 0,
      changesFromSeq: fromSeq,
      changesToSeq: toSeq,
      ackSeq: manifest.ackSeq,
      snapshotChecksum: manifest.snapshotChecksum ?? null,
      adds: [],
      deletes: [],
      conflicts: [],
      appends: [],
      skipped: 0,
      alreadyMerged: true,
    }
  }

  const pending = allChanges.filter((entry) => entry.seq > lastMerged)
  const contiguous = pending.every(
    (entry, index) => entry.seq === (pending[0]?.seq ?? 0) + index,
  )
  // 允许包从更早的 seq 开始（例如首次快照后对端还没有导出游标），只禁止真正的缺口。
  const noGap = pending.length === 0 || fromSeq <= lastMerged + 1
  const baselineOk = Boolean(
    state.baseChecksum &&
      manifest.baseSnapshotChecksum &&
      state.baseChecksum === manifest.baseSnapshotChecksum,
  )

  if (
    manifest.mode === 'incremental' &&
    baselineOk &&
    noGap &&
    contiguous
  ) {
    console.info(`[sync] 导入路径：增量应用 ${pending.length} 条变更`)
    return buildIncrementalPreview(bundle, pending, {
      changeCount: allChanges.length,
      changesFromSeq: fromSeq,
      changesToSeq: toSeq,
      ackSeq: manifest.ackSeq,
      snapshotChecksum: manifest.snapshotChecksum ?? null,
    })
  }

  const fallbackReason: 'baseline' | 'gap' | 'snapshot' = !baselineOk
    ? 'baseline'
    : !noGap || !contiguous
      ? 'gap'
      : 'snapshot'
  console.info(
    fallbackReason === 'snapshot'
      ? '[sync] 导入路径：完整快照，已切换完整对比'
      : `[sync] 导入路径：${fallbackReason === 'baseline' ? '基线不一致' : 'seq 缺口'}，已切换完整对比`,
  )
  return buildFullPreview(bundle, {
    kind: 'full',
    changeCount: allChanges.length,
    fallbackReason,
    changesFromSeq: fromSeq,
    changesToSeq: toSeq,
    ackSeq: manifest.ackSeq,
    snapshotChecksum: manifest.snapshotChecksum ?? null,
  })
}

async function buildIncrementalPreview(
  bundle: StudyBoxBundle,
  pending: ChangeLogEntry[],
  meta: {
    changeCount: number
    changesFromSeq: number
    changesToSeq: number
    ackSeq?: number
    snapshotChecksum: string | null
  },
): Promise<MergePreview> {
  const source = bundle.manifest.sourceDeviceId
  const state = await readSyncState()
  const localDeviceId = await getMeta<string>('deviceId', '')
  const cursor = state.peers[source]?.exportedSeq ?? 0

  const locallyChanged = new Set<string>()
  if (localDeviceId) {
    const localChanges = await db.changeLog.where('deviceId').equals(localDeviceId).toArray()
    for (const entry of localChanges) {
      if (entry.seq > cursor) locallyChanged.add(conflictKey(entry.entity as SyncEntity, entry.entityId))
    }
  }

  const latest = new Map<string, ChangeLogEntry>()
  for (const entry of pending) {
    latest.set(conflictKey(entry.entity as SyncEntity, entry.entityId), entry)
  }

  const remoteRows = new Map<string, Map<string, Record<string, unknown>>>()
  for (const [entity, rows] of Object.entries(bundle.data)) {
    const map = new Map<string, Record<string, unknown>>()
    for (const row of rows) {
      if (row && typeof (row as BaseRecord).id === 'string') {
        map.set((row as BaseRecord).id, row as Record<string, unknown>)
      }
    }
    remoteRows.set(entity, map)
  }
  const tombstoneKeys = new Set<string>()
  for (const [entity, ids] of Object.entries(bundle.tombstones ?? {})) {
    for (const id of ids) tombstoneKeys.add(conflictKey(entity as SyncEntity, id))
  }

  const adds: MergeRecord[] = []
  const deletes: MergeRecord[] = []
  const conflicts: MergeConflict[] = []
  const appends: MergeRecord[] = []
  let skipped = 0

  const byEntity = new Map<string, Set<string>>()
  for (const key of latest.keys()) {
    const [entity, id] = key.split(':')
    const ids = byEntity.get(entity) ?? new Set<string>()
    ids.add(id)
    byEntity.set(entity, ids)
  }

  for (const [entity, ids] of byEntity) {
    if (SYNC_EXCLUDED_TABLES.has(entity)) continue
    const table = db.table(entity)
    if (!table) continue
    const idList = [...ids]
    const localRows = (await table.bulkGet(idList)) as Array<Record<string, unknown> | undefined>
    const remoteEntityRows = remoteRows.get(entity)

    idList.forEach((id, index) => {
      const key = conflictKey(entity as SyncEntity, id)
      const entry = latest.get(key)
      if (!entry) return
      const mine = localRows[index]
      const remote = remoteEntityRows?.get(id)
      const isTombstone = tombstoneKeys.has(key) || entry.op === 'delete'

      if ((APPEND_ONLY_ENTITIES as readonly string[]).includes(entity)) {
        if (!mine && remote && !isTombstone) {
          appends.push({
            entity: entity as SyncEntity,
            id,
            label: recordLabel(entity as SyncEntity, remote),
            record: remote,
          })
        } else {
          skipped += 1
        }
        return
      }

      if (isTombstone) {
        if (!mine || mine.deletedAt !== null) {
          skipped += 1
          return
        }
        const deletedAt = typeof entry.changedAt === 'number' ? entry.changedAt : Date.now()
        deletes.push({
          entity: entity as SyncEntity,
          id,
          label: recordLabel(entity as SyncEntity, mine),
          record: { ...mine, deletedAt, updatedAt: deletedAt },
        })
        return
      }

      if (!remote) {
        skipped += 1
        return
      }
      if (!mine) {
        adds.push({
          entity: entity as SyncEntity,
          id,
          label: recordLabel(entity as SyncEntity, remote),
          record: remote,
        })
        return
      }
      if (mine.deletedAt !== null) {
        // 本机已删除的实体不因对方保留旧版本而复活。
        skipped += 1
        return
      }
      if (sameRecord(mine as unknown as BaseRecord, remote as unknown as BaseRecord)) {
        skipped += 1
        return
      }
      if (locallyChanged.has(key)) {
        conflicts.push({
          entity: entity as SyncEntity,
          id,
          label: recordLabel(entity as SyncEntity, remote),
          record: remote,
          localUpdatedAt: typeof mine.updatedAt === 'number' ? mine.updatedAt : 0,
          remoteUpdatedAt: typeof remote.updatedAt === 'number' ? remote.updatedAt : 0,
          localSummary: summaryOf(entity as SyncEntity, mine as unknown as BaseRecord),
          remoteSummary: summaryOf(entity as SyncEntity, remote as unknown as BaseRecord),
        })
        return
      }
      // 本机自上次同步后没改过这条记录，直接采用对方的当前版本。
      adds.push({
        entity: entity as SyncEntity,
        id,
        label: recordLabel(entity as SyncEntity, remote),
        record: remote,
      })
    })
  }

  return {
    sourceDeviceId: source,
    exportedAt: bundle.manifest.exportedAt,
    checksum: bundle.manifest.checksum.value,
    kind: 'incremental',
    changeCount: meta.changeCount,
    changesFromSeq: meta.changesFromSeq,
    changesToSeq: meta.changesToSeq,
    ackSeq: meta.ackSeq,
    snapshotChecksum: meta.snapshotChecksum,
    adds,
    deletes,
    conflicts,
    appends,
    skipped,
    alreadyMerged: false,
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

  await db.transaction('rw', db.tables, async (tx) => {
    for (const item of preview.adds) {
      await db.table(item.entity).put(item.record as never)
      result.added += 1
    }

    for (const item of preview.appends) {
      await db.table(item.entity).put(item.record as never)
      result.appended += 1
    }

    for (const item of preview.deletes) {
      const local = (await db.table(item.entity).get(item.id)) as
        | (Record<string, unknown> & { deletedAt?: number | null })
        | undefined
      if (!local) continue
      const declared = (item.record as { deletedAt?: unknown }).deletedAt
      const deletedAt = typeof declared === 'number' ? declared : now
      await db
        .table(item.entity)
        .put({ ...local, deletedAt, updatedAt: now } as never)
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

    // 旧包或旧对端的知识点可能没有 level/source：按 parentId 补齐，保证三层模型可用。
    const missingLevels = assignMissingKnowledgeLevels(await db.knowledgeNodes.toArray())
    for (const node of missingLevels) await db.knowledgeNodes.put(node)

    const cleanupChanged = await cleanupDanglingRelations(now)
    await setMeta('sync.lastMergedAt', now)
    await setMeta('sync.lastMergedDevice', preview.sourceDeviceId)
    await setMeta('sync.lastMergedChecksum', preview.checksum)

    if (preview.sourceDeviceId && preview.changesToSeq !== undefined) {
      const merged = await getMeta<SeqMap>(SYNC_META_KEYS.lastMergedSeq, {})
      await setMeta(SYNC_META_KEYS.lastMergedSeq, {
        ...merged,
        [preview.sourceDeviceId]: preview.changesToSeq,
      })
    }

    // 对端在包里回报「已应用本机到 seq N」，推进本机对它的导出游标。
    if (preview.sourceDeviceId && typeof preview.ackSeq === 'number' && preview.ackSeq > 0) {
      const peers = await getMeta<PeerSyncStates>(SYNC_META_KEYS.peers, {})
      const current = peers[preview.sourceDeviceId]?.exportedSeq ?? 0
      if (preview.ackSeq > current) {
        await setMeta(SYNC_META_KEYS.peers, {
          ...peers,
          [preview.sourceDeviceId]: { exportedSeq: preview.ackSeq },
        })
      }
    }

    // 清理悬空引用属于“不经过 changeLog”的写入，必须让下次导出回到 snapshot。
    if (cleanupChanged > 0 || missingLevels.length > 0 || !preview.snapshotChecksum) {
      await invalidateSyncBaselineInTx(tx)
    } else {
      await setMeta(SYNC_META_KEYS.baseChecksum, preview.snapshotChecksum)
      await setMeta(SYNC_META_KEYS.baselineDirty, false)
    }
  })

  return result
}

/** 清理失效的科目/知识点引用，返回被改写的行数。合并与整体恢复共用。 */
export async function cleanupDanglingRelations(now: number): Promise<number> {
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

  return orphanNodes.length + nextTasks.length + nextQuestions.length
}
