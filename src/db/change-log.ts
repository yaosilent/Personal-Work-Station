/**
 * changeLog 写入契约（阶段 2A）。
 *
 * 每次业务写入都必须在**同一事务**里追加一条指针：
 * - 只记录实体/主键/操作，不复制整条 payload；
 * - `seq` 由 `syncMeta.deviceSeq` 在事务内自增，保证同设备连续；
 * - 事务回滚时指针一并回滚，不会留下孤儿记录。
 *
 * 调用方必须把 `db.changeLog` 与 `db.syncMeta` 加入事务作用域，
 * 可使用导出的 `CHANGE_LOG_TABLES` 展开。
 */
import type { Transaction } from 'dexie'
import { db, SCHEMA_VERSION } from '@/db/db'
import { createId } from '@/db/id'
import type { ChangeAction, ChangeLogEntry, MetaRecord } from '@/types/domain'

/** 需要 changeLog 指针的实体；与表名一致，便于增量同步按表导出。 */
export type ChangeEntity =
  | 'subjects'
  | 'knowledgeNodes'
  | 'tasks'
  | 'studySessions'
  | 'questions'
  | 'attempts'
  | 'reviewItems'
  | 'reviewLogs'
  | 'plans'
  | 'materials'
  | 'masteryAssessments'
  | 'settings'

/** 写路径事务必须包含的表；与业务表一起展开到 db.transaction 作用域。 */
export const CHANGE_LOG_TABLES = [db.changeLog, db.syncMeta] as const

export async function appendChange(
  tx: Transaction,
  entity: ChangeEntity,
  entityId: string,
  op: ChangeAction,
): Promise<ChangeLogEntry> {
  const meta = tx.table<MetaRecord, string>('syncMeta')
  const log = tx.table<ChangeLogEntry, string>('changeLog')
  const now = Date.now()

  let deviceId = ''
  const deviceRecord = await meta.get('deviceId')
  if (deviceRecord && typeof deviceRecord.value === 'string' && deviceRecord.value) {
    deviceId = deviceRecord.value
  } else {
    deviceId = createId('dev')
    await meta.put({ key: 'deviceId', value: deviceId, updatedAt: now })
  }

  const seqRecord = await meta.get('deviceSeq')
  const nextSeq = (typeof seqRecord?.value === 'number' ? seqRecord.value : 0) + 1
  await meta.put({ key: 'deviceSeq', value: nextSeq, updatedAt: now })

  const entry: ChangeLogEntry = {
    id: createId('chg'),
    deviceId,
    seq: nextSeq,
    entity,
    entityId,
    op,
    changedAt: now,
    schemaVersion: SCHEMA_VERSION,
  }
  await log.add(entry)
  return entry
}
