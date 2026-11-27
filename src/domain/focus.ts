/**
 * 专注时长的纯函数口径：全部由会话时间戳与 segments 推导。
 *
 * 硬约束：
 * - 不允许用 setInterval 累加值当作事实；
 * - 跨午夜必须按 segments 与自然日切分，不能整段记到一天；
 * - subjectId 为 null 归「未分类」，不新建科目记录。
 */
import type { FocusSegment, StudySession } from '@/types/domain'

/** 会话的实际专注区间；运行中补上当前这一段，旧记录退回时间戳近似。 */
export function getSessionSegments(session: StudySession, now: number): FocusSegment[] {
  const stored = session.segments ?? []
  if (session.status === 'running') {
    return [...stored, { start: session.lastResumedAt ?? session.startedAt, end: now }]
  }
  if (stored.length > 0) return stored
  // 兼容 segments 上线前的旧记录：只能给出一段近似区间。
  return [{ start: session.startedAt, end: session.endedAt ?? session.pausedAt ?? now }]
}

/**
 * 会话落在 [rangeStart, rangeEnd] 内的秒数。
 * 优先使用 segments，能精确处理跨午夜与中途暂停；旧记录退回时间戳近似。
 */
export function getSessionSecondsWithinRange(
  session: StudySession,
  rangeStart: number,
  rangeEnd: number,
  now: number = Date.now(),
): number {
  const segments = getSessionSegments(session, now)
  let milliseconds = 0
  for (const segment of segments) {
    const start = Math.max(segment.start, rangeStart)
    // timestampRangeOfDay 的 end 是 23:59:59.999（含），补 1ms 避免整天少 1 秒。
    const end = Math.min(segment.end, rangeEnd + 1)
    if (end > start) milliseconds += end - start
  }
  return Math.floor(milliseconds / 1000)
}

export interface SubjectSeconds {
  /** null 表示「未分类」，只用于展示，不落库。 */
  subjectId: string | null
  seconds: number
}

/** 按科目聚合区间内真实发生的秒数；不包含进行中会话，除非调用方显式传入。 */
export function aggregateSecondsBySubject(
  sessions: StudySession[],
  range: { start: number; end: number },
  now: number = Date.now(),
): SubjectSeconds[] {
  const buckets = new Map<string | null, number>()
  for (const session of sessions) {
    const seconds = getSessionSecondsWithinRange(session, range.start, range.end, now)
    if (seconds <= 0) continue
    const key = session.subjectId ?? null
    buckets.set(key, (buckets.get(key) ?? 0) + seconds)
  }
  return [...buckets]
    .map(([subjectId, seconds]) => ({ subjectId, seconds }))
    .sort((a, b) => b.seconds - a.seconds)
}

/** 按条目聚合今日投入；只用于条目回显，不进入正式统计口径。 */
export function aggregateSecondsByTask(
  sessions: StudySession[],
  range: { start: number; end: number },
  now: number = Date.now(),
): Array<{ taskId: string; seconds: number }> {
  const buckets = new Map<string, number>()
  for (const session of sessions) {
    if (!session.taskId) continue
    const seconds = getSessionSecondsWithinRange(session, range.start, range.end, now)
    if (seconds <= 0) continue
    buckets.set(session.taskId, (buckets.get(session.taskId) ?? 0) + seconds)
  }
  return [...buckets].map(([taskId, seconds]) => ({ taskId, seconds }))
}