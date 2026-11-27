import { beforeEach, describe, expect, it, vi } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { db, clearAllTables, SCHEMA_VERSION } from '@/db/db'
import { buildDatabaseSnapshot } from '@/db/repositories/backup'
import { seedDemoData } from '@/db/repositories/demo'
import { readStudyBoxFile, restoreStudyBox, type StudyBoxManifest } from '@/services/studybox'
import type { Subject } from '@/types/domain'

const subject: Subject = {
  id: 'sub-test',
  name: '测试科目',
  color: '#2f5d50',
  description: '',
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  deletedAt: null,
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

async function buildFile(
  options: { dropTable?: string; countOverride?: number; schemaVersion?: number } = {},
) {
  const data: Record<string, unknown[]> = {}
  for (const table of db.tables) data[table.name] = []
  data.subjects = [subject]
  if (options.dropTable) delete data[options.dropTable]

  const dataJson = JSON.stringify(data)
  const recordCounts = Object.fromEntries(
    Object.entries(data).map(([name, rows]) => [name, rows.length]),
  )
  if (options.countOverride !== undefined) recordCounts.subjects = options.countOverride

  const manifest: StudyBoxManifest = {
    format: 'study-desk-studybox',
    formatVersion: 1,
    appVersion: '0.1.0',
    schemaVersion: options.schemaVersion ?? 2,
    exportedAt: new Date().toISOString(),
    sourceDeviceId: 'dev_test',
    recordCounts,
    checksum: { algorithm: 'SHA-256', value: await sha256(dataJson) },
  }

  const zipped = zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'data.json': strToU8(dataJson),
  })
  return new File([zipped as unknown as BlobPart], 'test.studybox')
}

async function buildFileFrom(data: Record<string, unknown[]>) {
  const dataJson = JSON.stringify(data)
  const recordCounts = Object.fromEntries(
    Object.entries(data).map(([name, rows]) => [name, rows.length]),
  )
  const manifest: StudyBoxManifest = {
    format: 'study-desk-studybox',
    formatVersion: 1,
    appVersion: '0.1.0',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    sourceDeviceId: 'dev_test',
    recordCounts,
    checksum: { algorithm: 'SHA-256', value: await sha256(dataJson) },
  }
  const zipped = zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'data.json': strToU8(dataJson),
  })
  return new File([zipped as unknown as BlobPart], 'roundtrip.studybox')
}

describe('studybox backup', () => {
  beforeEach(async () => {
    await clearAllTables()
  })

  it('restores a valid bundle and preserves the local device id', async () => {
    const bundle = await readStudyBoxFile(await buildFile())
    await restoreStudyBox(bundle)

    const subjects = await db.subjects.toArray()
    expect(subjects).toHaveLength(1)
    expect(subjects[0].name).toBe('测试科目')
    expect(await db.syncMeta.get('deviceId')).toBeTruthy()
  })

  it('replaces existing data with a seeded backup and keeps the local device id', async () => {
    await seedDemoData()
    const before = await buildDatabaseSnapshot()
    const expected = JSON.parse(JSON.stringify(before.data)) as Record<string, unknown[]>
    const deviceId = (await db.syncMeta.get('deviceId'))?.value

    const file = await buildFileFrom(before.data)
    await db.subjects.add({ ...subject, id: 'sub-decoy', name: '恢复前多出来的数据' })

    await restoreStudyBox(await readStudyBoxFile(file))

    for (const table of db.tables) {
      if (table.name === 'syncMeta') continue
      expect(await table.count(), table.name).toBe(expected[table.name].length)
      expect(await table.toArray(), table.name).toEqual(expected[table.name])
    }
    expect((await db.syncMeta.get('deviceId'))?.value).toBe(deviceId)
  })

  it('verifies a SHA-256 package without crypto.subtle', async () => {
    const file = await buildFile()
    const original = globalThis.crypto
    try {
      vi.stubGlobal('crypto', {})
      const bundle = await readStudyBoxFile(file)
      expect(bundle.data.subjects).toHaveLength(1)
    } finally {
      vi.stubGlobal('crypto', original)
    }
  })

  it('rejects a current-schema package that is missing a table', async () => {
    const file = await buildFile({ dropTable: 'tasks', schemaVersion: SCHEMA_VERSION })
    await expect(readStudyBoxFile(file)).rejects.toThrow('缺少数据表')
  })

  it('accepts an older package missing a table added later, treating it as empty', async () => {
    // v3 时代的包本来就没有 v4 才新增的表；不能因为升级后多了表就拒绝旧备份。
    const file = await buildFile({ dropTable: 'masteryAssessments', schemaVersion: 3 })
    const bundle = await readStudyBoxFile(file)
    expect(bundle.data.masteryAssessments).toEqual([])
  })

  it('rejects a package whose record counts do not match', async () => {
    const file = await buildFile({ countOverride: 5 })
    await expect(readStudyBoxFile(file)).rejects.toThrow('记录数与清单不一致')
  })

  it('rejects a tampered data payload before touching the database', async () => {
    const file = await buildFile()
    const bytes = new Uint8Array(await file.arrayBuffer())
    const text = new TextDecoder().decode(bytes)
    const tampered = new File([text.replace('测试科目', '被篡改')], 'bad.studybox')
    await expect(readStudyBoxFile(tampered)).rejects.toThrow()
    expect(await db.subjects.count()).toBe(0)
  })
})
