import { beforeEach, describe, expect, it } from 'vitest'
import { clearAllTables, db } from '@/db/db'
import {
  createQuestion,
  listDueReviewQueue,
  listDueReviews,
  recordReview,
  softDeleteQuestion,
} from '@/db/repositories/questions'
import { addDaysKey, todayKey } from '@/utils/date'

async function newQuestion(dueDate: string = todayKey()) {
  const question = await createQuestion({
    subjectId: null,
    knowledgeIds: [],
    content: '二叉树中序遍历的顺序？',
    userAnswer: '根-左-右',
    correctAnswer: '左-根-右',
    explanation: '',
    errorType: 'concept',
    source: '',
    dueDate,
  })
  const item = await db.reviewItems.where('targetId').equals(question.id).first()
  if (!item) throw new Error('复习项未创建')
  return { question, item }
}

beforeEach(async () => {
  await clearAllTables()
})

describe('T-06 复习间隔', () => {
  it('“一般”按 2 倍递增，并在 60 天封顶', async () => {
    const { item } = await newQuestion()
    const intervals: number[] = []
    for (let index = 0; index < 7; index += 1) {
      const next = await recordReview(item.id, 'ok')
      intervals.push(next.intervalDays)
      expect(next.dueDate).toBe(addDaysKey(todayKey(), next.intervalDays))
    }
    expect(intervals).toEqual([2, 4, 8, 16, 32, 60, 60])
  })

  it('“容易”按 3 倍递增，并在 60 天封顶', async () => {
    const { item } = await newQuestion()
    const intervals: number[] = []
    for (let index = 0; index < 6; index += 1) {
      const next = await recordReview(item.id, 'easy')
      intervals.push(next.intervalDays)
    }
    expect(intervals).toEqual([4, 12, 36, 60, 60, 60])
  })

  it('“困难”总是回到 1 天后', async () => {
    const { item } = await newQuestion()
    await recordReview(item.id, 'ok')
    await recordReview(item.id, 'ok')
    const next = await recordReview(item.id, 'hard')
    expect(next.intervalDays).toBe(1)
    expect(next.dueDate).toBe(addDaysKey(todayKey(), 1))
  })

  it('待复习列表排除已暂停和未来到期项', async () => {
    const due = await newQuestion(todayKey())
    const future = await newQuestion(addDaysKey(todayKey(), 5))
    const removed = await newQuestion(todayKey())
    await softDeleteQuestion(removed.question.id)

    const list = await listDueReviews(todayKey())
    const targetIds = list.map((entry) => entry.item.targetId)
    expect(targetIds).toContain(due.question.id)
    expect(targetIds).not.toContain(future.question.id)
    expect(targetIds).not.toContain(removed.question.id)
  })

  it('每日到期队列最多 20 条，total 保留真实到期数', async () => {
    for (let index = 0; index < 21; index += 1) {
      await newQuestion(todayKey())
    }
    const queue = await listDueReviewQueue(todayKey())
    expect(queue.items).toHaveLength(20)
    expect(queue.total).toBe(21)
    expect(queue.limit).toBe(20)
  })
})