import { describe, expect, it } from 'vitest'
import {
  aggregateSecondsBySubject,
  aggregateSecondsByTask,
  getSessionSecondsWithinRange,
} from '@/domain/focus'
import { parseDateKey, timestampRangeOfDay } from '@/utils/date'
import type { StudySession } from '@/types/domain'

function session(overrides: Partial<StudySession>): StudySession {
  return {
    id: 'focus_1',
    taskId: null,
    subjectId: null,
    knowledgeIds: [],
    status: 'completed',
    targetSeconds: 1500,
    accumulatedSeconds: 0,
    startedAt: 0,
    lastResumedAt: null,
    pausedAt: null,
    endedAt: 0,
    elapsedSeconds: 0,
    segments: [],
    note: '',
    createdAt: 0,
    updatedAt: 0,
    deletedAt: null,
    ...overrides,
  }
}

// 11月26日 23:30 → 11月27日 00:30，跨午夜各 30 分钟。
const nightStart = parseDateKey('2026-11-26').getTime() + 23.5 * 3600_000
const nightEnd = parseDateKey('2026-11-27').getTime() + 0.5 * 3600_000

const crossMidnight = session({
  id: 'focus_night',
  subjectId: 'sub_ds',
  taskId: 'task_ds',
  startedAt: nightStart,
  endedAt: nightEnd,
  elapsedSeconds: 3600,
  segments: [{ start: nightStart, end: nightEnd }],
})

describe('focus aggregation', () => {
  it('splits a cross-midnight session into each natural day', () => {
    const day1 = timestampRangeOfDay('2026-11-26')
    const day2 = timestampRangeOfDay('2026-11-27')

    expect(getSessionSecondsWithinRange(crossMidnight, day1.start, day1.end)).toBe(1800)
    expect(getSessionSecondsWithinRange(crossMidnight, day2.start, day2.end)).toBe(1800)
  })

  it('returns zero for a range with no overlap', () => {
    const empty = timestampRangeOfDay('2026-11-20')
    expect(getSessionSecondsWithinRange(crossMidnight, empty.start, empty.end)).toBe(0)
  })

  it('groups seconds by subject and keeps null as 未分类 bucket', () => {
    const range = timestampRangeOfDay('2026-11-26')
    const rows = aggregateSecondsBySubject(
      [
        crossMidnight,
        session({
          id: 'focus_2',
          subjectId: null,
          startedAt: range.start + 9 * 3600_000,
          endedAt: range.start + 9 * 3600_000 + 600_000,
          segments: [
            { start: range.start + 9 * 3600_000, end: range.start + 9 * 3600_000 + 600_000 },
          ],
        }),
        session({
          id: 'focus_3',
          subjectId: 'sub_math',
          startedAt: range.start + 10 * 3600_000,
          endedAt: range.start + 10 * 3600_000 + 300_000,
          segments: [
            { start: range.start + 10 * 3600_000, end: range.start + 10 * 3600_000 + 300_000 },
          ],
        }),
      ],
      range,
    )

    expect(rows).toEqual([
      { subjectId: 'sub_ds', seconds: 1800 },
      { subjectId: null, seconds: 600 },
      { subjectId: 'sub_math', seconds: 300 },
    ])
  })

  it('groups by task and ignores sessions without a task', () => {
    const range = timestampRangeOfDay('2026-11-26')
    const rows = aggregateSecondsByTask(
      [crossMidnight, session({ id: 'free', taskId: null })],
      range,
    )
    expect(rows).toEqual([{ taskId: 'task_ds', seconds: 1800 }])
  })
})