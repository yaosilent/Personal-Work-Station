import { db } from '@/db/db'
import { createId } from '@/db/id'
import { subjectDraftSchema, type SubjectDraft } from '@/db/validation'
import { AppError } from '@/utils/errors'
import type { Subject } from '@/types/domain'

const isActive = (subject: Subject) => subject.deletedAt === null

export async function listSubjects(): Promise<Subject[]> {
  const subjects = await db.subjects.toArray()
  return subjects
    .filter(isActive)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
}

export async function getSubject(id: string): Promise<Subject | null> {
  const subject = await db.subjects.get(id)
  return subject && isActive(subject) ? subject : null
}

export async function createSubject(draft: SubjectDraft): Promise<Subject> {
  const parsed = subjectDraftSchema.parse(draft)
  const existing = await listSubjects()
  if (existing.some((subject) => subject.name === parsed.name)) {
    throw new AppError('已存在同名科目')
  }
  const now = Date.now()
  const subject: Subject = {
    id: createId('sub'),
    name: parsed.name,
    color: parsed.color,
    description: parsed.description,
    order: existing.length,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }
  await db.subjects.add(subject)
  return subject
}

export async function updateSubject(id: string, draft: SubjectDraft): Promise<Subject> {
  const parsed = subjectDraftSchema.parse(draft)
  const current = await db.subjects.get(id)
  if (!current || current.deletedAt !== null) throw new AppError('科目不存在或已删除')
  const duplicated = await listSubjects()
  if (duplicated.some((subject) => subject.name === parsed.name && subject.id !== id)) {
    throw new AppError('已存在同名科目')
  }
  const next: Subject = {
    ...current,
    name: parsed.name,
    color: parsed.color,
    description: parsed.description,
    updatedAt: Date.now(),
  }
  await db.subjects.put(next)
  return next
}

/**
 * 归档科目：
 * - 科目及其知识点软删除；
 * - 任务保留，但解除科目，并移除指向已归档知识点的关联。
 * 全程在同一事务内完成，避免半完成状态。
 */
export async function softDeleteSubject(id: string): Promise<void> {
  await db.transaction('rw', db.subjects, db.knowledgeNodes, db.tasks, async () => {
    const now = Date.now()
    const subject = await db.subjects.get(id)
    if (!subject || subject.deletedAt !== null) return

    const nodes = await db.knowledgeNodes.where('subjectId').equals(id).toArray()
    const nodeIds = new Set(nodes.map((node) => node.id))

    await db.subjects.put({ ...subject, deletedAt: now, updatedAt: now })
    if (nodes.length > 0) {
      await db.knowledgeNodes.bulkPut(
        nodes.map((node) => ({ ...node, deletedAt: node.deletedAt ?? now, updatedAt: now })),
      )
    }

    const tasks = await db.tasks.toArray()
    const affected = tasks.filter(
      (task) =>
        task.deletedAt === null &&
        (task.subjectId === id || task.knowledgeIds.some((knowledgeId) => nodeIds.has(knowledgeId))),
    )
    if (affected.length > 0) {
      await db.tasks.bulkPut(
        affected.map((task) => ({
          ...task,
          subjectId: task.subjectId === id ? null : task.subjectId,
          knowledgeIds: task.knowledgeIds.filter((knowledgeId) => !nodeIds.has(knowledgeId)),
          updatedAt: now,
        })),
      )
    }
  })
}
