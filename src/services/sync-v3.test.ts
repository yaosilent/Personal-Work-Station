import { beforeEach, describe, expect, it } from 'vitest'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { appendChange } from '@/db/change-log'
import { clearAllTables, db } from '@/db/db'
import { getMeta, setMeta } from '@/db/repositories/meta'
import { resetToDemoData } from '@/db/repositories/demo'
import { createSubject } from '@/db/repositories/subjects'
import {
  createTask,
  getTask,
  softDeleteTask,
  updateTaskFromDraft,
} from '@/db/repositories/tasks'
import {
  buildMergePackage,
  readStudyBoxFile,
  type BuiltStudyBoxFile,
  type StudyBoxBundle,
} from '@/services/studybox'
import { applyMerge, buildMergePreview, type MergePreview } from '@/services/sync'
import type { Task } from '@/types/domain'

type DatabaseDump = Record<string, unknown[]>

const taskDraft = {
  title: '复习遍历',
  description: '',
  subjectId: null as string | null,
  date: '2026-11-27',
  startTime: null as string | null,
  estimatedMinutes: 25,
  priority: 'medium' as const,
  knowledgeIds: [] as string[],
}

async function dumpDatabase(): Promise<DatabaseDump> {
  const dump: DatabaseDump = {}
  for (const table of db.tables) {
    dump[table.name] = await table.toArray()
  }
  return dump
}

async function loadDatabase(dump: DatabaseDump): Promise<void> {
  await clearAllTables()
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) {
      const rows = dump[table.name] ?? []
      if (rows.length > 0) await table.bulkPut(rows as never[])
    }
  })
}

async function asDevice(deviceId: string): Promise<void> {
  await clearAllTables()
  await setMeta('deviceId', deviceId)
  await setMeta('deviceSeq', 0)
}

async function buildPackage(): Promise<BuiltStudyBoxFile> {
  return buildMergePackage()
}

async function roundTripPackage(): Promise<StudyBoxBundle> {
  const built = await buildPackage()
  const file = new File([built.zip as unknown as BlobPart], 'sync.studybox')
  return readStudyBoxFile(file)
}

async function importBundle(
  bundle: StudyBoxBundle,
  choices: Record<string, 'local' | 'remote' | 'skip'> = {},
): Promise<{ preview: MergePreview; result: Awaited<ReturnType<typeof applyMerge>> }> {
  const preview = await buildMergePreview(bundle)
  const result = await applyMerge(preview, choices)
  return { preview, result }
}

interface Fixture {
  a: DatabaseDump
  b: DatabaseDump
  taskId: string
  subjectId: string
}

/**
 * 模拟两台设备完成一次完整握手：
 * A 导出快照 → B 导入 → B 导出（空增量）→ A 导入，双方互相认识并共享基线。
 */
async function converge(): Promise<Fixture> {
  await asDevice('dev_A')
  const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
  const task = await createTask({ ...taskDraft, subjectId: subject.id })
  const packageA = await roundTripPackage()
  const dumpA = await dumpDatabase()

  await asDevice('dev_B')
  await importBundle(packageA)
  const packageB = await roundTripPackage()
  const dumpB = await dumpDatabase()

  await loadDatabase(dumpA)
  await importBundle(packageB)

  return {
    a: await dumpDatabase(),
    b: dumpB,
    taskId: task.id,
    subjectId: subject.id,
  }
}

function makeTask(id: string, title: string): Task {
  return {
    id,
    title,
    description: '',
    subjectId: null,
    date: '2026-11-27',
    startTime: null,
    estimatedMinutes: 25,
    priority: 'medium',
    status: 'todo',
    source: 'manual',
    knowledgeIds: [],
    completedAt: null,
    completionNote: '',
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
  }
}

beforeEach(async () => {
  await clearAllTables()
})

