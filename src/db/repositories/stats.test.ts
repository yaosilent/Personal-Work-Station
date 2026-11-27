import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAllTables, db } from '@/db/db'
import {
  addAttempt,
  createQuestion,
  getQuestionStats,
  recordReview,
} from '@/db/repositories/questions'
import { finishFocusSession, startFocusSession } from '@/db/repositories/sessions'
import {
  getAttemptSummary,
  getFocusSummary,
  getKnowledgeEvidence,
  getTaskCompletionSummary,
} from '@/db/repositories/stats'
import { createTask } from '@/db/repositories/tasks'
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

describe('知识点证据', () => {
  const newQuestion = (knowledgeIds: string[], content: string) =>
    createQuestion({
      subjectId: null,
      knowledgeIds,
      content,
      userAnswer: '',
      correctAnswer: '答案',
      explanation: '',
      errorType: 'concept',
      source: '',
      dueDate: addDaysKey(todayKey(), 1),
    })

  it('没有关联题目或没有已判定作答时返回 null', async () => {
    expect(await getKnowledgeEvidence('missing')).toBeNull()

    const question = await newQuestion(['kn-1'], '栈的特点？')
    await db.attempts.clear()
    await db.attempts.add({
      id: 'attempt_ungraded',
      questionId: question.id,
      answer: '',
      isCorrect: null,
      durationSeconds: null,
      createdAt: now,
    })
    expect(await getKnowledgeEvidence('kn-1')).toBeNull()
  })

  it('聚合正确率、次数、错题数、最近复习与最近 5 次作答', async () => {
    const first = await newQuestion(['kn-1'], '栈的特点？')
    await newQuestion(['kn-1'], '队列的特点？')
    await db.attempts.clear()

    for (const isCorrect of [true, false, true, false, true, true]) {
      now += 1000
      await addAttempt(first.id, { answer: 'x', isCorrect })
    }

    const evidence = await getKnowledgeEvidence('kn-1')
    expect(evidence).not.toBeNull()
    expect(evidence?.attempts).toBe(6)
    expect(evidence?.correct).toBe(4)
    expect(evidence?.correctRate).toBeCloseTo(4 / 6)
    expect(evidence?.wrongQuestionCount).toBe(2)
    expect(evidence?.recentAttempts).toHaveLength(5)
    expect(evidence?.recentAttempts[0]).toMatchObject({ isCorrect: true })
    expect(evidence?.lastReviewedAt).toBeNull()

    const item = await db.reviewItems.where('targetId').equals(first.id).first()
    await recordReview(item!.id, 'ok')
    const reviewed = await getKnowledgeEvidence('kn-1')
    expect(reviewed?.lastReviewedAt).not.toBeNull()
  })
})

describe('统计区间与来源', () => {
  const taskDraft = (title: string, date: string) => ({
    title,
    description: '',
    subjectId: null,
    date,
    startTime: null,
    estimatedMinutes: null,
    priority: 'medium' as const,
    knowledgeIds: [],
  })

  it('计划完成率按区间与状态统计，且不影响时长/正确率', async () => {
    const today = '2026-11-26'
    const done = await createTask(taskDraft('今天完成', today))
    await db.tasks.update(done.id, { status: 'done' })
    await createTask(taskDraft('昨天待办', addDaysKey(today, -1)))
    const old = await createTask(taskDraft('十天前完成', addDaysKey(today, -10)))
    await db.tasks.update(old.id, { status: 'done' })
    const cancelled = await createTask(taskDraft('今天取消', today))
    await db.tasks.update(cancelled.id, { status: 'cancelled' })

    const week = await getTaskCompletionSummary(7, today)
    expect(week).toMatchObject({ done: 1, total: 2 })
    expect(week.rate).toBe(0.5)
    expect(week.tasks).toHaveLength(2)

    const month = await getTaskCompletionSummary(30, today)
    expect(month).toMatchObject({ done: 2, total: 3 })
    expect(month.rate).toBeCloseTo(2 / 3)

    // 完成率与专注时长、测试正确率互不推导。
    expect((await getFocusSummary(7, today)).totalSeconds).toBe(0)
    expect((await getAttemptSummary(7, today)).rate).toBeNull()
  })

  it('测试正确率只统计区间内、已判定的作答', async () => {
    now = new Date(2026, 10, 16, 9, 0, 0).getTime()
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

    await addAttempt(question.id, { answer: 'a', isCorrect: true })
    now = new Date(2026, 10, 26, 9, 0, 0).getTime()
    await addAttempt(question.id, { answer: 'b', isCorrect: false })
    await addAttempt(question.id, { answer: 'c', isCorrect: true })
    await db.attempts.add({
      id: 'attempt_ungraded',
      questionId: question.id,
      answer: '',
      isCorrect: null,
      durationSeconds: null,
      createdAt: now,
    })

    const week = await getAttemptSummary(7, '2026-11-26')
    expect(week.total).toBe(2)
    expect(week.correct).toBe(1)
    expect(week.rate).toBe(0.5)
    expect(week.recent).toHaveLength(2)

    const month = await getAttemptSummary(30, '2026-11-26')
    expect(month.total).toBe(3)
    expect(month.correct).toBe(2)
    expect(month.rate).toBeCloseTo(2 / 3)
  })

  it('跨午夜会话在统计里按自然日切分', async () => {
    now = new Date(2026, 10, 26, 23, 50, 0).getTime()
    const started = await startFocusSession({ targetMinutes: 60 })
    now = new Date(2026, 10, 27, 0, 20, 0).getTime()
    await finishFocusSession(started.id)

    const firstDay = await getFocusSummary(1, '2026-11-26')
    expect(firstDay.totalSeconds).toBe(10 * 60)
    expect(firstDay.sessions[0]?.seconds).toBe(10 * 60)

    const secondDay = await getFocusSummary(1, '2026-11-27')
    expect(secondDay.totalSeconds).toBe(20 * 60)

    const bothDays = await getFocusSummary(2, '2026-11-27')
    expect(bothDays.totalSeconds).toBe(30 * 60)
    expect(bothDays.sessionCount).toBe(1)
  })
})