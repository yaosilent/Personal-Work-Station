import { z } from 'zod'
import { ERROR_TYPES } from '@/db/validation'
import {
  getAiProvider,
  type AiProvider,
  type AiProviderConfig,
  type AiSuggestion,
} from '@/services/ai/provider'
import { extractJsonText, requestStructured } from '@/services/ai/structured'
import { buildAiMemoryBlock } from '@/services/ai/memory'
import type { ErrorType, Question } from '@/types/domain'

export const AI_ATTRIBUTION_TEXT_LIMIT = 1500

export const aiErrorAttributionSchema = z.object({
  errorType: z.enum(ERROR_TYPES),
  reason: z.string().trim().min(1, '原因不能为空').max(200, '原因不超过 200 字'),
})

export type AiErrorAttribution = z.output<typeof aiErrorAttributionSchema>

export function parseAiErrorAttributionResponse(rawText: string): AiErrorAttribution {
  let value: unknown
  try {
    value = JSON.parse(extractJsonText(rawText))
  } catch {
    throw new Error('AI 返回的不是合法 JSON，已放弃本次建议')
  }
  const parsed = aiErrorAttributionSchema.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Error(
      `AI 返回格式不符合约定${issue?.message ? `：${issue.message}` : '，已放弃本次建议'}`,
    )
  }
  return parsed.data
}

export type ErrorAttributionContext = Pick<
  Question,
  'content' | 'userAnswer' | 'correctAnswer' | 'explanation'
>

export interface SuggestErrorTypeOptions {
  config: AiProviderConfig
  /** 测试可注入失败/超时 provider，验证不会写库。 */
  provider?: AiProvider
}

export interface SuggestedErrorType extends AiErrorAttribution {
  suggestion: AiSuggestion
}

export const AI_ATTRIBUTION_SYSTEM =
  '你是错题归因助手。只输出 JSON；只给错误类型建议，不改写用户答案，不判断掌握度。'

function clip(value: string): string {
  return value.slice(0, AI_ATTRIBUTION_TEXT_LIMIT) || '（未填写）'
}

function buildAttributionPrompt(context: ErrorAttributionContext): string {
  return [
    '根据题干、我的答案、正确答案与已有解析，判断最可能的错误类型，并给一句原因。',
    `只输出 {"errorType":"...","reason":"..."}，errorType 只能是：${ERROR_TYPES.join(' | ')}。`,
    '不要改写我的答案；不要输出“已掌握/未掌握”的结论。',
    '题干：',
    clip(context.content),
    '我的答案：',
    clip(context.userAnswer),
    '正确答案：',
    clip(context.correctAnswer),
    '已有解析：',
    clip(context.explanation),
  ].join('\n')
}

/** 只发送当前错题的四个文本字段；不写库，确认由调用方完成。 */
export async function suggestErrorType(
  context: ErrorAttributionContext,
  options: SuggestErrorTypeOptions,
): Promise<SuggestedErrorType> {
  const provider = options.provider ?? getAiProvider(options.config.provider)
  const memoryBlock = await buildAiMemoryBlock()
  const { data, suggestion } = await requestStructured(
    provider,
    options.config,
    {
      system: AI_ATTRIBUTION_SYSTEM,
      prompt: `${buildAttributionPrompt(context)}${memoryBlock}`,
      maxTokens: 300,
      task: 'error-type',
    },
    aiErrorAttributionSchema,
  )
  return {
    errorType: data.errorType as ErrorType,
    reason: data.reason,
    suggestion,
  }
}