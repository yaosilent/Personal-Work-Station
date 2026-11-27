import { beforeEach, describe, expect, it } from 'vitest'
import { db, clearAllTables } from '@/db/db'
import {
  createKnowledgeNode,
  getKnowledgeNode,
  getMasteryEvidence,
  importOutline,
  listKnowledgeNodes,
  listMasteryAssessments,
  promoteKnowledgeToSection,
  setKnowledgeStatus,
  setKnowledgeStatusWithAssessment,
  softDeleteKnowledgeSubtree,
  updateKnowledgeNode,
} from '@/db/repositories/knowledge'
import { createSubject, getSubject, softDeleteSubject } from '@/db/repositories/subjects'
import {
  createTask,
  getTask,
  listOverdueTasks,
  listTasksByDate,
  restoreTask,
  softDeleteTask,
} from '@/db/repositories/tasks'
import type { KnowledgeNode } from '@/types/domain'

async function seed() {
  const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
  const root = await createKnowledgeNode({
    subjectId: subject.id,
    parentId: null,
    title: '树',
    summary: '',
    goal: '',
    status: 'learning',
    tags: [],
    notes: '',
  })
  const child = await createKnowledgeNode({
    subjectId: subject.id,
    parentId: root.id,
    title: '二叉树',
    summary: '',
    goal: '',
    status: 'learning',
    tags: [],
    notes: '',
  })
  // 模拟 v3 遗留的第三层节点：新模型不允许新建，这里直接写入 legacy 记录。
  const grandchild: KnowledgeNode = {
    id: 'kn_legacy_grandchild',
    subjectId: subject.id,
    parentId: child.id,
    title: '遍历',
    summary: '',
    goal: '',
    status: 'consolidating',
    tags: [],
    notes: '',
    order: 0,
    level: 'legacy',
    source: 'manual',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    deletedAt: null,
  }
  await db.knowledgeNodes.add(grandchild)
  const other = await createKnowledgeNode({
    subjectId: subject.id,
    parentId: null,
    title: '图',
    summary: '',
    goal: '',
    status: 'not_started',
    tags: [],
    notes: '',
  })
  const task = await createTask({
    title: '复习遍历',
    description: '',
    subjectId: subject.id,
    date: '2026-11-26',
    startTime: null,
    estimatedMinutes: 25,
    priority: 'high',
    knowledgeIds: [child.id, other.id],
  })
  return { subject, root, child, grandchild, other, task }
}

beforeEach(async () => {
  await clearAllTables()
})

describe('subject repository', () => {
  it('archives the subject, its knowledge subtree, and detaches tasks without deleting them', async () => {
    const { subject, root, child, grandchild, other, task } = await seed()

    await softDeleteSubject(subject.id)

    expect(await getSubject(subject.id)).toBeNull()
    expect(await getKnowledgeNode(root.id)).toBeNull()
    expect(await getKnowledgeNode(child.id)).toBeNull()
    expect(await getKnowledgeNode(grandchild.id)).toBeNull()
    expect(await getKnowledgeNode(other.id)).toBeNull()
    expect(await listKnowledgeNodes(subject.id)).toHaveLength(0)

    const kept = await getTask(task.id)
    expect(kept).not.toBeNull()
    expect(kept?.subjectId).toBeNull()
    expect(kept?.knowledgeIds).toEqual([])
    expect(kept?.title).toBe('复习遍历')
  })
})

describe('knowledge repository', () => {
  it('deletes only the selected subtree and strips those ids from tasks', async () => {
    const { child, grandchild, other, task } = await seed()

    await softDeleteKnowledgeSubtree(child.id)

    expect(await getKnowledgeNode(child.id)).toBeNull()
    expect(await getKnowledgeNode(grandchild.id)).toBeNull()
    expect((await getKnowledgeNode(other.id))?.title).toBe('图')
    expect((await getTask(task.id))?.knowledgeIds).toEqual([other.id])
  })
})

describe('knowledge status update', () => {
  it('changes only the status and appends a changeLog pointer in the same transaction', async () => {
    const { child } = await seed()
    const before = await db.changeLog.count()

    const updated = await setKnowledgeStatus(child.id, 'mastered')

    expect(updated.status).toBe('mastered')
    expect((await getKnowledgeNode(child.id))?.status).toBe('mastered')
    expect((await getKnowledgeNode(child.id))?.title).toBe('二叉树')
    // 一次改档位会同时写：节点 update + 评估 create 两条指针。
    expect(await db.changeLog.count()).toBe(before + 2)
  })
})

