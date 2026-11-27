import { strToU8, unzipSync, zipSync } from 'fflate'
import { APP_VERSION } from '@/config'
import { db, SCHEMA_VERSION } from '@/db/db'
import { getDeviceId, getMeta } from '@/db/repositories/meta'
import { markBackupExported } from '@/db/repositories/settings'
import { buildDatabaseSnapshot } from '@/db/repositories/backup'
import { assignMissingKnowledgeLevels } from '@/domain/knowledge'
import {
  checksumRecords,
  invalidateSyncBaselineInTx,
  SYNC_EXCLUDED_TABLES,
  SYNC_META_KEYS,
  SYNCED_SETTING_KEYS,
  type PeerSyncStates,
  type SeqMap,
} from '@/services/sync-state'
import { cleanupDanglingRelations } from '@/services/sync'
import { toDateKey } from '@/utils/date'
import { AppError } from '@/utils/errors'
import { sha256Hex } from '@/utils/sha256'
import type { BaseRecord, ChangeLogEntry } from '@/types/domain'

/**
 * .studybox 是可直接分享给另一台设备的文件包。
 *
 * v1：完整备份，只允许整体恢复（data.json = 全部表数组）。
 * v2：旧版合并包，仍可读取，按实体级对比合并。
 * v3：增量合并包：
 *   manifest.json  — 格式、模式、基线/状态校验和、seq 窗口、记录数
 *   data.json      — { records: { 实体: { id: 当前行 } }, tombstones: { 实体: [id] } }
 *   changes.json   — { entries: ChangeLogEntry[] }
 *
 * 导入采用「先完整校验、再单事务应用」；失败不会写入任何数据。
 */

export interface StudyBoxManifest {
  format: 'study-desk-studybox'
  /** 1 = 完整替换备份；2 = 旧版合并包；3 = 增量/快照合并包 */
  formatVersion: 1 | 2 | 3
  appVersion: string
  schemaVersion: number
  exportedAt: string
  sourceDeviceId: string
  recordCounts: Record<string, number>
  checksum: { algorithm: 'SHA-256' | 'FNV-1a'; value: string }
  /** v3：incremental 只带变化；snapshot 带完整快照。 */
  mode?: 'incremental' | 'snapshot'
  /** v3：导出方认为导入方当前应处的公共基线校验和。 */
  baseSnapshotChecksum?: string | null
  /** v3：导出方应用完本次变化后的完整状态校验和。 */
  snapshotChecksum?: string | null
  changesFromSeq?: number
  changesToSeq?: number
  changeCount?: number
  /** v3：导出方已经应用到的对方 seq，用于回报并推进对方的导出游标。 */
  ackSeq?: number
}

export interface StudyBoxBundle {
  manifest: StudyBoxManifest
  /** 扁平化的数据行；v3 的 tombstone 会以 { id, deletedAt } 形式补入。 */
  data: Record<string, unknown[]>
  /** v3 才有：变更指针。 */
  changes?: ChangeLogEntry[]
  /** v3 才有：删除清单（按实体）。 */
  tombstones?: Record<string, string[]>
}

export interface BuiltStudyBoxFile {
  manifest: StudyBoxManifest
  bundle: StudyBoxBundle
  zip: Uint8Array
}

const FORMAT = 'study-desk-studybox'
/** 变化条数超过此阈值时，自动改发完整快照。 */
export const MAX_INCREMENTAL_CHANGES = 5000

export async function exportStudyBox(): Promise<StudyBoxManifest> {
  return exportRestoreBundle()
}

/**
 * v1：完整备份包。用于「导入恢复」，导入时整体替换本地数据。
 */
async function exportRestoreBundle(): Promise<StudyBoxManifest> {
  const snapshot = await buildDatabaseSnapshot()
  const dataJson = JSON.stringify(snapshot.data)
  const checksum = await checksumText(dataJson)
  const manifest: StudyBoxManifest = {
    format: FORMAT,
    formatVersion: 1,
    appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    sourceDeviceId: snapshot.manifest.sourceDeviceId,
    recordCounts: snapshot.manifest.recordCounts,
    checksum,
  }

  const zipped = zipSync(
    {
      'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
      'data.json': strToU8(dataJson),
      'README.txt': strToU8(
        [
          'Study Desk 备份包（.studybox）',
          '',
          `导出时间：${manifest.exportedAt}`,
          `应用版本：${manifest.appVersion} / schema ${manifest.schemaVersion}`,
          `数据校验：${checksum.algorithm} ${checksum.value}`,
          '',
          '这个文件包含你全部本地学习数据，可直接在另一台设备导入恢复。',
          '请妥善保管；任何拿到文件的人都能读取其中的笔记与记录。',
        ].join('\n'),
      ),
    },
    { level: 6 },
  )

  downloadBlob(
    new Blob([zipped as unknown as BlobPart], { type: 'application/zip' }),
    `study-desk-${fileStamp()}.studybox`,
  )
  await markBackupExported(Date.now())
  return manifest
}

