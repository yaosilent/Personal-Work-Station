import { appendChange, CHANGE_LOG_TABLES } from '@/db/change-log'
import { db } from '@/db/db'
import { createId } from '@/db/id'
import { focusStartSchema } from '@/db/validation'
import { getElapsedSeconds } from '@/domain/timer'
import { getSessionSecondsWithinRange } from '@/domain/focus'
import { AppError } from '@/utils/errors'
import { timestampRangeOfDay } from '@/utils/date'
import type { FocusSegment, ISODate, StudySession } from '@/types/domain'

const ACTIVE_STATUSES = ['running', 'paused'] as const
const isActiveSession = (session: StudySession) =>
  session.deletedAt === null && (session.status === 'running' || session.status === 'paused')

export async function findActiveSession(): Promise<StudySession | null> {
  const sessions = await db.studySessions.where('status').anyOf(ACTIVE_STATUSES).toArray()
  return (
    sessions
      .filter(isActiveSession)
      .sort((a, b) => b.startedAt - a.startedAt)
      .at(0) ?? null
  )
}

export async function getSession(id: string): Promise<StudySession | null> {
  const session = await db.studySessions.get(id)
  return session && session.deletedAt === null ? session : null
}

export interface StartFocusInput {
  taskId?: string | null
  /** 显式科目优先于任务自带科目；都没有则归「未分类」。 */
  subjectId?: string | null
  knowledgeIds?: string[]
  targetMinutes: number
}

export async function startFocusSession(input: StartFocusInput): Promise<StudySession> {
  const parsed = focusStartSchema.parse(input)
  return db.transaction('rw', db.studySessions, db.tasks, ...CHANGE_LOG_TABLES, async (tx) => {
    const existing = await findActiveSession()
    if (existing) {
      throw new AppError('已有进行中的专注会话，请先结束当前会话')
    }
    const task = parsed.taskId ? await db.tasks.get(parsed.taskId) : null
    const now = Date.now()
    const knowledgeIds =
      parsed.knowledgeIds.length > 0 ? parsed.knowledgeIds : (task?.knowledgeIds ?? [])
    const session: StudySession = {
      id: createId('focus'),
      taskId: parsed.taskId ?? null,
      subjectId: parsed.subjectId ?? task?.subjectId ?? null,
      knowledgeIds,
      status: 'running',
      targetSeconds: parsed.targetMinutes * 60,
      accumulatedSeconds: 0,
      startedAt: now,
      lastResumedAt: now,
      pausedAt: null,
      endedAt: null,
      elapsedSeconds: 0,
      segments: [],
      note: '',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    await db.studySessions.add(session)
    await appendChange(tx, 'studySessions', session.id, 'create')
    return session
  })
}

export async function pauseFocusSession(id: string): Promise<StudySession> {
  const session = await requireSession(id)
  if (session.status !== 'running') throw new AppError('当前会话不在运行中')
  const now = Date.now()
  const next: StudySession = {
    ...session,
    status: 'paused',
    accumulatedSeconds: getElapsedSeconds(session, now),
    segments: closeRunningSegment(session, now),
    lastResumedAt: null,
    pausedAt: now,
    updatedAt: now,
  }
  await db.transaction('rw', db.studySessions, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.studySessions.put(next)
    await appendChange(tx, 'studySessions', next.id, 'update')
  })
  return next
}

export async function resumeFocusSession(id: string): Promise<StudySession> {
  const session = await requireSession(id)
  if (session.status !== 'paused') throw new AppError('当前会话不在暂停中')
  const now = Date.now()
  const next: StudySession = {
    ...session,
    status: 'running',
    lastResumedAt: now,
    pausedAt: null,
    updatedAt: now,
  }
  await db.transaction('rw', db.studySessions, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.studySessions.put(next)
    await appendChange(tx, 'studySessions', next.id, 'update')
  })
  return next
}

export async function finishFocusSession(
  id: string,
  outcome: 'completed' | 'abandoned' = 'completed',
): Promise<StudySession> {
  const session = await requireSession(id)
  const now = Date.now()
  const elapsed = getElapsedSeconds(session, now)
  const next: StudySession = {
    ...session,
    status: outcome,
    accumulatedSeconds: elapsed,
    segments: closeRunningSegment(session, now),
    lastResumedAt: null,
    pausedAt: null,
    endedAt: now,
    elapsedSeconds: elapsed,
    updatedAt: now,
  }
  await db.transaction('rw', db.studySessions, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.studySessions.put(next)
    await appendChange(tx, 'studySessions', next.id, 'update')
  })
  return next
}

/**
 * 与某天有交集的已完成会话。
 * 用 segments 判断交集，跨午夜会话会同时出现在两天；旧记录退回时间戳近似。
 */
export async function listCompletedSessionsForDay(key: ISODate): Promise<StudySession[]> {
  const { start, end } = timestampRangeOfDay(key)
  const sessions = await db.studySessions.where('status').equals('completed').toArray()
  return sessions
    .filter(
      (session) =>
        session.deletedAt === null &&
        session.endedAt !== null &&
        getSessionSecondsWithinRange(session, start, end, session.endedAt) > 0,
    )
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
}

/** 某天实际发生的专注秒数：按 segments 与自然日交集切分，跨午夜不会整段计入一天。 */
export async function sumFocusSecondsForDay(key: ISODate): Promise<number> {
  const { start, end } = timestampRangeOfDay(key)
  const sessions = await listCompletedSessionsForDay(key)
  return sessions.reduce(
    (total, session) =>
      total + getSessionSecondsWithinRange(session, start, end, session.endedAt ?? Date.now()),
    0,
  )
}

/** 今日（含进行中）已专注秒数，用于首页实时展示。 */
export async function sumFocusSecondsIncludingActive(today: ISODate): Promise<number> {
  const completed = await sumFocusSecondsForDay(today)
  const active = await findActiveSession()
  if (!active) return completed
  const { start, end } = timestampRangeOfDay(today)
  return completed + getSessionSecondsWithinRange(active, start, end)
}

/**
 * 会话落在 [rangeStart, rangeEnd] 内的秒数由 `domain/focus` 提供，
 * 仓储与页面共用同一份纯函数口径。
 */
function closeRunningSegment(session: StudySession, now: number): FocusSegment[] {
  const segments = [...(session.segments ?? [])]
  if (
    session.status === 'running' &&
    session.lastResumedAt !== null &&
    now > session.lastResumedAt
  ) {
    segments.push({ start: session.lastResumedAt, end: now })
  }
  return segments
}

async function requireSession(id: string): Promise<StudySession> {
  const session = await getSession(id)
  if (!session) throw new AppError('专注会话不存在')
  return session
}
