import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAllTables, db } from '@/db/db'
import { createQuestion, getQuestionStats } from '@/db/repositories/questions'
import { finishFocusSession, startFocusSession } from '@/db/repositories/sessions'
import { getFocusSummary } from '@/db/repositories/stats'
import { addDaysKey, todayKey } from '@/utils/date'

let now = 0

beforeEach(async () => {
  await clearAllTables()
  now = new Date(2026, 10, 26, 9, 0, 0).getTime()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('T-07 统计口径互不推导', () => {
  it('专注时长只来自已完成会话，正确率只来自已判定作答', async () => {
    const started = await startFocusSession({ targetMinutes: 25 })
    now += 125_000
    await finishFocusSession(started.id)

    const focus = await getFocusSummary(7, '2026-11-26')
    expect(focus.totalSeconds).toBe(125)
    expect(focus.sessionCount).toBe(1)

    // 清掉创建错题时自动追加的作答，只留一条未判定记录。
    const question = await createQuestion({
      subjectId: null,
      knowledgeIds: [],
      content: '栈的特点？',
      userAnswer: '',
      correctAnswer: '后进先出',
      explanation: '',
      errorType: 'concept',
      source: '',
      dueDate: addDaysKey(todayKey(), 1),
    })
    await db.attempts.clear()
    await db.attempts.add({
      id: 'attempt_ungraded',
      questionId: question.id,
      answer: '',
      isCorrect: null,
      durationSeconds: null,
      createdAt: now,
    })

    const questionStats = await getQuestionStats()
    expect(questionStats.attempts).toBe(0)
    expect(questionStats.correctRate).toBeNull()

    // 错题/作答变化不影响专注时长。
    const focusAgain = await getFocusSummary(7, '2026-11-26')
    expect(focusAgain.totalSeconds).toBe(125)
  })

  it('进行中的会话不计入已完成的专注时长', async () => {
    await startFocusSession({ targetMinutes: 25 })
    now += 60_000

    const focus = await getFocusSummary(7, '2026-11-26')
    expect(focus.totalSeconds).toBe(0)
    expect(focus.sessionCount).toBe(0)
  })
})