/**
 * v3：优先导出增量；以下情况自动改发完整快照：
 * - 从未与任何设备同步过，或本机基线被标记失效；
 * - 变化超过 5000 条；
 * - changeLog 序列出现缺口（被裁剪/清空过）。
 */
export async function buildMergePackage(): Promise<BuiltStudyBoxFile> {
  const deviceId = await getDeviceId()
  const [deviceSeq, dirty, target, base, peers, lastMergedSeq] = await Promise.all([
    getMeta<number>('deviceSeq', 0),
    getMeta<boolean>(SYNC_META_KEYS.baselineDirty, false),
    getMeta<string>(SYNC_META_KEYS.target, ''),
    getMeta<string | null>(SYNC_META_KEYS.baseChecksum, null),
    getMeta<PeerSyncStates>(SYNC_META_KEYS.peers, {}),
    getMeta<SeqMap>(SYNC_META_KEYS.lastMergedSeq, {}),
  ])
  const ackSeq = target ? (lastMergedSeq[target] ?? 0) : 0

  const fromSeq = target ? (peers[target]?.exportedSeq ?? 0) + 1 : deviceSeq + 1
  const changes = await readChangesBetween(deviceId, fromSeq, deviceSeq)
  const contiguous = changes.every((entry, index) => entry.seq === fromSeq + index)
  const tooMany = changes.length > MAX_INCREMENTAL_CHANGES
  const mode: 'incremental' | 'snapshot' =
    dirty || !target || !base || tooMany || !contiguous ? 'snapshot' : 'incremental'

  const snapshot = await collectSnapshotRecords()
  let records: Record<string, Record<string, unknown>>
  let tombstones: Record<string, string[]>

  if (mode === 'incremental') {
    const picked = await collectChangedRecords(changes)
    records = picked.records
    tombstones = picked.tombstones
  } else {
    records = snapshot.records
    tombstones = snapshot.tombstones
  }

  const stateChecksum = checksumRecords(snapshot.records)
  const recordCounts = Object.fromEntries(
    Object.entries(records).map(([entity, rows]) => [entity, Object.keys(rows).length]),
  )
  const dataText = JSON.stringify({ records, tombstones })
  const changesText = JSON.stringify({ entries: changes })
  const checksum = await checksumText(packageText(dataText, changesText))

  const manifest: StudyBoxManifest = {
    format: FORMAT,
    formatVersion: 3,
    appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    sourceDeviceId: deviceId,
    recordCounts,
    checksum,
    mode,
    baseSnapshotChecksum: base,
    snapshotChecksum: stateChecksum,
    changesFromSeq: changes[0]?.seq ?? deviceSeq,
    changesToSeq: deviceSeq,
    changeCount: changes.length,
    ackSeq,
  }

  const zipped = zipSync(
    {
      'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
      'data.json': strToU8(dataText),
      'changes.json': strToU8(changesText),
      'README.txt': strToU8(
        [
          'Study Desk 合并包（.studybox，v3）',
          '',
          `模式：${mode === 'incremental' ? '增量' : '完整快照'}`,
          `导出时间：${manifest.exportedAt}`,
          `应用版本：${manifest.appVersion} / schema ${manifest.schemaVersion}`,
          `变化条数：${changes.length}`,
          `数据校验：${checksum.algorithm} ${checksum.value}`,
          '',
          '在另一台设备的「导入合并」中使用。冲突会先预览，不会静默覆盖。',
        ].join('\n'),
      ),
    },
    { level: 6 },
  )

  const bundle: StudyBoxBundle = {
    manifest,
    data: flattenRecords(records, tombstones),
    changes,
    tombstones,
  }

  await db.transaction('rw', db.syncMeta, async (tx) => {
    const now = Date.now()
    await tx
      .table('syncMeta')
      .put({ key: SYNC_META_KEYS.baseChecksum, value: stateChecksum, updatedAt: now })
    await tx
      .table('syncMeta')
      .put({ key: SYNC_META_KEYS.baselineDirty, value: false, updatedAt: now })
    if (target) {
      const nextPeers: PeerSyncStates = { ...peers, [target]: { exportedSeq: deviceSeq } }
      await tx.table('syncMeta').put({ key: SYNC_META_KEYS.peers, value: nextPeers, updatedAt: now })
    }
  })

  return { manifest, bundle, zip: zipped }
}

