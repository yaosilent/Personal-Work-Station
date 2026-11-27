import { appendChange, CHANGE_LOG_TABLES } from '@/db/change-log'
import { db } from '@/db/db'
import { createId } from '@/db/id'
import { knowledgeDraftSchema, type KnowledgeDraft } from '@/db/validation'
import { AppError } from '@/utils/errors'
import type { KnowledgeNode, KnowledgeStatus } from '@/types/domain'

const isActive = (node: KnowledgeNode) => node.deletedAt === null

export async function listKnowledgeNodes(subjectId?: string): Promise<KnowledgeNode[]> {
  const nodes = subjectId
    ? await db.knowledgeNodes.where('subjectId').equals(subjectId).toArray()
    : await db.knowledgeNodes.toArray()
  return nodes.filter(isActive).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
}

export async function getKnowledgeNode(id: string): Promise<KnowledgeNode | null> {
  const node = await db.knowledgeNodes.get(id)
  return node && isActive(node) ? node : null
}

export async function createKnowledgeNode(draft: KnowledgeDraft): Promise<KnowledgeNode> {
  const parsed = knowledgeDraftSchema.parse(draft)
  if (parsed.parentId) {
    const parent = await getKnowledgeNode(parsed.parentId)
    if (!parent) throw new AppError('父级知识点不存在或已删除')
    if (parent.subjectId !== parsed.subjectId) throw new AppError('父级知识点必须属于同一科目')
  }
  const siblings = (await listKnowledgeNodes(parsed.subjectId)).filter(
    (node) => node.parentId === parsed.parentId,
  )
  const now = Date.now()
  const node: KnowledgeNode = {
    id: createId('kn'),
    subjectId: parsed.subjectId,
    parentId: parsed.parentId,
    title: parsed.title,
    summary: parsed.summary,
    goal: parsed.goal,
    status: parsed.status,
    tags: parsed.tags,
    notes: parsed.notes,
    order: siblings.length,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }
  await db.transaction('rw', db.knowledgeNodes, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.knowledgeNodes.add(node)
    await appendChange(tx, 'knowledgeNodes', node.id, 'create')
  })
  return node
}

export async function updateKnowledgeNode(
  id: string,
  draft: KnowledgeDraft,
): Promise<KnowledgeNode> {
  const parsed = knowledgeDraftSchema.parse(draft)
  const current = await db.knowledgeNodes.get(id)
  if (!current || current.deletedAt !== null) throw new AppError('知识点不存在或已删除')
  if (parsed.parentId === id) throw new AppError('知识点不能作为自己的父级')
  if (parsed.parentId) {
    const parent = await getKnowledgeNode(parsed.parentId)
    if (!parent) throw new AppError('父级知识点不存在或已删除')
    if (parent.subjectId !== current.subjectId) throw new AppError('暂不支持跨科目移动知识点')
  }
  const next: KnowledgeNode = {
    ...current,
    title: parsed.title,
    summary: parsed.summary,
    goal: parsed.goal,
    status: parsed.status,
    tags: parsed.tags,
    notes: parsed.notes,
    updatedAt: Date.now(),
  }
  await db.transaction('rw', db.knowledgeNodes, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.knowledgeNodes.put(next)
    await appendChange(tx, 'knowledgeNodes', next.id, 'update')
  })
  return next
}

/**
 * 只改掌握档位，不动标题/笔记等字段。
 * 第 6 期会扩展为「档位 + 只追加评估记录」同事务（setKnowledgeStatusWithAssessment）。
 */
export async function setKnowledgeStatus(
  id: string,
  status: KnowledgeStatus,
): Promise<KnowledgeNode> {
  const current = await db.knowledgeNodes.get(id)
  if (!current || current.deletedAt !== null) throw new AppError('知识点不存在或已删除')
  if (current.status === status) return current
  const next: KnowledgeNode = { ...current, status, updatedAt: Date.now() }
  await db.transaction('rw', db.knowledgeNodes, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.knowledgeNodes.put(next)
    await appendChange(tx, 'knowledgeNodes', next.id, 'update')
  })
  return next
}

export async function countDescendants(id: string): Promise<number> {
  const nodes = await db.knowledgeNodes.toArray()
  const childrenByParent = new Map<string, KnowledgeNode[]>()
  for (const node of nodes) {
    if (node.deletedAt !== null || !node.parentId) continue
    const siblings = childrenByParent.get(node.parentId) ?? []
    siblings.push(node)
    childrenByParent.set(node.parentId, siblings)
  }
  let count = 0
  const queue = [...(childrenByParent.get(id) ?? [])]
  while (queue.length > 0) {
    const node = queue.shift()!
    count += 1
    queue.push(...(childrenByParent.get(node.id) ?? []))
  }
  return count
}

/** 软删除整棵子树，并从任务的多对多关联中移除这些节点。 */
export async function softDeleteKnowledgeSubtree(id: string): Promise<void> {
  await db.transaction('rw', db.knowledgeNodes, db.tasks, ...CHANGE_LOG_TABLES, async (tx) => {
    const now = Date.now()
    const nodes = await db.knowledgeNodes.toArray()
    const childrenByParent = new Map<string, KnowledgeNode[]>()
    for (const node of nodes) {
      if (!node.parentId || node.deletedAt !== null) continue
      const siblings = childrenByParent.get(node.parentId) ?? []
      siblings.push(node)
      childrenByParent.set(node.parentId, siblings)
    }
    const targets: KnowledgeNode[] = []
    const queue = [id]
    while (queue.length > 0) {
      const currentId = queue.shift()!
      const node = nodes.find((candidate) => candidate.id === currentId)
      if (node && node.deletedAt === null) targets.push(node)
      queue.push(...(childrenByParent.get(currentId) ?? []).map((child) => child.id))
    }
    if (targets.length === 0) return
    const targetIds = new Set(targets.map((node) => node.id))
    await db.knowledgeNodes.bulkPut(
      targets.map((node) => ({ ...node, deletedAt: now, updatedAt: now })),
    )
    for (const node of targets) {
      await appendChange(tx, 'knowledgeNodes', node.id, 'delete')
    }

    const tasks = await db.tasks.toArray()
    const affected = tasks.filter(
      (task) =>
        task.deletedAt === null &&
        task.knowledgeIds.some((knowledgeId) => targetIds.has(knowledgeId)),
    )
    if (affected.length > 0) {
      await db.tasks.bulkPut(
        affected.map((task) => ({
          ...task,
          knowledgeIds: task.knowledgeIds.filter((knowledgeId) => !targetIds.has(knowledgeId)),
          updatedAt: now,
        })),
      )
      for (const task of affected) {
        await appendChange(tx, 'tasks', task.id, 'update')
      }
    }
  })
}

export async function listTasksLinkedToKnowledge(id: string) {
  const tasks = await db.tasks.where('knowledgeIds').equals(id).toArray()
  return tasks.filter((task) => task.deletedAt === null)
}
