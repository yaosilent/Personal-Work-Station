import { z } from 'zod'
import { MAX_FOCUS_MINUTES } from '@/config'

const dateKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD')
export const optionalDateKeySchema = dateKeySchema.nullable()

export const subjectDraftSchema = z.object({
  name: z.string().trim().min(1, '请填写科目名称').max(30, '科目名称不超过 30 字'),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, '颜色格式应为 #RRGGBB')
    .default('#2f5d50'),
  description: z.string().trim().max(200, '简介不超过 200 字').default(''),
})

export type SubjectDraft = z.input<typeof subjectDraftSchema>
export type SubjectDraftParsed = z.output<typeof subjectDraftSchema>

export const knowledgeDraftSchema = z.object({
  subjectId: z.string().min(1, '请选择所属科目'),
  parentId: z.string().nullable().default(null),
  title: z.string().trim().min(1, '请填写知识点标题').max(80, '标题不超过 80 字'),
  summary: z.string().trim().max(500, '简介不超过 500 字').default(''),
  goal: z.string().trim().max(500, '学习目标不超过 500 字').default(''),
  status: z.enum(['not_started', 'learning', 'consolidating', 'mastered']).default('not_started'),
  tags: z.array(z.string().trim().min(1).max(20)).max(12, '标签最多 12 个').default([]),
  notes: z.string().max(5000, '笔记不超过 5000 字').default(''),
})

export type KnowledgeDraft = z.input<typeof knowledgeDraftSchema>
export type KnowledgeDraftParsed = z.output<typeof knowledgeDraftSchema>

export const taskDraftSchema = z.object({
  title: z.string().trim().min(1, '请填写任务标题').max(120, '任务标题不超过 120 字'),
  description: z.string().max(2000, '描述不超过 2000 字').default(''),
  subjectId: z.string().nullable().default(null),
  date: optionalDateKeySchema.default(null),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, '时间格式应为 HH:mm')
    .nullable()
    .default(null),
  estimatedMinutes: z
    .number()
    .int('预计时长应为整数')
    .min(1, '预计时长至少 1 分钟')
    .max(24 * 60, '预计时长不超过 24 小时')
    .nullable()
    .default(null),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  knowledgeIds: z.array(z.string()).max(50, '关联知识点过多').default([]),
})

export type TaskDraft = z.input<typeof taskDraftSchema>
export type TaskDraftParsed = z.output<typeof taskDraftSchema>

export const ERROR_TYPES = [
  'concept',
  'principle',
  'implementation',
  'reading',
  'calculation',
  'other',
] as const

export const questionDraftSchema = z.object({
  subjectId: z.string().nullable().default(null),
  knowledgeIds: z.array(z.string()).max(20, '关联知识点过多').default([]),
  content: z.string().trim().min(1, '请填写题目或错题内容').max(5000, '内容不超过 5000 字'),
  userAnswer: z.string().trim().max(5000, '我的答案不超过 5000 字').default(''),
  correctAnswer: z.string().trim().max(5000, '正确答案不超过 5000 字').default(''),
  explanation: z.string().trim().max(5000, '解析不超过 5000 字').default(''),
  errorType: z.enum(ERROR_TYPES).default('concept'),
  source: z.string().trim().max(200, '来源不超过 200 字').default(''),
  dueDate: optionalDateKeySchema,
})

export type QuestionDraft = z.input<typeof questionDraftSchema>
export type QuestionDraftParsed = z.output<typeof questionDraftSchema>

export const reviewResultSchema = z.object({
  reviewItemId: z.string().min(1),
  result: z.enum(['hard', 'ok', 'easy']),
  note: z.string().trim().max(500).default(''),
})

export const focusStartSchema = z.object({
  taskId: z.string().nullable().default(null),
  /** 显式科目；为空时由任务带出，仍然为空则归「未分类」。 */
  subjectId: z.string().nullable().default(null),
  knowledgeIds: z.array(z.string()).default([]),
  targetMinutes: z
    .number()
    .int()
    .min(1, '专注时长至少 1 分钟')
    .max(MAX_FOCUS_MINUTES, `专注时长不超过 ${MAX_FOCUS_MINUTES} 分钟`),
})

export function formatZodError(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues[0]?.message ?? '输入内容不合法'
  }
  if (error instanceof Error) return error.message
  return '操作失败，请重试'
}