describe('v3 增量合并包', () => {
  it('两台设备改不同实体时只传变化，并在对方设备增量应用', async () => {
    const fixture = await converge()

    await loadDatabase(fixture.a)
    const subject = await createSubject({ name: '计算机网络', color: '#3a5f8a', description: '' })
    const built = await buildPackage()
    expect(built.manifest.formatVersion).toBe(3)
    expect(built.manifest.mode).toBe('incremental')
    expect(built.manifest.changeCount).toBe(1)
    expect(Object.keys(built.bundle.data).sort()).toEqual(['subjects'])
    expect(built.bundle.data.subjects).toHaveLength(1)
    const dumpAAfterExport = await dumpDatabase()

    await loadDatabase(fixture.b)
    const { preview, result } = await importBundle(built.bundle)
    expect(preview.kind).toBe('incremental')
    expect(preview.changeCount).toBe(1)
    expect(preview.fallbackReason).toBeUndefined()
    expect(result.added).toBe(1)
    expect(await db.subjects.get(subject.id)).toBeTruthy()

    // B 再改另一条实体并导回 A，同样只传 B 的新变化。
    await createTask({ ...taskDraft, title: 'B 新增任务' })
    const back = await roundTripPackage()
    expect(back.manifest.mode).toBe('incremental')
    expect(back.manifest.changeCount).toBe(1)

    await loadDatabase(dumpAAfterExport)
    const inbound = await importBundle(back)
    expect(inbound.preview.kind).toBe('incremental')
    expect(inbound.result.added).toBe(1)
    expect(await db.tasks.filter((task) => task.title === 'B 新增任务').count()).toBe(1)
  })

  it('两边改同一实体时默认保留本机，选择后才采用对方', async () => {
    const fixture = await converge()

    await loadDatabase(fixture.a)
    const current = await getTask(fixture.taskId)
    if (!current) throw new Error('测试任务缺失')
    await updateTaskFromDraft(fixture.taskId, { ...taskDraft, subjectId: current.subjectId, title: 'A 改过' })
    const incoming = await roundTripPackage()

    await loadDatabase(fixture.b)
    await updateTaskFromDraft(fixture.taskId, { ...taskDraft, subjectId: current.subjectId, title: 'B 改过' })
    const { preview, result } = await importBundle(incoming)
    expect(preview.kind).toBe('incremental')
    expect(preview.conflicts).toHaveLength(1)
    expect(preview.conflicts[0].id).toBe(fixture.taskId)
    expect(result.tookRemote).toBe(0)
    expect((await db.tasks.get(fixture.taskId))?.title).toBe('B 改过')

    // 重新回到导入前状态，确认显式选择「采用对方」会写入 A 的版本。
    await loadDatabase(fixture.b)
    await updateTaskFromDraft(fixture.taskId, { ...taskDraft, subjectId: current.subjectId, title: 'B 改过' })
    const chosen = await importBundle(incoming, { [`tasks:${fixture.taskId}`]: 'remote' })
    expect(chosen.result.tookRemote).toBe(1)
    expect((await db.tasks.get(fixture.taskId))?.title).toBe('A 改过')
  })

  it('删除后另一台修改，tombstone 不复活；重复导入幂等', async () => {
    const fixture = await converge()

    await loadDatabase(fixture.a)
    await softDeleteTask(fixture.taskId)
    const incoming = await roundTripPackage()
    expect(incoming.manifest.mode).toBe('incremental')
    expect(incoming.tombstones?.tasks).toContain(fixture.taskId)

    await loadDatabase(fixture.b)
    await updateTaskFromDraft(fixture.taskId, {
      ...taskDraft,
      subjectId: fixture.subjectId,
      title: 'B 本地修改',
    })
    const first = await importBundle(incoming)
    expect(first.preview.deletes.map((item) => item.id)).toContain(fixture.taskId)
    expect(first.result.deleted).toBe(1)
    expect((await db.tasks.get(fixture.taskId))?.deletedAt).not.toBeNull()

    const second = await importBundle(incoming)
    expect(second.preview.alreadyMerged).toBe(true)
    expect(second.preview.changeCount).toBe(0)
    expect(second.result).toEqual({
      added: 0,
      deleted: 0,
      appended: 0,
      keptLocal: 0,
      tookRemote: 0,
    })
  })

  it('seq 出现缺口时自动切回完整对比', async () => {
    const fixture = await converge()

    await loadDatabase(fixture.a)
    await createSubject({ name: '操作系统', color: '#8a5a3a', description: '' })
    const incoming = await roundTripPackage()
    expect(incoming.manifest.mode).toBe('incremental')
    incoming.manifest.changesFromSeq = (incoming.manifest.changesToSeq ?? 0) + 1

    await loadDatabase(fixture.b)
    const { preview, result } = await importBundle(incoming)
    expect(preview.kind).toBe('full')
    expect(preview.fallbackReason).toBe('gap')
    expect(result.added).toBe(1)
    expect(await db.subjects.filter((subject) => subject.name === '操作系统').count()).toBe(1)
  })

  it('同一增量包导入两次，第二次 0 变更', async () => {
    const fixture = await converge()

    await loadDatabase(fixture.a)
    await createSubject({ name: '英语一', color: '#6f7a2f', description: '' })
    const incoming = await roundTripPackage()

    await loadDatabase(fixture.b)
    const first = await importBundle(incoming)
    expect(first.result.added).toBe(1)

    const second = await importBundle(incoming)
    expect(second.preview.alreadyMerged).toBe(true)
    expect(second.preview.adds).toHaveLength(0)
    expect(second.preview.conflicts).toHaveLength(0)
    expect(second.result.added).toBe(0)
  })

  it('1000 条变更可以增量导出并应用', async () => {
    const fixture = await converge()

    await loadDatabase(fixture.a)
    await db.transaction('rw', db.tasks, db.changeLog, db.syncMeta, async (tx) => {
      for (let index = 0; index < 1000; index += 1) {
        const task = makeTask(`bulk-task-${index}`, `批量任务 ${index}`)
        await db.tasks.add(task)
        await appendChange(tx, 'tasks', task.id, 'create')
      }
    })
    const incoming = await roundTripPackage()
    expect(incoming.manifest.mode).toBe('incremental')
    expect(incoming.manifest.changeCount).toBe(1000)

    await loadDatabase(fixture.b)
    const { preview, result } = await importBundle(incoming)
    expect(preview.kind).toBe('incremental')
    expect(preview.adds).toHaveLength(1000)
    expect(result.added).toBe(1000)
    expect(await db.tasks.where('id').startsWith('bulk-task-').count()).toBe(1000)
  }, 60000)

  it('示例重置等非指针写入后强制导出完整快照', async () => {
    const fixture = await converge()
    await loadDatabase(fixture.a)
    await resetToDemoData()
    expect(await getMeta<boolean>('sync.baselineDirty', false)).toBe(true)

    const built = await buildPackage()
    expect(built.manifest.mode).toBe('snapshot')
    expect(built.manifest.changeCount).toBe(0)
  })

  it('v3 包被篡改时整包拒绝，不写任何数据', async () => {
    await asDevice('dev_A')
    await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const built = await buildPackage()
    const entries = unzipSync(built.zip)
    const payload = JSON.parse(new TextDecoder().decode(entries['data.json'])) as {
      records: Record<string, Record<string, Record<string, unknown>>>
    }
    const first = Object.values(payload.records.subjects ?? {})[0]
    if (!first) throw new Error('测试科目缺失')
    first.name = '被篡改'
    entries['data.json'] = strToU8(JSON.stringify(payload))
    const tampered = new File([zipSync(entries) as unknown as BlobPart], 'tampered.studybox')

    await expect(readStudyBoxFile(tampered)).rejects.toThrow('校验失败')
    expect(await db.subjects.filter((subject) => subject.name === '被篡改').count()).toBe(0)
  })

  it('v2 合并包仍按完整对比读取', async () => {
    await asDevice('dev_A')
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const remoteSubject = { ...subject, name: '对方科目', updatedAt: subject.updatedAt + 1000 }
    const bundle: StudyBoxBundle = {
      manifest: {
        format: 'study-desk-studybox',
        formatVersion: 2,
        appVersion: '0.2.0',
        schemaVersion: 3,
        exportedAt: '2026-11-27T00:00:00.000Z',
        sourceDeviceId: 'dev_remote',
        recordCounts: { subjects: 1 },
        checksum: { algorithm: 'FNV-1a', value: 'v2-checksum' },
      },
      data: { subjects: [remoteSubject] },
    }

    const { preview } = await importBundle(bundle)
    expect(preview.kind).toBe('full')
    expect(preview.conflicts).toHaveLength(1)
    expect(await getMeta<string>('sync.lastMergedDevice', '')).toBe('dev_remote')
  })
})