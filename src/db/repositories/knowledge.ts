import { appendChange, CHANGE_LOG_TABLES } from '@/db/change-log'
import { db } from '@/db/db'
import { createId } from '@/db/id'
import { knowledgeDraftSchema, type KnowledgeDraft } from '@/db/validation'
import { assignMissingKnowledgeLevels } from '@/domain/knowledge'
import { normalizeOutlineTitle } from '@/domain/outline'
import { AppError } from '@/utils/errors'
import type { Transaction } from 'dexie'
import type {
  KnowledgeLevel,
  KnowledgeNode,
  KnowledgeSource,
  KnowledgeStatus,
  MasteryAssessment,
  MasteryConfidence,
  MasteryEvidenceSnapshot,
  MasterySource,
} from '@/types/domain'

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

/**
 * 新建知识节点：科目 → 大章节 → 小章节，最多三层。
 * - 父级为空 → `chapter`；
 * - 父级必须是大章节，新节点为 `section`；
 * - 不允许在小章节或旧层级节点下继续建子级。
 */
export async function createKnowledgeNode(
  draft: KnowledgeDraft,
  options: { source?: KnowledgeSource } = {},
): Promise<KnowledgeNode> {
  const parsed = knowledgeDraftSchema.parse(draft)
  let level: KnowledgeLevel = 'chapter'
  if (parsed.parentId) {
    const parent = await getKnowledgeNode(parsed.parentId)
    if (!parent) throw new AppError('父级知识点不存在或已删除')
    if (parent.subjectId !== parsed.subjectId) throw new AppError('父级知识点必须属于同一科目')
    if (parent.level !== 'chapter') {
      throw new AppError('小章节即学习单元，不能再建下一级；请把内容写进笔记或拆成新的大章节')
    }
    level = 'section'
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
    level,
    source: options.source ?? 'manual',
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

  const siblings = await listKnowledgeNodes(current.subjectId)
  const hasChildren = siblings.some((node) => node.parentId === current.id)

  let level: KnowledgeLevel = current.level
  if (current.level === 'legacy') {
    // 旧层级节点的层级只读，避免一次编辑就悄悄改动旧结构。
    if (parsed.parentId !== current.parentId) {
      throw new AppError('旧层级节点不能直接改层级，请使用「提升为小章节」')
    }
    level = 'legacy'
  } else if (parsed.parentId === null) {
    level = 'chapter'
  } else {
    // 只有真正改变父级时才做层级校验；原地编辑标题/笔记不应被旧子节点卡住。
    if (parsed.parentId !== current.parentId) {
      if (hasChildren) {
        throw new AppError('含有子章节的知识点不能移动；请先调整或归档子章节')
      }
      const parent = await getKnowledgeNode(parsed.parentId)
      if (!parent) throw new AppError('父级知识点不存在或已删除')
      if (parent.subjectId !== current.subjectId) throw new AppError('暂不支持跨科目移动知识点')
      if (parent.level !== 'chapter') throw new AppError('只能挂到大章节下作为小章节')
    }
    level = 'section'
  }

  const statusChanged = parsed.status !== current.status
  const evidence = statusChanged ? await getMasteryEvidence(id) : null

  const next: KnowledgeNode = {
    ...current,
    title: parsed.title,
    summary: parsed.summary,
    goal: parsed.goal,
    status: parsed.status,
    tags: parsed.tags,
    notes: parsed.notes,
    parentId: parsed.parentId,
    level,
    updatedAt: Date.now(),
  }
  await db.transaction(
    'rw',
    db.knowledgeNodes,
    db.masteryAssessments,
    ...CHANGE_LOG_TABLES,
    async (tx) => {
      await db.knowledgeNodes.put(next)
      await appendChange(tx, 'knowledgeNodes', next.id, 'update')
      if (statusChanged) {
        await recordAssessment(tx, {
          knowledgeId: id,
          fromStatus: current.status,
          toStatus: parsed.status,
          source: 'manual',
          rationale: '',
          evidence,
        })
      }
    },
  )
  return next
}

export interface OutlineImportChapter {
  title: string
  sections: string[]
}

export interface OutlineImportResult {
  chaptersCreated: number
  sectionsCreated: number
  /** 已存在同名节点，按复用处理，不重复创建。 */
  reused: number
}

/**
 * 按用户确认后的两层大纲批量写入：单事务、逐条 appendChange。
 * 同名节点（同科目/同父级）自动复用，绝不重复创建或覆盖已有节点。
 */
export async function importOutline(
  subjectId: string,
  plan: OutlineImportChapter[],
): Promise<OutlineImportResult> {
  return db.transaction('rw', db.subjects, db.knowledgeNodes, ...CHANGE_LOG_TABLES, async (tx) => {
    const subject = await db.subjects.get(subjectId)
    if (!subject || subject.deletedAt !== null) throw new AppError('科目不存在或已归档')

    const existing = await db.knowledgeNodes.where('subjectId').equals(subjectId).toArray()
    const active = existing.filter((node) => node.deletedAt === null)
    const now = Date.now()

    let chaptersCreated = 0
    let sectionsCreated = 0
    let reused = 0

    const chapterByTitle = new Map(
      active
        .filter((node) => node.level === 'chapter' && node.parentId === null)
        .map((node) => [normalizeOutlineTitle(node.title), node]),
    )
    let chapterOrder = active.filter((node) => node.parentId === null).length

    for (const chapterPlan of plan) {
      const chapterTitle = chapterPlan.title.trim()
      const chapterKey = normalizeOutlineTitle(chapterTitle)
      if (!chapterKey) continue

      let chapter = chapterByTitle.get(chapterKey)
      if (!chapter) {
        chapter = {
          id: createId('kn'),
          subjectId,
          parentId: null,
          title: chapterTitle,
          summary: '',
          goal: '',
          status: 'not_started',
          tags: [],
          notes: '',
          order: chapterOrder,
          level: 'chapter',
          source: 'outline',
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        }
        chapterOrder += 1
        await db.knowledgeNodes.add(chapter)
        await appendChange(tx, 'knowledgeNodes', chapter.id, 'create')
        chapterByTitle.set(chapterKey, chapter)
        chaptersCreated += 1
      } else {
        reused += 1
      }

      const sectionByTitle = new Map(
        active
          .filter((node) => node.parentId === chapter.id)
          .map((node) => [normalizeOutlineTitle(node.title), node]),
      )
      let sectionOrder = active.filter((node) => node.parentId === chapter.id).length

      for (const sectionTitle of chapterPlan.sections) {
        const title = sectionTitle.trim()
        const sectionKey = normalizeOutlineTitle(title)
        if (!sectionKey) continue
        if (sectionByTitle.has(sectionKey)) {
          reused += 1
          continue
        }
        const section: KnowledgeNode = {
          id: createId('kn'),
          subjectId,
          parentId: chapter.id,
          title,
          summary: '',
          goal: '',
          status: 'not_started',
          tags: [],
          notes: '',
          order: sectionOrder,
          level: 'section',
          source: 'outline',
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        }
        sectionOrder += 1
        await db.knowledgeNodes.add(section)
        await appendChange(tx, 'knowledgeNodes', section.id, 'create')
        sectionByTitle.set(sectionKey, section)
        sectionsCreated += 1
      }
    }

    return { chaptersCreated, sectionsCreated, reused }
  })
}

/**
 * 把旧深层节点提升为小章节：挂到最近的 chapter 祖先下，只改该节点，不迁移子孙。
 * 不自动执行，必须由用户显式点击。
 */
export async function promoteKnowledgeToSection(id: string): Promise<KnowledgeNode> {
  const current = await getKnowledgeNode(id)
  if (!current) throw new AppError('知识点不存在或已删除')
  if (current.level !== 'legacy') return current

  const nodes = await listKnowledgeNodes(current.subjectId)
  const byId = new Map(nodes.map((node) => [node.id, node]))
  let parent = current.parentId ? byId.get(current.parentId) : undefined
  while (parent && parent.level !== 'chapter') {
    parent = parent.parentId ? byId.get(parent.parentId) : undefined
  }
  if (!parent) throw new AppError('找不到可挂靠的大章节，请先在顶层创建大章节')

  const chapter = parent
  const order = nodes.filter((node) => node.parentId === chapter.id && node.id !== id).length
  const next: KnowledgeNode = {
    ...current,
    parentId: chapter.id,
    level: 'section',
    order,
    updatedAt: Date.now(),
  }
  await db.transaction('rw', db.knowledgeNodes, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.knowledgeNodes.put(next)
    await appendChange(tx, 'knowledgeNodes', next.id, 'update')
  })
  return next
}

