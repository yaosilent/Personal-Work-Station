import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAllTables } from '@/db/db'
import {
  findActiveSession,
  finishFocusSession,
  listCompletedSessionsForDay,
  pauseFocusSession,
  resumeFocusSession,
  startFocusSession,
  sumFocusSecondsForDay,
  sumFocusSecondsIncludingActive,
} from '@/db/repositories/sessions'
import { createSubject } from '@/db/repositories/subjects'
import { createTask } from '@/db/repositories/tasks'

const at = (month: number, day: number, hour: number, minute: number) =>
  new Date(2026, month - 1, day, hour, minute, 0, 0).getTime()

let now = 0

beforeEach(async () => {
  await clearAllTables()
  now = at(11, 26, 9, 0)
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('focus session repository', () => {
  it('derives elapsed time from timestamps through pause and resume', async () => {
    const started = await startFocusSession({ targetMinutes: 25 })
    expect(started.status).toBe('running')
    expect(started.targetSeconds).toBe(1500)

    now += 60_000
    const paused = await pauseFocusSession(started.id)
    expect(paused.status).toBe('paused')
    expect(paused.accumulatedSeconds).toBe(60)
    expect(paused.pausedAt).toBe(now)

    // 暂停期间时间不前进
    now += 30_000
    expect((await findActiveSession())?.accumulatedSeconds).toBe(60)

    const resumed = await resumeFocusSession(started.id)
    expect(resumed.status).toBe('running')
    expect(resumed.lastResumedAt).toBe(now)

    now += 90_000
    const finished = await finishFocusSession(started.id)
    expect(finished.status).toBe('completed')
    expect(finished.elapsedSeconds).toBe(150)
    expect(finished.accumulatedSeconds).toBe(150)
    expect(finished.endedAt).toBe(now)
    expect(await findActiveSession()).toBeNull()
  })

  it('allows only one active session per device', async () => {
    await startFocusSession({ targetMinutes: 25 })
    await expect(startFocusSession({ targetMinutes: 45 })).rejects.toThrow('已有进行中的专注会话')
  })

  it('recovers a running session after a reload and shows live seconds', async () => {
    const started = await startFocusSession({ targetMinutes: 25 })
    now += 125_000

    const recovered = await findActiveSession()
    expect(recovered?.id).toBe(started.id)
    expect(await sumFocusSecondsIncludingActive('2026-11-26')).toBe(125)
    expect(await sumFocusSecondsForDay('2026-11-26')).toBe(0)
  })

  it('splits a completed cross-midnight session across both days', async () => {
    now = at(11, 26, 23, 50)
    const started = await startFocusSession({ targetMinutes: 20 })

    now = at(11, 27, 0, 20)
    const finished = await finishFocusSession(started.id)
    expect(finished.elapsedSeconds).toBe(30 * 60)

    expect(await listCompletedSessionsForDay('2026-11-26')).toHaveLength(1)
    expect(await sumFocusSecondsForDay('2026-11-26')).toBe(10 * 60)
    const nextDay = await listCompletedSessionsForDay('2026-11-27')
    expect(nextDay).toHaveLength(1)
    expect(await sumFocusSecondsForDay('2026-11-27')).toBe(20 * 60)
  })

  it('splits a still-running cross-midnight session by each day', async () => {
    now = at(11, 26, 23, 50)
    await startFocusSession({ targetMinutes: 60 })

    now = at(11, 27, 0, 20)
    expect(await sumFocusSecondsIncludingActive('2026-11-26')).toBe(10 * 60)
    expect(await sumFocusSecondsIncludingActive('2026-11-27')).toBe(20 * 60)

    // 暂停后不再增长，但已产生的今日区间仍然保留
    await pauseFocusSession((await findActiveSession())!.id)
    now = at(11, 27, 0, 40)
    expect(await sumFocusSecondsIncludingActive('2026-11-27')).toBe(20 * 60)
  })

  it('uses the explicit subject for free focus and falls back to 未分类 when none applies', async () => {
    const subject = await createSubject({ name: '数学一', color: '#3a5f8a', description: '' })

    const withSubject = await startFocusSession({
      subjectId: subject.id,
      targetMinutes: 25,
    })
    expect(withSubject.subjectId).toBe(subject.id)
    now += 60_000
    await finishFocusSession(withSubject.id)

    const uncategorized = await startFocusSession({ targetMinutes: 25 })
    expect(uncategorized.subjectId).toBeNull()
    expect(uncategorized.taskId).toBeNull()
  })

  it('inherits the task subject when the caller does not override it', async () => {
    const subject = await createSubject({ name: '数据结构', color: '#2f5d50', description: '' })
    const task = await createTask({
      title: '复习遍历',
      description: '',
      subjectId: subject.id,
      date: null,
      startTime: null,
      estimatedMinutes: 25,
      priority: 'medium',
      knowledgeIds: [],
    })

    const started = await startFocusSession({ taskId: task.id, targetMinutes: 25 })
    expect(started.subjectId).toBe(subject.id)
    expect(started.taskId).toBe(task.id)
  })
})
