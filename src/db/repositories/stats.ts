import { db } from '@/db/db'
import { getSessionSecondsWithinRange } from '@/db/repositories/sessions'
import { addDaysKey, timestampRangeOfDay, todayKey } from '@/utils/date'
import type { ISODate, KnowledgeStatus, Task, TaskStatus } from '@/types/domain'

export interface SubjectTime {
  subjectId: string | null
  name: string
  seconds: number
  color: string
}

export interface FocusSessionEntry {
  id: string
  taskId: string | null
  subjectId: string | null
  subjectName: string
  seconds: number
  startedAt: number
  endedAt: number
}

export interface FocusSummary {
  days: number
  totalSeconds: number
  sessionCount: number
  bySubject: SubjectTime[]
  sessions: FocusSessionEntry[]
}

/** 最近 N 天（含今天）实际发生的专注时长：跨午夜按区间切分，不把整段算进一天。 */
export async function getFocusSummary(days = 7, end = todayKey()): Promise<FocusSummary> {
  const start = addDaysKey(end, -(days - 1))
  const startAt = timestampRangeOfDay(start).start
  const endAt = timestampRangeOfDay(end).end

  const [allSessions, subjects] = await Promise.all([
    db.studySessions.where('status').equals('completed').toArray(),
    db.subjects.filter((subject) => subject.deletedAt === null).toArray(),
  ])
  const sessions = allSessions
    .filter(
      (session) =>
        session.deletedAt === null &&
        session.endedAt !== null &&
        getSessionSecondsWithinRange(session, startAt, endAt, session.endedAt) > 0,
    )
    .sort((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0))

  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]))
  const buckets = new Map<string | null, SubjectTime>()
  const sessionEntries: FocusSessionEntry[] = []
  let totalSeconds = 0

  for (const session of sessions) {
    const seconds = getSessionSecondsWithinRange(
      session,
      startAt,
      endAt,
      session.endedAt ?? Date.now(),
    )
    if (seconds <= 0) continue
    totalSeconds += seconds
    const key = session.subjectId ?? null
    const subject = key ? subjectById.get(key) : undefined
    const current = buckets.get(key) ?? {
      subjectId: key,
      name: subject?.name ?? '未分科目',
      color: subject?.color ?? '#8a8578',
      seconds: 0,
    }
    current.seconds += seconds
    buckets.set(key, current)
    sessionEntries.push({
      id: session.id,
      taskId: session.taskId,
      subjectId: key,
      subjectName: subject?.name ?? '未分科目',
      seconds,
      startedAt: session.startedAt,
      endedAt: session.endedAt ?? Date.now(),
    })
  }

  return {
    days,
    totalSeconds,
    sessionCount: sessions.length,
    bySubject: Array.from(buckets.values()).sort((a, b) => b.seconds - a.seconds),
    sessions: sessionEntries.sort((a, b) => b.endedAt - a.endedAt),
  }
}

export interface KnowledgeBreakdown {
  total: number
  byStatus: Record<'not_started' | 'learning' | 'consolidating' | 'mastered', number>
  nodes: Array<{ id: string; title: string; status: KnowledgeStatus }>
}

export async function getKnowledgeBreakdown(): Promise<KnowledgeBreakdown> {
  const nodes = await db.knowledgeNodes.filter((node) => node.deletedAt === null).toArray()
  const byStatus = {
    not_started: 0,
    learning: 0,
    consolidating: 0,
    mastered: 0,
  }
  for (const node of nodes) byStatus[node.status] += 1
  return {
    total: nodes.length,
    byStatus,
    nodes: nodes.map((node) => ({ id: node.id, title: node.title, status: node.status })),
  }
}

/** 某知识点是否有足够测试证据；没有就返回 null，不编造分数。 */
export interface KnowledgeEvidenceAttempt {
  id: string
  questionId: string
  questionContent: string
  isCorrect: boolean
  createdAt: number
}

export interface KnowledgeEvidence {
  attempts: number
  correct: number
  correctRate: number
  wrongQuestionCount: number
  lastReviewedAt: number | null
  recentAttempts: KnowledgeEvidenceAttempt[]
}

