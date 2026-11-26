import { db } from '@/db/db'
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

/** 按结束时间统计最近 N 天（含今天）的专注时长，按时长降序。 */
export async function getFocusSummary(days = 7, end = todayKey()): Promise<FocusSummary> {
  const start = addDaysKey(end, -(days - 1))
  const startAt = timestampRangeOfDay(start).start
  const endAt = timestampRangeOfDay(end).end

  const [sessions, subjects] = await Promise.all([
    db.studySessions
      .where('status')
      .equals('completed')
      .filter(
        (session) =>
          session.deletedAt === null &&
          session.endedAt !== null &&
          session.endedAt >= startAt &&
          session.endedAt <= endAt,
      )
      .toArray(),
    db.subjects.filter((subject) => subject.deletedAt === null).toArray(),
  ])

  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]))
  const buckets = new Map<string | null, SubjectTime>()
  let totalSeconds = 0

  for (const session of sessions) {
    totalSeconds += session.elapsedSeconds
    const key = session.subjectId ?? null
    const subject = key ? subjectById.get(key) : undefined
    const current = buckets.get(key) ?? {
      subjectId: key,
      name: subject?.name ?? '未分科目',
      color: subject?.color ?? '#8a8578',
      seconds: 0,
    }
    current.seconds += session.elapsedSeconds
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
export async function getKnowledgeEvidence(knowledgeId: string): Promise<{
  attempts: number
  correctRate: number | null
} | null> {
  const questions = await db.questions
    .where('knowledgeIds')
    .equals(knowledgeId)
    .filter((question) => question.deletedAt === null)
    .toArray()
  if (questions.length === 0) return null
  const ids = new Set(questions.map((question) => question.id))
  const attempts = await db.attempts.toArray()
  const relevant = attempts.filter(
    (attempt) => ids.has(attempt.questionId) && attempt.isCorrect !== null,
  )
  if (relevant.length === 0) return null
  const correct = relevant.filter((attempt) => attempt.isCorrect).length
  return { attempts: relevant.length, correctRate: correct / relevant.length }
}
