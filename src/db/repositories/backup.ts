import { APP_VERSION } from '@/config'
import { db, SCHEMA_VERSION } from '@/db/db'
import { getDeviceId } from '@/db/repositories/meta'
import { markBackupExported } from '@/db/repositories/settings'
import { toDateKey } from '@/utils/date'

export interface SnapshotManifest {
  format: 'study-desk-json'
  formatVersion: 1
  appVersion: string
  schemaVersion: number
  exportedAt: string
  sourceDeviceId: string
  recordCounts: Record<string, number>
}

export interface DatabaseSnapshot {
  manifest: SnapshotManifest
  data: Record<string, unknown[]>
}

export async function buildDatabaseSnapshot(): Promise<DatabaseSnapshot> {
  const [deviceId, ...rows] = await Promise.all([
    getDeviceId(),
    ...db.tables.map((table) => table.toArray()),
  ])
  const data: Record<string, unknown[]> = {}
  const recordCounts: Record<string, number> = {}
  db.tables.forEach((table, index) => {
    data[table.name] = rows[index] as unknown[]
    recordCounts[table.name] = (rows[index] as unknown[]).length
  })
  return {
    manifest: {
      format: 'study-desk-json',
      formatVersion: 1,
      appVersion: APP_VERSION,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      sourceDeviceId: deviceId,
      recordCounts,
    },
    data,
  }
}

/**
 * 可读 JSON 快照：用于人工查看与防丢，不是完整恢复格式。
 * 可恢复的 .studybox 备份见 services/studybox.ts（ZIP + 校验 + 事务替换）。
 */
export async function exportJsonSnapshot(): Promise<SnapshotManifest> {
  const snapshot = await buildDatabaseSnapshot()
  const stamp = `${toDateKey()}-${new Date().toTimeString().slice(0, 5).replace(':', '')}`
  downloadBlob(
    JSON.stringify(snapshot, null, 2),
    `study-desk-backup-${stamp}.json`,
    'application/json',
  )
  const exportedAt = Date.now()
  await markBackupExported(exportedAt)
  return snapshot.manifest
}

function downloadBlob(content: string, filename: string, type: string): void {
  const blob = new Blob([content], { type })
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
