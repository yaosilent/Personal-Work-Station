import { appendChange, CHANGE_LOG_TABLES } from '@/db/change-log'
import { db } from '@/db/db'
import { createId } from '@/db/id'
import { questionDraftSchema, type QuestionDraft } from '@/db/validation'
import { addDaysKey, todayKey } from '@/utils/date'
import { AppError } from '@/utils/errors'
import type { Attempt, ErrorType, ID, Question, ReviewItem, ReviewLog } from '@/types/domain'

/** 复习间隔上限：避免“容易”无限翻倍，最长 60 天后再复习。 */
export const REVIEW_INTERVAL_MAX_DAYS = 60
/** 每日最多排入 20 条到期复习，超出部分提示明天继续。 */
export const DAILY_REVIEW_LIMIT = 20

export const ERROR_TYPE_META: Record<ErrorType, { label: string; hint: string }> = {
  concept: { label: '概念不清', hint: '定义或边界没弄清楚' },
  principle: { label: '原理不熟', hint: '知道结论，说不清为什么' },
  implementation: { label: '实现错误', hint: '思路对，写出来出错' },
  reading: { label: '审题错误', hint: '看漏条件或问法' },
  calculation: { label: '计算失误', hint: '过程对，算错了' },
  other: { label: '其他', hint: '暂时归不进去的原因' },
}

export async function listQuestions(): Promise<Question[]> {
  const rows = await db.questions.orderBy('createdAt').reverse().toArray()
  return rows.filter((question) => question.deletedAt === null)
}

export async function getQuestion(id: string): Promise<Question | null> {
  const question = await db.questions.get(id)
  return question && question.deletedAt === null ? question : null
}

export async function createQuestion(draft: QuestionDraft): Promise<Question> {
  const parsed = questionDraftSchema.parse(draft)
  const now = Date.now()
  const dueDate = parsed.dueDate ?? addDaysKey(todayKey(), 1)

  return db.transaction(
    'rw',
    db.questions,
    db.attempts,
    db.reviewItems,
    ...CHANGE_LOG_TABLES,
    async (tx) => {
      const question: Question = {
        id: createId('q'),
        subjectId: parsed.subjectId,
        knowledgeIds: parsed.knowledgeIds,
        content: parsed.content,
        userAnswer: parsed.userAnswer,
        correctAnswer: parsed.correctAnswer,
        explanation: parsed.explanation,
        errorType: parsed.errorType,
        source: parsed.source,
        imageIds: [],
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      }
      await db.questions.add(question)
      await appendChange(tx, 'questions', question.id, 'create')

      const attempt: Attempt = {
        id: createId('att'),
        questionId: question.id,
        answer: parsed.userAnswer,
        isCorrect: false,
        durationSeconds: null,
        createdAt: now,
      }
      await db.attempts.add(attempt)
      await appendChange(tx, 'attempts', attempt.id, 'create')

      const reviewItem: ReviewItem = {
        id: createId('rev'),
        targetType: 'question',
        targetId: question.id,
        dueDate,
        intervalDays: 1,
        lastReviewedAt: null,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      }
      await db.reviewItems.add(reviewItem)
      await appendChange(tx, 'reviewItems', reviewItem.id, 'create')
      return question
    },
  )
}

export async function updateQuestion(id: string, draft: QuestionDraft): Promise<Question> {
  const parsed = questionDraftSchema.parse(draft)
  const existing = await getQuestion(id)
  if (!existing) throw new AppError('错题不存在或已删除')
  const next: Question = {
    ...existing,
    subjectId: parsed.subjectId,
    knowledgeIds: parsed.knowledgeIds,
    content: parsed.content,
    userAnswer: parsed.userAnswer,
    correctAnswer: parsed.correctAnswer,
    explanation: parsed.explanation,
    errorType: parsed.errorType,
    source: parsed.source,
    updatedAt: Date.now(),
  }
  await db.transaction('rw', db.questions, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.questions.put(next)
    await appendChange(tx, 'questions', next.id, 'update')
  })
  return next
}

/** 只更新错误类型，保留用户答案、正文与解析；AI 建议必须经用户确认后调用。 */
export async function updateQuestionErrorType(id: string, errorType: ErrorType): Promise<Question> {
  const existing = await getQuestion(id)
  if (!existing) throw new AppError('错题不存在或已删除')
  const next: Question = { ...existing, errorType, updatedAt: Date.now() }
  await db.transaction('rw', db.questions, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.questions.put(next)
    await appendChange(tx, 'questions', next.id, 'update')
  })
  return next
}

export async function softDeleteQuestion(id: string): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.questions, db.reviewItems, ...CHANGE_LOG_TABLES, async (tx) => {
    const question = await db.questions.get(id)
    if (!question) return
    await db.questions.put({ ...question, deletedAt: now, updatedAt: now })
    await appendChange(tx, 'questions', id, 'delete')
    const items = await db.reviewItems.where('targetId').equals(id).toArray()
    for (const item of items) {
      if (item.deletedAt === null && item.status === 'pending') {
        await db.reviewItems.put({ ...item, status: 'suspended', updatedAt: now })
        await appendChange(tx, 'reviewItems', item.id, 'update')
      }
    }
  })
}