export async function exportMergePackage(): Promise<StudyBoxManifest> {
  const built = await buildMergePackage()
  const modeText = built.manifest.mode === 'incremental' ? '增量' : '完整快照'
  console.info(
    `[sync] 导出 v3 合并包：${modeText}，${built.manifest.changeCount ?? 0} 条变更`,
  )
  downloadBlob(
    new Blob([built.zip as unknown as BlobPart], { type: 'application/zip' }),
    `study-desk-merge-${fileStamp()}.studybox`,
  )
  await markBackupExported(Date.now())
  return built.manifest
}

export async function readStudyBoxFile(file: File): Promise<StudyBoxBundle> {
  if (file.size === 0) throw new AppError('备份文件是空的')
  if (file.size > 100 * 1024 * 1024) throw new AppError('备份文件超过 100 MB，已拒绝读取')

  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()))
  } catch {
    throw new AppError('备份包无法解压，可能已损坏或不是 .studybox 文件')
  }

  const manifestBytes = entries['manifest.json']
  const dataBytes = entries['data.json']
  if (!manifestBytes || !dataBytes) {
    throw new AppError('备份包缺少 manifest.json 或 data.json')
  }

  let manifest: StudyBoxManifest
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as StudyBoxManifest
  } catch {
    throw new AppError('备份包内容不是有效 JSON，已拒绝导入')
  }

  if (manifest.format !== FORMAT) throw new AppError('这不是 Study Desk 的备份包')
  if (
    manifest.formatVersion !== 1 &&
    manifest.formatVersion !== 2 &&
    manifest.formatVersion !== 3
  ) {
    throw new AppError(`不支持的备份格式版本：${manifest.formatVersion}`)
  }
  if (!Number.isInteger(manifest.schemaVersion) || manifest.schemaVersion > SCHEMA_VERSION) {
    throw new AppError('备份包来自更新版本的应用，请先升级后再恢复')
  }
  if (!manifest.checksum || !['SHA-256', 'FNV-1a'].includes(manifest.checksum.algorithm)) {
    throw new AppError('备份包缺少有效的校验信息，已拒绝导入')
  }

  if (manifest.formatVersion === 3) {
    return readV3Package(manifest, dataBytes, entries['changes.json'])
  }

  let data: Record<string, unknown[]>
  try {
    data = JSON.parse(new TextDecoder().decode(dataBytes)) as Record<string, unknown[]>
  } catch {
    throw new AppError('备份包内容不是有效 JSON，已拒绝导入')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new AppError('备份数据格式错误')
  }

  const actual = await checksumText(JSON.stringify(data), manifest.checksum.algorithm)
  if (actual.value !== manifest.checksum.value) {
    throw new AppError('备份包校验失败，数据可能已损坏，未写入任何内容')
  }

  const knownTables = new Set(db.tables.map((table) => table.name))
  for (const [name, rows] of Object.entries(data)) {
    if (!knownTables.has(name)) throw new AppError(`备份包含未知数据表：${name}`)
    if (!Array.isArray(rows)) throw new AppError(`数据表 ${name} 的格式不正确`)
  }
  // 备份包应包含全部表；但旧版本包（schema 更早）本来就没有新表，
  // 这种情况按空表处理，不能因为升级后多了表就拒绝用户的旧备份。
  const fromOlderSchema = manifest.schemaVersion < SCHEMA_VERSION
  for (const table of db.tables) {
    if (!Array.isArray(data[table.name])) {
      if (fromOlderSchema) {
        data[table.name] = []
        continue
      }
      throw new AppError(`备份包缺少数据表：${table.name}`)
    }
    const expected = manifest.recordCounts?.[table.name]
    if (typeof expected === 'number' && expected !== data[table.name].length) {
      throw new AppError(`数据表 ${table.name} 的记录数与清单不一致，已拒绝导入`)
    }
  }

  return { manifest, data }
}