/* ------------------------------------------------------------------ */
/* 掌握度评估：只追加，不更新、不软删                                     */
/* ------------------------------------------------------------------ */

/**
 * 证据快照：只统计与该知识点关联的真实作答与错题。
 * 没有证据时返回全 0，调用方必须显示「暂无足够数据」，不得编造分数。
 */
export async function getMasteryEvidence(knowledgeId: string): Promise<MasteryEvidenceSnapshot> {
  const questions = await db.questions
    .filter((question) => question.deletedAt === null && question.knowledgeIds.includes(knowledgeId))
    .toArray()
  const questionIds = new Set(questions.map((question) => question.id))

  let attempts = 0
  let correct = 0
  let lastAttemptAt: number | null = null
  if (questionIds.size > 0) {
    const rows = await db.attempts.toArray()
    for (const attempt of rows) {
      if (!questionIds.has(attempt.questionId)) continue
      attempts += 1
      if (attempt.isCorrect === true) correct += 1
      if (lastAttemptAt === null || attempt.createdAt > lastAttemptAt) {
        lastAttemptAt = attempt.createdAt
      }
    }
  }

  return {
    attempts,
    correct,
    correctRate: attempts > 0 ? correct / attempts : null,
    wrongQuestionCount: questions.length,
    lastReviewedAt: lastAttemptAt,
  }
}

