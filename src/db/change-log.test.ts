import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  CHANGE_LOG_BASELINE_KEY,
  SCHEMA_V1_STORES,
  SCHEMA_V2_STORES,
  SCHEMA_V3_STORES,
  SCHEMA_VERSION,
  StudyDeskDatabase,
  clearAllTables,
  db,
} from '@/db/db'
import { createKnowledgeNode, softDeleteKnowledgeSubtree } from '@/db/repositories/knowledge'
import {
  addAttempt,
  createQuestion,
  recordReview,
  softDeleteQuestion,
} from '@/db/repositories/questions'
import {
  finishFocusSession,
  pauseFocusSession,
  resumeFocusSession,
  startFocusSession,
} from '@/db/repositories/sessions'
import { setDefaultFocusMinutes } from '@/db/repositories/settings'
import { createSubject, softDeleteSubject, updateSubject } from '@/db/repositories/subjects'
import {
  createTask,
  restoreTask,
  setTaskStatus,
  softDeleteTask,
  updateTaskFromDraft,
} from '@/db/repositories/tasks'
import { importParsedPlan, parseMarkdownPlan, resolveParsedTasks } from '@/services/markdown-import'
import type { TaskPriority } from '@/types/domain'

const taskDraft = {
  title: '复习遍历',
  description: '',
  subjectId: null,
  date: '2026-11-27',
  startTime: null,
  estimatedMinutes: 25,
  priority: 'medium' as TaskPriority,
  knowledgeIds: [],
}

const knowledgeDraft = {
  subjectId: '',
  parentId: null,
  title: '树',
  summary: '',
  goal: '',
  status: 'learning' as const,
  tags: [],
  notes: '',
}

async function entries() {
  const rows = await db.changeLog.toArray()
  return rows.sort((a, b) => a.seq - b.seq)
}

beforeEach(async () => {
  await clearAllTables()
})