describe('mastery assessments', () => {
  it('appends a manual assessment whenever the status changes', async () => {
    const { child } = await seed()
    await setKnowledgeStatus(child.id, 'mastered')

    const rows = await listMasteryAssessments(child.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      fromStatus: 'learning',
      toStatus: 'mastered',
      source: 'manual',
    })
    expect(rows[0].evidence).not.toBeNull()

    // 相同档位不产生新记录，也不覆盖历史。
    await setKnowledgeStatus(child.id, 'mastered')
    expect(await listMasteryAssessments(child.id)).toHaveLength(1)
  })

  it('records the source when a status edit happens through updateKnowledgeNode', async () => {
    const { child } = await seed()
    await updateKnowledgeNode(child.id, {
      subjectId: child.subjectId,
      parentId: child.parentId,
      title: child.title,
      summary: '',
      goal: '',
      status: 'consolidating',
      tags: [],
      notes: '',
    })

    const rows = await listMasteryAssessments(child.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ toStatus: 'consolidating', source: 'manual' })
  })

  it('keeps AI confirmation provenance and never rewrites older rows', async () => {
    const { child } = await seed()
    const evidence = await getMasteryEvidence(child.id)
    expect(evidence).toEqual({
      attempts: 0,
      correct: 0,
      correctRate: null,
      wrongQuestionCount: 0,
      lastReviewedAt: null,
    })

    await setKnowledgeStatusWithAssessment({
      knowledgeId: child.id,
      fromStatus: child.status,
      toStatus: 'mastered',
      source: 'ai-confirmed',
      rationale: '连续做对 5 题',
      evidence: { ...evidence, attempts: 5, correct: 5, correctRate: 1 },
      ai: { isMock: true, model: 'mock-1', confidence: 'medium' },
    })

    const rows = await listMasteryAssessments(child.id)
    expect(rows[0]).toMatchObject({
      source: 'ai-confirmed',
      rationale: '连续做对 5 题',
      ai: { isMock: true, model: 'mock-1', confidence: 'medium' },
    })
    expect((await getKnowledgeNode(child.id))?.status).toBe('mastered')
    expect(await db.masteryAssessments.count()).toBe(1)
  })
})

describe('knowledge three-level model', () => {
  const nodeDraft = {
    subjectId: '',
    parentId: null,
    title: '新节点',
    summary: '',
    goal: '',
    status: 'not_started' as const,
    tags: [],
    notes: '',
  }

  it('marks roots as chapters and children of a chapter as sections', async () => {
    const { root, child } = await seed()
    expect(root.level).toBe('chapter')
    expect(child.level).toBe('section')
  })

  it('refuses to create a fourth level under a section', async () => {
    const { child } = await seed()
    await expect(
      createKnowledgeNode({ ...nodeDraft, subjectId: child.subjectId, parentId: child.id }),
    ).rejects.toThrow(/小章节即学习单元/)
  })

  it('keeps a legacy node read-only at the level layer', async () => {
    const { grandchild } = await seed()
    await expect(
      updateKnowledgeNode(grandchild.id, {
        ...nodeDraft,
        subjectId: grandchild.subjectId,
        parentId: null,
        title: grandchild.title,
      }),
    ).rejects.toThrow(/旧层级/)
  })

  it('promotes a legacy node under its nearest chapter', async () => {
    const { grandchild, root } = await seed()
    const promoted = await promoteKnowledgeToSection(grandchild.id)

    expect(promoted.level).toBe('section')
    expect(promoted.parentId).toBe(root.id)
    expect((await getKnowledgeNode(grandchild.id))?.level).toBe('section')
  })
})

describe('outline import', () => {
  it('creates two levels once, then reuses identical titles instead of duplicating', async () => {
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const plan = [
      { title: '线性表', sections: ['顺序表', '链表'] },
      { title: '树', sections: ['二叉树'] },
    ]

    const first = await importOutline(subject.id, plan)
    expect(first).toEqual({ chaptersCreated: 2, sectionsCreated: 3, reused: 0 })

    const nodes = await listKnowledgeNodes(subject.id)
    expect(nodes).toHaveLength(5)
    expect(nodes.every((node) => node.source === 'outline')).toBe(true)
    const chapter = nodes.find((node) => node.title === '线性表')
    expect(nodes.find((node) => node.title === '顺序表')?.parentId).toBe(chapter?.id)

    const second = await importOutline(subject.id, plan)
    expect(second).toEqual({ chaptersCreated: 0, sectionsCreated: 0, reused: 5 })
    expect(await listKnowledgeNodes(subject.id)).toHaveLength(5)
  })

  it('rejects an archived subject without writing anything', async () => {
    const subject = await createSubject({ name: '已归档', color: '#8a8578', description: '' })
    await softDeleteSubject(subject.id)

    await expect(importOutline(subject.id, [{ title: '章节', sections: [] }])).rejects.toThrow(
      /科目不存在或已归档/,
    )
  })
})

describe('task soft delete', () => {
  it('hides deleted tasks from lists and can restore them', async () => {
    const { task } = await seed()

    await softDeleteTask(task.id)
    expect(await getTask(task.id)).toBeNull()
    expect(await listTasksByDate('2026-11-26')).toHaveLength(0)
    expect(await listOverdueTasks('2026-11-27')).toHaveLength(0)

    await restoreTask(task.id)
    const restored = await getTask(task.id)
    expect(restored?.deletedAt).toBeNull()
    expect(await listTasksByDate('2026-11-26')).toHaveLength(1)
  })
})