export interface AttemptInput {
  answer: string
  isCorrect: boolean
  durationSeconds?: number | null
}

/** 每次作答追加一条 Attempt，不覆盖题目本身。 */
export async function addAttempt(
  questionId: string,
  input: AttemptInput,
): Promise<{ attempt: Attempt; reviewItem: ReviewItem | null }> {
  const question = await getQuestion(questionId)
  if (!question) throw new AppError('错题不存在或已删除')

  return db.transaction('rw', db.attempts, db.reviewItems, ...CHANGE_LOG_TABLES, async (tx) => {
    const attempt: Attempt = {
      id: createId('att'),
      questionId,
      answer: input.answer,
      isCorrect: input.isCorrect,
      durationSeconds: input.durationSeconds ?? null,
      createdAt: Date.now(),
    }
    await db.attempts.add(attempt)
    await appendChange(tx, 'attempts', attempt.id, 'create')

    let reviewItem: ReviewItem | null = null
    if (!input.isCorrect) {
      const items = await db.reviewItems
        .where('targetId')
        .equals(questionId)
        .filter((item) => item.deletedAt === null)
        .toArray()
      const pending = items.find((item) => item.status === 'pending') ?? items[0]
      if (pending) {
        reviewItem = {
          ...pending,
          status: 'pending',
          dueDate: addDaysKey(todayKey(), 1),
          intervalDays: 1,
          updatedAt: Date.now(),
        }
        await db.reviewItems.put(reviewItem)
        await appendChange(tx, 'reviewItems', reviewItem.id, 'update')
      }
    }
    return { attempt, reviewItem }
  })
}

export interface DueReview {
  item: ReviewItem
  title: string
  subtitle: string
}

export async function listDueReviews(date = todayKey()): Promise<DueReview[]> {
  const items = await db.reviewItems.orderBy('dueDate').toArray()
  const due = items.filter(
    (item) => item.deletedAt === null && item.status === 'pending' && item.dueDate <= date,
  )
  const result: DueReview[] = []
  for (const item of due) {
    if (item.targetType === 'question') {
      const question = await getQuestion(item.targetId)
      if (!question) continue
      result.push({
        item,
        title: question.content.slice(0, 60),
        subtitle: `${ERROR_TYPE_META[question.errorType].label} · 错题复习`,
      })
    } else {
      const node = await db.knowledgeNodes.get(item.targetId)
      if (!node || node.deletedAt !== null) continue
      result.push({ item, title: node.title, subtitle: '知识点复习' })
    }
  }
  return result
}

export interface DueReviewQueue {
  items: DueReview[]
  total: number
  limit: number
}

/** 每日到期队列：按 dueDate 排序后截断，total 保留真实到期数用于提示。 */
export async function listDueReviewQueue(
  date = todayKey(),
  limit = DAILY_REVIEW_LIMIT,
): Promise<DueReviewQueue> {
  const all = await listDueReviews(date)
  return { items: all.slice(0, limit), total: all.length, limit }
}

export async function recordReview(
  reviewItemId: string,
  result: ReviewLog['result'],
  note = '',
): Promise<ReviewItem> {
  return db.transaction('rw', db.reviewItems, db.reviewLogs, ...CHANGE_LOG_TABLES, async (tx) => {
    const item = await db.reviewItems.get(reviewItemId)
    if (!item || item.deletedAt !== null) throw new AppError('复习项不存在')
    const now = Date.now()
    const nextInterval =
      result === 'hard'
        ? 1
        : result === 'ok'
          ? Math.min(REVIEW_INTERVAL_MAX_DAYS, Math.max(2, item.intervalDays * 2))
          : Math.min(REVIEW_INTERVAL_MAX_DAYS, Math.max(4, item.intervalDays * 3))
    const next: ReviewItem = {
      ...item,
      dueDate: addDaysKey(todayKey(), nextInterval),
      intervalDays: nextInterval,
      lastReviewedAt: now,
      status: 'pending',
      updatedAt: now,
    }
    await db.reviewItems.put(next)
    await appendChange(tx, 'reviewItems', next.id, 'update')
    const log: ReviewLog = {
      id: createId('revlog'),
      reviewItemId,
      result,
      reviewedAt: now,
      note,
    }
    await db.reviewLogs.add(log)
    await appendChange(tx, 'reviewLogs', log.id, 'create')
    return next
  })
}

export interface QuestionStats {
  total: number
  dueToday: number
  attempts: number
  correctRate: number | null
}

export async function getQuestionStats(): Promise<QuestionStats> {
  const [questions, due, attempts] = await Promise.all([
    listQuestions(),
    listDueReviews(),
    db.attempts.toArray(),
  ])
  const graded = attempts.filter((attempt) => attempt.isCorrect !== null)
  const correct = graded.filter((attempt) => attempt.isCorrect).length
  return {
    total: questions.length,
    dueToday: due.length,
    attempts: graded.length,
    correctRate: graded.length > 0 ? correct / graded.length : null,
  }
}

export async function listAttemptsForQuestion(questionId: ID): Promise<Attempt[]> {
  return db.attempts.where('questionId').equals(questionId).sortBy('createdAt')
}