export async function listMasteryAssessments(
  knowledgeId: string,
  limit = 20,
): Promise<MasteryAssessment[]> {
  const rows = await db.masteryAssessments.where('knowledgeId').equals(knowledgeId).toArray()
  return rows.sort((left, right) => right.createdAt - left.createdAt).slice(0, limit)
}

export interface AssessmentInput {
  knowledgeId: string
  fromStatus: KnowledgeStatus
  toStatus: KnowledgeStatus
  source: MasterySource
  rationale?: string
  evidence: MasteryEvidenceSnapshot | null
  ai?: { isMock: boolean; model: string; confidence: MasteryConfidence } | null
}

async function recordAssessment(tx: Transaction, input: AssessmentInput): Promise<void> {
  const assessment: MasteryAssessment = {
    id: createId('ma'),
    knowledgeId: input.knowledgeId,
    fromStatus: input.fromStatus,
    toStatus: input.toStatus,
    source: input.source,
    rationale: input.rationale ?? '',
    evidence: input.evidence,
    ai: input.ai ?? null,
    createdAt: Date.now(),
  }
  await db.masteryAssessments.add(assessment)
  await appendChange(tx, 'masteryAssessments', assessment.id, 'create')
}

/**
 * 改档位 + 追加一条评估记录，同一事务。
 * 评估记录只追加，保留来源（manual / ai-confirmed / evidence），不覆盖历史。
 */
export async function setKnowledgeStatusWithAssessment(
  input: AssessmentInput,
): Promise<KnowledgeNode> {
  const current = await db.knowledgeNodes.get(input.knowledgeId)
  if (!current || current.deletedAt !== null) throw new AppError('知识点不存在或已删除')
  if (input.fromStatus !== current.status) {
    // 记录里的 fromStatus 以数据库当前值为准，避免并发造成的假历史。
    input = { ...input, fromStatus: current.status }
  }
  if (current.status === input.toStatus) return current

  const next: KnowledgeNode = { ...current, status: input.toStatus, updatedAt: Date.now() }
  await db.transaction(
    'rw',
    db.knowledgeNodes,
    db.masteryAssessments,
    ...CHANGE_LOG_TABLES,
    async (tx) => {
      await db.knowledgeNodes.put(next)
      await appendChange(tx, 'knowledgeNodes', next.id, 'update')
      await recordAssessment(tx, input)
    },
  )
  return next
}

/** 手动改档位：同样留一条 manual 评估，来源可追溯。 */
export async function setKnowledgeStatus(
  id: string,
  status: KnowledgeStatus,
): Promise<KnowledgeNode> {
  const current = await db.knowledgeNodes.get(id)
  if (!current || current.deletedAt !== null) throw new AppError('知识点不存在或已删除')
  if (current.status === status) return current
  const evidence = await getMasteryEvidence(id)
  return setKnowledgeStatusWithAssessment({
    knowledgeId: id,
    fromStatus: current.status,
    toStatus: status,
    source: 'manual',
    rationale: '',
    evidence,
  })
}

/**
 * 导入旧包或用旧包合并后，节点可能缺少 level/source。
 * 这里只补字段、不写 changeLog：结果由 parentId 链唯一确定，两端会收敛到同一状态。
 */
export async function normalizeImportedKnowledgeLevels(): Promise<number> {
  const updates = assignMissingKnowledgeLevels(await db.knowledgeNodes.toArray())
  if (updates.length === 0) return 0
  await db.transaction('rw', db.knowledgeNodes, async () => {
    for (const node of updates) await db.knowledgeNodes.put(node)
  })
  return updates.length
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