export async function getKnowledgeEvidence(
  knowledgeId: string,
): Promise<KnowledgeEvidence | null> {
  const questions = await db.questions
    .where('knowledgeIds')
    .equals(knowledgeId)
    .filter((question) => question.deletedAt === null)
    .toArray()
  if (questions.length === 0) return null

  const ids = questions.map((question) => question.id)
  const [attempts, reviewItems] = await Promise.all([
    db.attempts.where('questionId').anyOf(ids).toArray(),
    db.reviewItems.where('targetId').anyOf(ids).toArray(),
  ])
  const graded = attempts
    .filter((attempt) => attempt.isCorrect !== null)
    .sort((a, b) => b.createdAt - a.createdAt)
  if (graded.length === 0) return null

  const contentById = new Map(questions.map((question) => [question.id, question.content]))
  const correct = graded.filter((attempt) => attempt.isCorrect).length
  const lastReviewedAt =
    reviewItems.reduce(
      (latest, item) =>
        item.deletedAt === null && item.lastReviewedAt !== null
          ? Math.max(latest, item.lastReviewedAt)
          : latest,
      0,
    ) || null

  return {
    attempts: graded.length,
    correct,
    correctRate: correct / graded.length,
    wrongQuestionCount: questions.length,
    lastReviewedAt,
    recentAttempts: graded.slice(0, 5).map((attempt) => ({
      id: attempt.id,
      questionId: attempt.questionId,
      questionContent: contentById.get(attempt.questionId) ?? '',
      isCorrect: attempt.isCorrect === true,
      createdAt: attempt.createdAt,
    })),
  }
}

export interface TaskCompletionSummary {
  days: number
  start: ISODate
  end: ISODate
  done: number
  total: number
  /** 没有可统计任务时为 null，避免把“没数据”显示成 0%。 */
  rate: number | null
  byDate: Array<{ date: ISODate; done: number; total: number }>
  tasks: Array<{
    id: string
    title: string
    date: ISODate
    status: TaskStatus
    subjectId: string | null
  }>
}

/** 计划完成率：按任务 date 落在区间内统计，排除已取消；与专注时长、正确率无关。 */
export async function getTaskCompletionSummary(
  days = 7,
  end = todayKey(),
): Promise<TaskCompletionSummary> {
  const start = addDaysKey(end, -(days - 1))
  const rows = await db.tasks.where('date').between(start, end, true, true).toArray()
  const active = rows.filter(
    (task): task is Task & { date: ISODate } =>
      task.deletedAt === null && task.status !== 'cancelled' && task.date !== null,
  )

  const byDateMap = new Map<ISODate, { done: number; total: number }>()
  let done = 0
  for (const task of active) {
    if (task.status === 'done') done += 1
    const bucket = byDateMap.get(task.date) ?? { done: 0, total: 0 }
    bucket.total += 1
    if (task.status === 'done') bucket.done += 1
    byDateMap.set(task.date, bucket)
  }

  return {
    days,
    start,
    end,
    done,
    total: active.length,
    rate: active.length === 0 ? null : done / active.length,
    byDate: Array.from(byDateMap.entries())
      .map(([date, value]) => ({ date, ...value }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    tasks: active.map((task) => ({
      id: task.id,
      title: task.title,
      date: task.date,
      status: task.status,
      subjectId: task.subjectId,
    })),
  }
}

export interface AttemptSummaryEntry {
  id: string
  questionId: string
  questionContent: string
  isCorrect: boolean
  createdAt: number
}

export interface AttemptSummary {
  days: number
  start: ISODate
  end: ISODate
  total: number
  correct: number
  rate: number | null
  recent: AttemptSummaryEntry[]
}

/** 测试正确率：只统计区间内、关联题目未删除且已判定对错的作答。 */
export async function getAttemptSummary(days = 7, end = todayKey()): Promise<AttemptSummary> {
  const start = addDaysKey(end, -(days - 1))
  const startAt = timestampRangeOfDay(start).start
  const endAt = timestampRangeOfDay(end).end
  const attempts = await db.attempts
    .where('createdAt')
    .between(startAt, endAt, true, true)
    .toArray()
  const graded = attempts.filter((attempt) => attempt.isCorrect !== null)
  const questionIds = Array.from(new Set(graded.map((attempt) => attempt.questionId)))
  const questions = await db.questions.bulkGet(questionIds)
  const contentById = new Map<string, string>()
  for (const question of questions) {
    if (question && question.deletedAt === null) contentById.set(question.id, question.content)
  }

  const valid = graded
    .filter((attempt) => contentById.has(attempt.questionId))
    .sort((a, b) => b.createdAt - a.createdAt)
  const correct = valid.filter((attempt) => attempt.isCorrect).length

  return {
    days,
    start,
    end,
    total: valid.length,
    correct,
    rate: valid.length === 0 ? null : correct / valid.length,
    recent: valid.slice(0, 10).map((attempt) => ({
      id: attempt.id,
      questionId: attempt.questionId,
      questionContent: contentById.get(attempt.questionId) ?? '',
      isCorrect: attempt.isCorrect === true,
      createdAt: attempt.createdAt,
    })),
  }
}
