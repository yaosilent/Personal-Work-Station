import { beforeEach, describe, expect, it } from 'vitest'
import { clearAllTables, db } from '@/db/db'
import { setMeta } from '@/db/repositories/meta'
import { createSubject } from '@/db/repositories/subjects'
import { createKnowledgeNode, listKnowledgeNodes, softDeleteKnowledgeSubtree, updateKnowledgeNode } from '@/db/repositories/knowledge'
import { buildMergePackage, readStudyBoxFile, restoreStudyBox, type StudyBoxBundle, type StudyBoxManifest } from '@/services/studybox'
import { applyMerge, buildMergePreview } from '@/services/sync'

type DatabaseDump = Record<string, unknown[]>

async function dumpDatabase(): Promise<DatabaseDump> {
  const dump: DatabaseDump = {}
  for (const table of db.tables) dump[table.name] = await table.toArray()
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

async function roundTrip(): Promise<StudyBoxBundle> {
  const built = await buildMergePackage()
  return readStudyBoxFile(new File([built.zip as unknown as BlobPart], 'sync.studybox'))
}

async function importBundle(bundle: StudyBoxBundle) {
  const preview = await buildMergePreview(bundle)
  const result = await applyMerge(preview, {})
  return { preview, result }
}

const nodeDraft = {
  summary: '',
  goal: '',
  status: 'learning' as const,
  tags: [] as string[],
  notes: '',
}

/** 只保留“从根可达”的活节点，模拟知识页实际渲染出来的内容。 */
function reachableActiveIds(nodes: Awaited<ReturnType<typeof listKnowledgeNodes>>): Set<string> {
  const byParent = new Map<string | null, string[]>()
  const byId = new Map(nodes.map((node) => [node.id, node]))
  for (const node of nodes) {
    byParent.set(node.parentId, [...(byParent.get(node.parentId) ?? []), node.id])
  }
  const reached = new Set<string>()
  const queue = [...(byParent.get(null) ?? [])]
  while (queue.length > 0) {
    const id = queue.shift()!
    if (reached.has(id) || !byId.has(id)) continue
    reached.add(id)
    queue.push(...(byParent.get(id) ?? []))
  }
  return reached
}

beforeEach(async () => {
  await clearAllTables()
})

describe('知识点删除 + 合并导入后的树一致性', () => {
  it('删除子树后导入对端的新子节点，不留活孤儿', async () => {
    // PC 端建立科目与父/子节点并导出快照。
    await asDevice('dev_pc')
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const root = await createKnowledgeNode({
      ...nodeDraft,
      subjectId: subject.id,
      parentId: null,
      title: '数据结构',
    })
    const child = await createKnowledgeNode({
      ...nodeDraft,
      subjectId: subject.id,
      parentId: root.id,
      title: '二叉树遍历',
    })
    const snapshot = await roundTrip()
    const pcDump = await dumpDatabase()

    // 手机端导入快照。
    await asDevice('dev_phone')
    await importBundle(snapshot)
    const phoneAck = await roundTrip()

    // 手机上删除整棵子树。
    await softDeleteKnowledgeSubtree(root.id)
    expect(await listKnowledgeNodes(subject.id)).toHaveLength(0)
    const phoneDump = await dumpDatabase()

    // PC 端先接收手机的 ack 包（互相认识并推进游标），再在旧父节点下新建子节点。
    await loadDatabase(pcDump)
    await importBundle(phoneAck)
    await createKnowledgeNode({
      ...nodeDraft,
      subjectId: subject.id,
      parentId: root.id,
      title: '红黑树',
    })
    const incoming = await roundTrip()
    expect(incoming.manifest.mode).toBe('incremental')

    // 手机导入：父节点已删，新子节点不能以“活孤儿”形式留在库里。
    await loadDatabase(phoneDump)
    await importBundle(incoming)
    const active = await listKnowledgeNodes(subject.id)
    expect(active).toHaveLength(0)
    expect(reachableActiveIds(active).size).toBe(active.length)

    const stored = await db.knowledgeNodes.get(child.id)
    expect(stored?.deletedAt).not.toBeNull()
    const newChild = (await db.knowledgeNodes.toArray()).find((node) => node.title === '红黑树')
    expect(newChild?.deletedAt).not.toBeNull()
  })

  it('对端仍持有旧父节点时，本机 tombstone 不复活', async () => {
    await asDevice('dev_pc')
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const root = await createKnowledgeNode({
      ...nodeDraft,
      subjectId: subject.id,
      parentId: null,
      title: '数据结构',
    })
    const snapshot = await roundTrip()
    const pcDump = await dumpDatabase()

    await asDevice('dev_phone')
    await importBundle(snapshot)
    const phoneAck = await roundTrip()
    await softDeleteKnowledgeSubtree(root.id)
    const phoneDump = await dumpDatabase()

    // PC 端修改同一节点标题，做成增量包。
    await loadDatabase(pcDump)
    await importBundle(phoneAck)
    await updateKnowledgeNode(root.id, {
      ...nodeDraft,
      subjectId: subject.id,
      parentId: null,
      title: '数据结构（PC 改）',
    })
    const incoming = await roundTrip()

    await loadDatabase(phoneDump)
    await importBundle(incoming)
    const stored = await db.knowledgeNodes.get(root.id)
    expect(stored?.deletedAt).not.toBeNull()
    expect(await listKnowledgeNodes(subject.id)).toHaveLength(0)
  })

  it('恢复含孤儿的完整备份时自动清理，不把坏树写回', async () => {
    await asDevice('dev_a')
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const root = await createKnowledgeNode({
      ...nodeDraft,
      subjectId: subject.id,
      parentId: null,
      title: '数据结构',
    })
    const child = await createKnowledgeNode({
      ...nodeDraft,
      subjectId: subject.id,
      parentId: root.id,
      title: '二叉树遍历',
    })
    const data = await dumpDatabase()
    // 构造一个「父级已归档、子节点仍活」的坏备份。
    data.knowledgeNodes = data.knowledgeNodes.map((row) => {
      const node = row as { id: string; deletedAt: number | null }
      return node.id === root.id ? { ...node, deletedAt: Date.now(), updatedAt: Date.now() } : node
    })
    const manifest: StudyBoxManifest = {
      format: 'study-desk-studybox',
      formatVersion: 1,
      appVersion: '0.2.0',
      schemaVersion: 3,
      exportedAt: new Date().toISOString(),
      sourceDeviceId: 'dev_a',
      recordCounts: {},
      checksum: { algorithm: 'SHA-256', value: 'unused' },
    }

    await restoreStudyBox({ manifest, data })
    expect(await listKnowledgeNodes(subject.id)).toHaveLength(0)
    expect((await db.knowledgeNodes.get(child.id))?.deletedAt).not.toBeNull()
  })
})