describe('changeLog write contract', () => {
  it('appends one pointer for each single-entity mutation', async () => {
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    let rows = await entries()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      entity: 'subjects',
      entityId: subject.id,
      op: 'create',
      seq: 1,
      schemaVersion: SCHEMA_VERSION,
    })
    expect(rows[0].deviceId).toBeTruthy()

    await updateSubject(subject.id, { name: '数据结构 2', color: '#2f5d50', description: '' })
    rows = await entries()
    expect(rows).toHaveLength(2)
    expect(rows[1]).toMatchObject({
      entity: 'subjects',
      entityId: subject.id,
      op: 'update',
      seq: 2,
    })
  })

  it('records create / update / delete for the task lifecycle', async () => {
    const task = await createTask(taskDraft)
    await updateTaskFromDraft(task.id, { ...taskDraft, title: '复习遍历（改）' })
    await setTaskStatus(task.id, 'done')
    await softDeleteTask(task.id)
    await restoreTask(task.id)

    const rows = await entries()
    expect(rows.map((row) => row.op)).toEqual(['create', 'update', 'update', 'delete', 'update'])
    expect(rows.every((row) => row.entity === 'tasks' && row.entityId === task.id)).toBe(true)
  })

  it('keeps seq contiguous across 100 writes on one device', async () => {
    for (let index = 0; index < 100; index += 1) {
      await createTask({ ...taskDraft, title: `任务 ${index}` })
    }
    const rows = await entries()
    expect(rows).toHaveLength(100)
    expect(rows.map((row) => row.seq)).toEqual(Array.from({ length: 100 }, (_, index) => index + 1))
    expect(new Set(rows.map((row) => row.deviceId)).size).toBe(1)
  })

  it('writes delete pointers when a knowledge subtree is archived', async () => {
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const root = await createKnowledgeNode({ ...knowledgeDraft, subjectId: subject.id })
    const child = await createKnowledgeNode({
      ...knowledgeDraft,
      subjectId: subject.id,
      parentId: root.id,
      title: '二叉树',
    })
    const task = await createTask({ ...taskDraft, knowledgeIds: [child.id] })

    const before = await db.changeLog.count()
    await softDeleteKnowledgeSubtree(root.id)
    const rows = (await entries()).slice(before)

    expect(rows.filter((row) => row.entity === 'knowledgeNodes').map((row) => row.op)).toEqual([
      'delete',
      'delete',
    ])
    expect(rows.filter((row) => row.entity === 'tasks')).toEqual([
      expect.objectContaining({ entityId: task.id, op: 'update' }),
    ])
  })

  it('records question, review item and session mutations', async () => {
    const question = await createQuestion({
      subjectId: null,
      knowledgeIds: [],
      content: '二叉树的层序遍历使用什么结构？',
      userAnswer: '栈',
      correctAnswer: '队列',
      explanation: '需要先进先出。',
      errorType: 'concept',
      source: 'manual',
      dueDate: '2026-11-28',
    })
    let rows = await entries()
    expect(rows.map((row) => [row.entity, row.op])).toEqual([
      ['questions', 'create'],
      ['attempts', 'create'],
      ['reviewItems', 'create'],
    ])

    await addAttempt(question.id, { answer: '队列', isCorrect: false })
    rows = await entries()
    expect(rows.slice(-2).map((row) => [row.entity, row.op])).toEqual([
      ['attempts', 'create'],
      ['reviewItems', 'update'],
    ])

    const reviewItem = (await db.reviewItems.where('targetId').equals(question.id).toArray())[0]
    await recordReview(reviewItem.id, 'ok')
    expect((await entries()).slice(-2).map((row) => [row.entity, row.op])).toEqual([
      ['reviewItems', 'update'],
      ['reviewLogs', 'create'],
    ])

    await softDeleteQuestion(question.id)
    const tail = (await entries()).slice(-2)
    expect(tail.map((row) => [row.entity, row.op])).toEqual([
      ['questions', 'delete'],
      ['reviewItems', 'update'],
    ])

    const session = await startFocusSession({ targetMinutes: 25 })
    await pauseFocusSession(session.id)
    await resumeFocusSession(session.id)
    await finishFocusSession(session.id)
    const sessionRows = (await entries()).filter((row) => row.entity === 'studySessions')
    expect(sessionRows.map((row) => row.op)).toEqual(['create', 'update', 'update', 'update'])
  })

  it('tracks syncable settings only', async () => {
    await setDefaultFocusMinutes(30)
    await setDefaultFocusMinutes(45)
    const rows = await entries()
    expect(rows.map((row) => [row.entity, row.op])).toEqual([
      ['settings', 'create'],
      ['settings', 'update'],
    ])
    expect(rows[0].entityId).toBe('preferences.defaultFocusMinutes')
  })

  it('records plans, imported tasks and created subjects in one import transaction', async () => {
    const parsed = parseMarkdownPlan('## 数据结构\n- [ ] 复习二叉树', { today: '2026-11-27' })
    const resolved = resolveParsedTasks(parsed, {
      existingTasks: [],
      subjects: [],
      knowledgeNodes: [],
    })
    await importParsedPlan(parsed, resolved, { createMissingSubjects: true })

    const rows = await entries()
    expect(rows.filter((row) => row.entity === 'plans').map((row) => row.op)).toEqual(['create'])
    expect(rows.filter((row) => row.entity === 'tasks').map((row) => row.op)).toEqual(['create'])
    expect(rows.filter((row) => row.entity === 'subjects').map((row) => row.op)).toEqual(['create'])
  })

  it('rolls back changeLog together with the business write', async () => {
    await expect(
      db.transaction('rw', db.tasks, db.changeLog, db.syncMeta, async () => {
        await createTask(taskDraft)
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')

    expect(await db.tasks.count()).toBe(0)
    expect(await db.changeLog.count()).toBe(0)
    expect(await db.syncMeta.get('deviceSeq')).toBeUndefined()
  })

  it('records the archived subject and its detached tasks', async () => {
    const subject = await createSubject({ name: '操作系统', color: '#8a5a3a', description: '' })
    const node = await createKnowledgeNode({ ...knowledgeDraft, subjectId: subject.id })
    const task = await createTask({
      ...taskDraft,
      subjectId: subject.id,
      knowledgeIds: [node.id],
    })

    const before = await db.changeLog.count()
    await softDeleteSubject(subject.id)
    const rows = (await entries()).slice(before)

    expect(rows).toContainEqual(
      expect.objectContaining({ entity: 'subjects', entityId: subject.id, op: 'delete' }),
    )
    expect(rows).toContainEqual(
      expect.objectContaining({ entity: 'knowledgeNodes', entityId: node.id, op: 'delete' }),
    )
    expect(rows).toContainEqual(
      expect.objectContaining({ entity: 'tasks', entityId: task.id, op: 'update' }),
    )
  })
})

describe('schema v3 migration', () => {
  it('writes a baseline marker when creating a brand-new database', async () => {
    const name = 'study-desk-fresh-v3-test'
    await Dexie.delete(name)
    const fresh = new StudyDeskDatabase(name)
    try {
      await fresh.open()
      const baseline = await fresh.syncMeta.get(CHANGE_LOG_BASELINE_KEY)
      expect(baseline).toBeTruthy()
      expect(baseline?.value).toMatchObject({ schemaVersion: SCHEMA_VERSION, backfilled: false })
    } finally {
      fresh.close()
      await Dexie.delete(name)
    }
  })

  it('upgrades v2 data to v3 without losing records', async () => {
    const name = 'study-desk-v2-upgrade-test'
    await Dexie.delete(name)

    const legacy = new Dexie(name)
    legacy.version(1).stores(SCHEMA_V1_STORES)
    legacy.version(2).stores(SCHEMA_V2_STORES)
    await legacy.open()
    await legacy.table('subjects').put({
      id: 'sub-legacy',
      name: '旧科目',
      color: '#2f5d50',
      description: '',
      order: 0,
      createdAt: 1,
      updatedAt: 1,
      deletedAt: null,
    })
    await legacy.table('tasks').put({
      ...taskDraft,
      id: 'task-legacy',
      status: 'todo',
      source: 'manual',
      completedAt: null,
      completionNote: '',
      createdAt: 2,
      updatedAt: 2,
      deletedAt: null,
    })
    legacy.close()

    const upgraded = new StudyDeskDatabase(name)
    try {
      await upgraded.open()
      expect(await upgraded.subjects.count()).toBe(1)
      expect(await upgraded.tasks.count()).toBe(1)
      expect((await upgraded.tasks.get('task-legacy'))?.title).toBe('复习遍历')
      // 已有数据不补历史。
      expect(await upgraded.changeLog.count()).toBe(0)
      const baseline = await upgraded.syncMeta.get(CHANGE_LOG_BASELINE_KEY)
      expect(baseline?.value).toMatchObject({ schemaVersion: SCHEMA_VERSION, backfilled: false })
    } finally {
      upgraded.close()
      await Dexie.delete(name)
    }
  })

  it('upgrades v3 to v4 without losing nodes and backfills level/source', async () => {
    const name = 'study-desk-v3-v4-upgrade-test'
    await Dexie.delete(name)

    const legacy = new Dexie(name)
    legacy.version(1).stores(SCHEMA_V1_STORES)
    legacy.version(2).stores(SCHEMA_V2_STORES)
    legacy.version(3).stores(SCHEMA_V3_STORES)
    await legacy.open()

    const baseNode = {
      subjectId: 'sub-1',
      summary: '',
      goal: '',
      tags: [],
      status: 'learning',
      notes: '',
      order: 0,
      createdAt: 3,
      updatedAt: 3,
      deletedAt: null,
    }
    await legacy.table('subjects').put({
      id: 'sub-1',
      name: '数据结构',
      color: '#2f5d50',
      description: '',
      order: 0,
      createdAt: 1,
      updatedAt: 1,
      deletedAt: null,
    })
    // v3 时代允许任意深度：根 → 中 → 深，升级后分别是 chapter / section / legacy。
    await legacy.table('knowledgeNodes').bulkPut([
      { ...baseNode, id: 'kn-root', parentId: null, title: '树' },
      { ...baseNode, id: 'kn-mid', parentId: 'kn-root', title: '二叉树' },
      { ...baseNode, id: 'kn-deep', parentId: 'kn-mid', title: '中序遍历' },
    ])
    legacy.close()

    const upgraded = new StudyDeskDatabase(name)
    try {
      await upgraded.open()
      expect(await upgraded.knowledgeNodes.count()).toBe(3)

      const root = await upgraded.knowledgeNodes.get('kn-root')
      const mid = await upgraded.knowledgeNodes.get('kn-mid')
      const deep = await upgraded.knowledgeNodes.get('kn-deep')

      expect(root).toMatchObject({ level: 'chapter', source: 'manual' })
      expect(mid).toMatchObject({ level: 'section', source: 'manual' })
      // 旧深层节点只标记 legacy，不会被自动提升或删除。
      expect(deep).toMatchObject({ level: 'legacy', source: 'manual' })
      expect(deep?.parentId).toBe('kn-mid')

      // 新表存在且为空，没有其它数据被清空。
      expect(await upgraded.masteryAssessments.count()).toBe(0)
      expect(await upgraded.subjects.count()).toBe(1)
    } finally {
      upgraded.close()
      await Dexie.delete(name)
    }
  })
})
