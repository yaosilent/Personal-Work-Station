import { strToU8, unzipSync, zipSync } from 'fflate'
import { APP_VERSION } from '@/config'
import { db, SCHEMA_VERSION } from '@/db/db'
import { getDeviceId } from '@/db/repositories/meta'
import { markBackupExported } from '@/db/repositories/settings'
import { buildDatabaseSnapshot } from '@/db/repositories/backup'
import { toDateKey } from '@/utils/date'
import { AppError } from '@/utils/errors'
import { sha256Hex } from '@/utils/sha256'

/**
 * .studybox 是可直接分享给另一台设备的完整备份包。
 * 结构：
 *   manifest.json  — 格式、版本、记录数、校验和
 *   data.json      — 所有表的完整快照
 *   README.txt     — 人读说明
 *
 * 恢复采用“先完整校验、再单事务替换”，校验失败不会写入任何数据。
 * 这不是增量同步；两台设备之间的合并与冲突留给 M6。
 */

export interface StudyBoxManifest {
  format: 'study-desk-studybox'
  /** 1 = 完整替换备份；2 = 可合并的双设备包 */
  formatVersion: 1 | 2
  appVersion: string
  schemaVersion: number
  exportedAt: string
  sourceDeviceId: string
  recordCounts: Record<string, number>
  checksum: { algorithm: 'SHA-256' | 'FNV-1a'; value: string }
}

export interface StudyBoxBundle {
  manifest: StudyBoxManifest
  data: Record<string, unknown[]>
}

const FORMAT = 'study-desk-studybox'

export async function exportStudyBox(): Promise<StudyBoxManifest> {
  return exportBundle(1, 'study-desk')
}

/**
 * v2：同一份快照，但语义是“导入后合并”，不是整体替换。
 * 两台设备各导出一次，在对方设备上走“导入合并”即可。
 */
export async function exportMergePackage(): Promise<StudyBoxManifest> {
  return exportBundle(2, 'study-desk-merge')
}

async function exportBundle(formatVersion: 1 | 2, filePrefix: string): Promise<StudyBoxManifest> {
  const snapshot = await buildDatabaseSnapshot()
  const dataJson = JSON.stringify(snapshot.data)
  const checksum = await checksumText(dataJson)
  const manifest: StudyBoxManifest = {
    format: FORMAT,
    formatVersion,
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
          formatVersion === 2 ? 'Study Desk 合并包（.studybox）' : 'Study Desk 备份包（.studybox）',
          '',
          `导出时间：${manifest.exportedAt}`,
          `应用版本：${manifest.appVersion} / schema ${manifest.schemaVersion}`,
          `数据校验：${checksum.algorithm} ${checksum.value}`,
          '',
          formatVersion === 2
            ? '这个文件用于在另一台设备上做合并导入；冲突会先预览，不会静默覆盖。'
            : '这个文件包含你全部本地学习数据，可直接在另一台设备导入恢复。',
          '请妥善保管；任何拿到文件的人都能读取其中的笔记与记录。',
        ].join('\n'),
      ),
    },
    { level: 6 },
  )

  const stamp = `${toDateKey()}-${new Date().toTimeString().slice(0, 5).replace(':', '')}`
  downloadBlob(
    new Blob([zipped as unknown as BlobPart], { type: 'application/zip' }),
    `${filePrefix}-${stamp}.studybox`,
  )
  await markBackupExported(Date.now())
  return manifest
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
  let data: Record<string, unknown[]>
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as StudyBoxManifest
    data = JSON.parse(new TextDecoder().decode(dataBytes)) as Record<string, unknown[]>
  } catch {
    throw new AppError('备份包内容不是有效 JSON，已拒绝导入')
  }

  if (manifest.format !== FORMAT) throw new AppError('这不是 Study Desk 的备份包')
  if (manifest.formatVersion !== 1 && manifest.formatVersion !== 2) {
    throw new AppError(`不支持的备份格式版本：${manifest.formatVersion}`)
  }
  if (!Number.isInteger(manifest.schemaVersion) || manifest.schemaVersion > SCHEMA_VERSION) {
    throw new AppError('备份包来自更新版本的应用，请先升级后再恢复')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new AppError('备份数据格式错误')
  }

  if (!manifest.checksum || !['SHA-256', 'FNV-1a'].includes(manifest.checksum.algorithm)) {
    throw new AppError('备份包缺少有效的校验信息，已拒绝导入')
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
  // 备份包必须包含全部表；缺表时整体恢复会静默清空该表，宁可拒绝。
  for (const table of db.tables) {
    if (!Array.isArray(data[table.name])) {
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
  if (bundle.manifest.formatVersion === 2) {
    throw new AppError('这是合并包，请使用“导入合并”，不要用整体恢复')
  }
  const deviceId = await getDeviceId()

  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) {
      await table.clear()
      const rows = bundle.data[table.name]
      if (rows && rows.length > 0) {
        await table.bulkPut(rows as never[])
      }
    }
    // 恢复的是数据，不是设备身份；保留本机 deviceId，避免后续同步误判。
    await db.syncMeta.put({ key: 'deviceId', value: deviceId, updatedAt: Date.now() })
  })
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