/** 用一个事务替换全部本地数据；失败会整体回滚。 */
export async function restoreStudyBox(bundle: StudyBoxBundle): Promise<void> {
  if (bundle.manifest.formatVersion !== 1) {
    throw new AppError('这是合并包，请使用“导入合并”，不要用整体恢复')
  }
  const deviceId = await getDeviceId()

  await db.transaction('rw', db.tables, async (tx) => {
    for (const table of db.tables) {
      await table.clear()
      const rows = bundle.data[table.name]
      if (rows && rows.length > 0) {
        await table.bulkPut(rows as never[])
      }
    }
    // 恢复的是数据，不是设备身份；保留本机 deviceId，避免后续同步误判。
    await db.syncMeta.put({ key: 'deviceId', value: deviceId, updatedAt: Date.now() })
    // 旧版本包里的知识点没有 level/source：按 parentId 补齐三层模型字段。
    const levelFixes = assignMissingKnowledgeLevels(await db.knowledgeNodes.toArray())
    for (const node of levelFixes) await db.knowledgeNodes.put(node)
    // 备份可能包含「父级已归档、子节点仍活」的坏树，恢复时一并清掉，避免知识页出现隐形孤儿。
    await cleanupDanglingRelations(Date.now())
    // 整包替换不经过 changeLog，基线失效：下次导出强制 snapshot。
    await invalidateSyncBaselineInTx(tx)
  })
}

async function readV3Package(
  manifest: StudyBoxManifest,
  dataBytes: Uint8Array,
  changesBytes: Uint8Array | undefined,
): Promise<StudyBoxBundle> {
  if (manifest.mode !== 'incremental' && manifest.mode !== 'snapshot') {
    throw new AppError('合并包缺少有效的导出模式')
  }
  if (!manifest.sourceDeviceId) throw new AppError('合并包缺少来源设备')
  if (!changesBytes) throw new AppError('合并包缺少 changes.json')

  let payload: { records?: Record<string, Record<string, unknown>>; tombstones?: Record<string, string[]> }
  let changePayload: { entries?: ChangeLogEntry[] }
  try {
    payload = JSON.parse(new TextDecoder().decode(dataBytes)) as typeof payload
    changePayload = JSON.parse(new TextDecoder().decode(changesBytes)) as typeof changePayload
  } catch {
    throw new AppError('备份包内容不是有效 JSON，已拒绝导入')
  }

  const records = payload.records
  const tombstones = payload.tombstones ?? {}
  const changes = changePayload.entries ?? []
  if (!records || typeof records !== 'object' || Array.isArray(records)) {
    throw new AppError('合并包的数据格式错误')
  }
  if (typeof tombstones !== 'object' || Array.isArray(tombstones)) {
    throw new AppError('合并包的删除清单格式错误')
  }
  if (!Array.isArray(changes)) throw new AppError('合并包的变更清单格式错误')

  const actual = await checksumText(
    packageText(JSON.stringify({ records, tombstones }), JSON.stringify({ entries: changes })),
    manifest.checksum.algorithm,
  )
  if (actual.value !== manifest.checksum.value) {
    throw new AppError('备份包校验失败，数据可能已损坏，未写入任何内容')
  }

  const knownTables = new Set(
    db.tables.map((table) => table.name).filter((name) => !SYNC_EXCLUDED_TABLES.has(name)),
  )
  for (const [entity, rows] of Object.entries(records)) {
    if (!knownTables.has(entity)) throw new AppError(`合并包含未知数据表：${entity}`)
    if (!rows || typeof rows !== 'object' || Array.isArray(rows)) {
      throw new AppError(`数据表 ${entity} 的格式不正确`)
    }
    for (const [id, row] of Object.entries(rows)) {
      if (!row || typeof row !== 'object' || (row as BaseRecord).id !== id) {
        throw new AppError(`数据表 ${entity} 的记录 ${id} 格式不正确`)
      }
    }
    const expected = manifest.recordCounts?.[entity]
    if (typeof expected === 'number' && expected !== Object.keys(rows).length) {
      throw new AppError(`数据表 ${entity} 的记录数与清单不一致，已拒绝导入`)
    }
  }
  for (const [entity, ids] of Object.entries(tombstones)) {
    if (!knownTables.has(entity)) throw new AppError(`删除清单包含未知数据表：${entity}`)
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
      throw new AppError(`数据表 ${entity} 的删除清单格式不正确`)
    }
  }
  for (const entry of changes) {
    if (
      !entry ||
      typeof entry.seq !== 'number' ||
      typeof entry.entity !== 'string' ||
      typeof entry.entityId !== 'string' ||
      !['create', 'update', 'delete'].includes(entry.op)
    ) {
      throw new AppError('合并包的变更条目格式不正确')
    }
  }

  return {
    manifest,
    data: flattenRecords(records, tombstones),
    changes,
    tombstones,
  }
}

