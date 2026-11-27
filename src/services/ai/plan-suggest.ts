import { z } from 'zod'
import type { ParsedPlan, ParsedTask } from '@/services/markdown-import'
import { getAiProvider, type AiProvider, type AiProviderConfig, type AiSuggestion } from '@/services/ai/provider'
import { extractJsonText, requestStructured } from '@/services/ai/structured'
import { buildAiMemoryBlock } from '@/services/ai/memory'
import { parseDateKey, toDateKey, todayKey } from '@/utils/date'
import type { ISODate, TaskPriority } from '@/types/domain'

/** 单次送给 AI 的原文上限；超过时回退确定性解析，不截断后偷偷发送。 */
export const AI_PLAN_INPUT_LIMIT = 8000
export const AI_PLAN_MAX_TASKS = 30

const dateKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD')
  .refine((value) => toDateKey(parseDateKey(value)) === value, '日期不存在')

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, '时间格式应为 HH:mm')

export const aiPlanDraftSchema = z.object({
  title: z.string().trim().min(1, '任务标题不能为空').max(120, '任务标题不超过 120 字'),
  date: dateKeySchema.nullable().default(null),
  subjectName: z.string().trim().max(30, '科目名不超过 30 字').nullable().default(null),
  estimatedMinutes: z.number().int().min(1).max(1440).nullable().default(null),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  startTime: timeSchema.nullable().default(null),
  knowledgeTitles: z.array(z.string().trim().min(1).max(80)).max(8, '知识点过多').default([]),
})

export type AiPlanDraft = z.output<typeof aiPlanDraftSchema>

const taskListSchema = z.array(aiPlanDraftSchema).min(1, 'AI 没有给出任务').max(AI_PLAN_MAX_TASKS)

/** 模型可能返回数组或 { tasks: [] }，两种都接受，其余一律拒绝。 */
export const aiPlanPayloadSchema = z.union([
  z.object({ tasks: taskListSchema }),
  taskListSchema,
])

export function parseAiPlanResponse(rawText: string): AiPlanDraft[] {
  let value: unknown
  try {
    value = JSON.parse(extractJsonText(rawText))
  } catch {
    throw new Error('AI 返回的不是合法 JSON，已放弃本次建议')
  }
  const parsed = aiPlanPayloadSchema.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Error(
      `AI 返回格式不符合约定${issue?.message ? `：${issue.message}` : '，已放弃本次建议'}`,
    )
  }
  return Array.isArray(parsed.data) ? parsed.data : parsed.data.tasks
}

export interface AiPlanSuccess {
  fallbackUsed: false
  drafts: AiPlanDraft[]
  plan: ParsedPlan
  suggestion: AiSuggestion
}

export interface AiPlanFallback {
  fallbackUsed: true
  reason: string
}

export type AiPlanResult = AiPlanSuccess | AiPlanFallback

export interface SuggestPlanOptions {
  config: AiProviderConfig
  today?: ISODate
  sourceName?: string
  /** 测试可注入失败/超时 provider，验证回退且不写库。 */
  provider?: AiProvider
}

export const AI_PLAN_SYSTEM =
  '你是学习计划整理助手。只输出 JSON，不修改任何学习数据，不替用户承诺完成。'

function buildPlanPrompt(rawText: string, today: ISODate): string {
  return [
    `今天是 ${today}。`,
    '把下面的自然语言 / Markdown 学习计划整理成 JSON，只输出 {"tasks": [...]}，不要输出解释。',
    '每个任务的字段：',
    '- title：任务标题，1–120 字；',
    `- date：YYYY-MM-DD，无法判断时用 ${today}；`,
    '- subjectName：科目名或 null；',
    '- estimatedMinutes：1–1440 的整数或 null；',
    '- priority："low" | "medium" | "high"；',
    '- startTime："HH:mm" 或 null；',
    '- knowledgeTitles：0–8 个知识点标题。',
    `规则：最多 ${AI_PLAN_MAX_TASKS} 条；不要编造原文没有的任务；保留原文的时间、科目与知识点信息。`,
    '原文：',
    rawText,
  ].join('\n')
}

export function draftsToParsedPlan(
  drafts: AiPlanDraft[],
  options: { rawText: string; today: ISODate; sourceName?: string },
): ParsedPlan {
  const tasks: ParsedTask[] = drafts.map((draft, index) => ({
    tempId: `ai-${index + 1}`,
    title: draft.title,
    date: draft.date ?? options.today,
    subjectName: draft.subjectName || null,
    estimatedMinutes: draft.estimatedMinutes,
    priority: draft.priority as TaskPriority,
    startTime: draft.startTime,
    knowledgeTitles: draft.knowledgeTitles,
    completed: false,
    line: 0,
  }))
  return {
    tasks,
    issues: [],
    rawText: options.rawText,
    sourceName: options.sourceName ?? 'AI 建议',
  }
}

/**
 * 请求 AI 解析计划。任何失败（超长、超时、401、CORS、非法 JSON/Zod 失败）都返回回退结果，
 * 由调用方继续使用确定性解析；本函数不写任何数据。
 */
export async function suggestPlanFromText(
  rawText: string,
  options: SuggestPlanOptions,
): Promise<AiPlanResult> {
  const today = options.today ?? todayKey()
  const provider = options.provider ?? getAiProvider(options.config.provider)
  try {
    if (!rawText.trim()) throw new Error('内容为空，无法解析')
    if (rawText.length > AI_PLAN_INPUT_LIMIT) {
      throw new Error(`内容超过 ${AI_PLAN_INPUT_LIMIT} 字，AI 解析已跳过`)
    }
    const { data, suggestion } = await requestStructured(
      provider,
      options.config,
      {
        system: AI_PLAN_SYSTEM,
        prompt: `${buildPlanPrompt(rawText, today)}${await buildAiMemoryBlock()}`,
        maxTokens: 1200,
        task: 'plan',
      },
      aiPlanPayloadSchema,
    )
    const drafts = Array.isArray(data) ? data : data.tasks
    return {
      fallbackUsed: false,
      drafts,
      plan: draftsToParsedPlan(drafts, {
        rawText,
        today,
        sourceName: options.sourceName ? `AI 建议 · ${options.sourceName}` : 'AI 建议',
      }),
      suggestion,
    }
  } catch (error) {
    return {
      fallbackUsed: true,
      reason: error instanceof Error && error.message ? error.message : 'AI 解析失败，请重试',
    }
  }
}