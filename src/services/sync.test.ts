import { beforeEach, describe, expect, it } from 'vitest'
import { db, clearAllTables } from '@/db/db'
import { createSubject } from '@/db/repositories/subjects'
import { createKnowledgeNode } from '@/db/repositories/knowledge'
import { createTask, getTask } from '@/db/repositories/tasks'
import { applyMerge, buildMergePreview } from '@/services/sync'
import type { StudyBoxBundle, StudyBoxManifest } from '@/services/studybox'
import type { Attempt, Task } from '@/types/domain'

const manifest: StudyBoxManifest = {
  format: 'study-desk-studybox',
  formatVersion: 2,
  appVersion: '0.1.0',
  schemaVersion: 2,
  exportedAt: '2026-11-26T12:00:00.000Z',
  sourceDeviceId: 'dev_remote',
  recordCounts: {},
  checksum: { algorithm: 'FNV-1a', value: 'test-checksum' },
}

function bundle(data: Record<string, unknown[]>): StudyBoxBundle {
  return { manifest, data }
}

beforeEach(async () => {
  await clearAllTables()
})

describe('merge preview and apply', () => {
  it('classifies adds, deletions, conflicts, appends, and identical rows', async () => {
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const deleted = await createTask({
      title: '会被对方删除',
      description: '',
      subjectId: subject.id,
      date: '2026-11-26',
      startTime: null,
      estimatedMinutes: 25,
      priority: 'medium',
      knowledgeIds: [],
    })
    const equal = await createTask({
      title: '两边一样',
      description: '',
      subjectId: subject.id,
      date: '2026-11-26',
      startTime: null,
      estimatedMinutes: 25,
      priority: 'medium',
      knowledgeIds: [],
    })
    const attempt: Attempt = {
      id: 'attempt_remote',
      questionId: 'question_remote',
      answer: 'A',
      isCorrect: false,
      durationSeconds: 30,
      createdAt: 10,
    }

    const remoteSubject = {
      ...subject,
      description: '对方改过',
      updatedAt: subject.updatedAt + 1000,
    }
    const remoteDeleted: Task = { ...deleted, deletedAt: 5000, updatedAt: 5000 }
    const remoteNew: Task = {
      ...equal,
      id: 'task_remote_new',
      title: '对方新增',
      createdAt: 20,
      updatedAt: 20,
    }

    const preview = await buildMergePreview(
      bundle({
        subjects: [remoteSubject],
        tasks: [remoteDeleted, equal, remoteNew],
        attempts: [attempt],
      }),
    )

    expect(preview.adds.map((item) => item.id)).toContain('task_remote_new')
    expect(preview.deletes.map((item) => item.id)).toContain(deleted.id)
    expect(preview.conflicts.map((item) => item.id)).toContain(subject.id)
    expect(preview.appends.map((item) => item.id)).toContain('attempt_remote')
    expect(preview.skipped).toBeGreaterThanOrEqual(1)
    expect(preview.sourceDeviceId).toBe('dev_remote')
  })

  it('applies the user choices inside one merge and is idempotent on re-import', async () => {
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const remoteSubject = {
      ...subject,
      name: '数据结构（对方）',
      updatedAt: subject.updatedAt + 1000,
    }
    const remoteTask: Task = {
      id: 'task_remote_new',
      title: '对方新增',
      description: '',
      subjectId: subject.id,
      date: '2026-11-27',
      startTime: null,
      estimatedMinutes: 30,
      priority: 'high',
      status: 'todo',
      source: 'manual',
      knowledgeIds: [],
      completedAt: null,
      completionNote: '',
      createdAt: 20,
      updatedAt: 20,
      deletedAt: null,
    }
    const remoteAttempt: Attempt = {
      id: 'attempt_remote',
      questionId: 'question_remote',
      answer: 'A',
      isCorrect: true,
      durationSeconds: 30,
      createdAt: 10,
    }
    const remote = bundle({
      subjects: [remoteSubject],
      tasks: [remoteTask],
      attempts: [remoteAttempt],
    })

    const preview = await buildMergePreview(remote)
    const result = await applyMerge(preview, { [`subjects:${subject.id}`]: 'remote' })
    expect(result.added).toBe(1)
    expect(result.tookRemote).toBe(1)
    expect(result.appended).toBe(1)

    const second = await buildMergePreview(remote)
    expect(second.conflicts).toHaveLength(0)
    expect(second.adds).toHaveLength(0)
    expect(second.appends).toHaveLength(0)
    const secondResult = await applyMerge(second, {})
    expect(secondResult).toEqual({ added: 0, deleted: 0, appended: 0, keptLocal: 0, tookRemote: 0 })
  })

  it('keeps a local conflict when the user skips it', async () => {
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const remoteSubject = { ...subject, name: '对方名字', updatedAt: subject.updatedAt + 1000 }

    const preview = await buildMergePreview(bundle({ subjects: [remoteSubject] }))
    const result = await applyMerge(preview, {})
    expect(result.tookRemote).toBe(0)
    expect(result.keptLocal).toBe(0)
    expect(result.added).toBe(0)
  })

  it('ignores object key order when deciding whether records are identical', async () => {
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const reordered = Object.fromEntries(Object.entries(subject).reverse())
    const preview = await buildMergePreview(bundle({ subjects: [reordered] }))
    expect(preview.conflicts).toHaveLength(0)
    expect(preview.skipped).toBe(1)
  })

  it('cascades deletion to a knowledge subtree and clears task references', async () => {
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const parent = await createKnowledgeNode({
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
      parentId: parent.id,
      title: '二叉树遍历',
      summary: '',
      goal: '',
      status: 'learning',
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
      priority: 'medium',
      knowledgeIds: [child.id],
    })

    const deletedSubject = { ...subject, deletedAt: 5000, updatedAt: 5000 }
    const preview = await buildMergePreview(bundle({ subjects: [deletedSubject] }))
    await applyMerge(preview, {})

    const nodes = await db.knowledgeNodes.toArray()
    expect(nodes.every((node) => node.deletedAt !== null)).toBe(true)
    const nextTask = await getTask(task.id)
    expect(nextTask?.knowledgeIds).toEqual([])
    expect(nextTask?.subjectId).toBeNull()
  })
})
