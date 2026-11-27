import { beforeEach, describe, expect, it } from 'vitest'
import { db, clearAllTables } from '@/db/db'
import {
  createKnowledgeNode,
  getKnowledgeNode,
  listKnowledgeNodes,
  setKnowledgeStatus,
  softDeleteKnowledgeSubtree,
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
  const grandchild = await createKnowledgeNode({
    subjectId: subject.id,
    parentId: child.id,
    title: '遍历',
    summary: '',
    goal: '',
    status: 'consolidating',
    tags: [],
    notes: '',
  })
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
    expect(await db.changeLog.count()).toBe(before + 1)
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