async function readChangesBetween(
  deviceId: string,
  fromSeq: number,
  toSeq: number,
): Promise<ChangeLogEntry[]> {
  if (!deviceId || fromSeq > toSeq) return []
  const rows = await db.changeLog
    .where('[deviceId+seq]')
    .between([deviceId, fromSeq], [deviceId, toSeq], true, true)
    .toArray()
  return rows.sort((left, right) => left.seq - right.seq)
}

/** 快照里只保留活记录；软删除记录进入 tombstones。 */
async function collectSnapshotRecords(): Promise<{
  records: Record<string, Record<string, unknown>>
  tombstones: Record<string, string[]>
}> {
  const records: Record<string, Record<string, unknown>> = {}
  const tombstones: Record<string, string[]> = {}

  for (const table of db.tables) {
    if (SYNC_EXCLUDED_TABLES.has(table.name)) continue
    const rows = (await table.toArray()) as Array<Record<string, unknown>>
    const map: Record<string, unknown> = {}
    for (const row of rows) {
      const id = typeof row.id === 'string' ? row.id : typeof row.key === 'string' ? row.key : ''
      if (!id) continue
      if (table.name === 'settings' && !SYNCED_SETTING_KEYS.has(row.key as string)) continue
      if (typeof row.deletedAt === 'number') {
        tombstones[table.name] = [...(tombstones[table.name] ?? []), id]
      } else {
        map[id] = row
      }
    }
    if (Object.keys(map).length > 0 || tombstones[table.name]) {
      records[table.name] = map
    }
  }

  return { records, tombstones }
}

/** 增量只取 changeLog 指向的当前版本；已删除的进入 tombstones。 */
async function collectChangedRecords(changes: ChangeLogEntry[]): Promise<{
  records: Record<string, Record<string, unknown>>
  tombstones: Record<string, string[]>
}> {
  const wanted = new Map<string, Set<string>>()
  for (const entry of changes) {
    if (SYNC_EXCLUDED_TABLES.has(entry.entity)) continue
    const ids = wanted.get(entry.entity) ?? new Set<string>()
    ids.add(entry.entityId)
    wanted.set(entry.entity, ids)
  }

  const records: Record<string, Record<string, unknown>> = {}
  const tombstones: Record<string, string[]> = {}

  for (const [entity, ids] of wanted) {
    const table = db.table(entity)
    if (!table) continue
    const idList = [...ids]
    const rows = (await table.bulkGet(idList)) as Array<Record<string, unknown> | undefined>
    rows.forEach((row, index) => {
      const id = idList[index]
      if (row && typeof row.deletedAt !== 'number') {
        records[entity] = { ...(records[entity] ?? {}), [id]: row }
      } else {
        tombstones[entity] = [...(tombstones[entity] ?? []), id]
      }
    })
  }

  return { records, tombstones }
}

function flattenRecords(
  records: Record<string, Record<string, unknown>>,
  tombstones: Record<string, string[]>,
): Record<string, unknown[]> {
  const data: Record<string, unknown[]> = {}
  for (const [entity, rows] of Object.entries(records)) {
    data[entity] = Object.values(rows)
  }
  for (const [entity, ids] of Object.entries(tombstones)) {
    data[entity] = [
      ...(data[entity] ?? []),
      ...ids.map((id) => ({ id, deletedAt: 0, updatedAt: 0 })),
    ]
  }
  return data
}

function packageText(dataText: string, changesText: string): string {
  return `${dataText}\n${changesText}`
}

function fileStamp(): string {
  const clock = new Date().toTimeString().slice(0, 5).replace(':', '')
  return `${toDateKey()}-${clock}`
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function checksumText(
  text: string,
  algorithm?: StudyBoxManifest['checksum']['algorithm'],
): Promise<StudyBoxManifest['checksum']> {
  const bytes = new TextEncoder().encode(text)
  if (algorithm === 'FNV-1a') return fnv1a(bytes)
  if (globalThis.crypto?.subtle) {
    try {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
      const value = Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('')
      return { algorithm: 'SHA-256', value }
    } catch {
      // 浏览器拒绝 digest 时走纯 JS 实现；算法不变，不降级校验强度。
    }
  }
  // HTTPS/localhost 之外没有 crypto.subtle。这里用同一算法兜底，
  // 让局域网 HTTP 也能导入手机在安全上下文里导出的合并包。
  return { algorithm: 'SHA-256', value: sha256Hex(bytes) }
}

function fnv1a(bytes: Uint8Array): StudyBoxManifest['checksum'] {
  let hash = 0x811c9dc5
  for (const byte of bytes) {
    hash ^= byte
    hash = Math.imul(hash, 0x01000193)
  }
  return { algorithm: 'FNV-1a', value: (hash >>> 0).toString(16).padStart(8, '0') }
}