import { db } from '@/db/db'
import { getSessionSecondsWithinRange } from '@/db/repositories/sessions'
import { addDaysKey, timestampRangeOfDay, todayKey } from '@/utils/date'

export interface SubjectTime {
  subjectId: string | null
  name: string
  seconds: number
  color: string
}

export interface FocusSummary {
  days: number
  totalSeconds: number
  sessionCount: number
  bySubject: SubjectTime[]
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
  }

  return {
    days,
    totalSeconds,
    sessionCount: sessions.length,
    bySubject: Array.from(buckets.values()).sort((a, b) => b.seconds - a.seconds),
  }
}

export interface KnowledgeBreakdown {
  total: number
  byStatus: Record<'not_started' | 'learning' | 'consolidating' | 'mastered', number>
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
  return { total: nodes.length, byStatus }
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
