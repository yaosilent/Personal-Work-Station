import { z } from 'zod'
import { ERROR_TYPES } from '@/db/validation'
import { getAiProvider, type AiProvider, type AiProviderConfig, type AiSuggestion } from '@/services/ai/provider'
import { extractJsonText, requestStructured } from '@/services/ai/structured'
import { buildAiMemoryBlock } from '@/services/ai/memory'
import type { KnowledgeNode } from '@/types/domain'

export const AI_QUESTION_MAX = 3
export const AI_QUESTION_NOTE_LIMIT = 1500

export const aiQuestionDraftSchema = z.object({
  content: z.string().trim().min(1, '题干不能为空').max(2000, '题干不超过 2000 字'),
  correctAnswer: z.string().trim().min(1, '答案不能为空').max(2000, '答案不超过 2000 字'),
  explanation: z.string().trim().max(2000, '解析不超过 2000 字').default(''),
  suggestedErrorType: z.enum(ERROR_TYPES).default('concept'),
})

export type AiQuestionDraft = z.output<typeof aiQuestionDraftSchema>

const questionListSchema = z
  .array(aiQuestionDraftSchema)
  .min(1, 'AI 没有给出题目')
  .max(AI_QUESTION_MAX, `一次最多 ${AI_QUESTION_MAX} 题`)

export const aiQuestionPayloadSchema = z.union([
  z.object({ questions: questionListSchema }),
  questionListSchema,
])

export function parseAiQuestionResponse(rawText: string): AiQuestionDraft[] {
  let value: unknown
  try {
    value = JSON.parse(extractJsonText(rawText))
  } catch {
    throw new Error('AI 返回的不是合法 JSON，已放弃本次建议')
  }
  const parsed = aiQuestionPayloadSchema.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Error(
      `AI 返回格式不符合约定${issue?.message ? `：${issue.message}` : '，已放弃本次建议'}`,
    )
  }
  return Array.isArray(parsed.data) ? parsed.data : parsed.data.questions
}

export type AiQuestionContext = Pick<KnowledgeNode, 'title' | 'summary' | 'goal' | 'notes'>

export interface SuggestQuestionsOptions {
  config: AiProviderConfig
  /** 测试可注入失败/超时 provider，验证不会写库。 */
  provider?: AiProvider
}

export interface SuggestedQuestions {
  questions: AiQuestionDraft[]
  suggestion: AiSuggestion
}

export const AI_QUESTION_SYSTEM =
  '你是学习出题助手。只输出 JSON；只根据用户提供的单个知识点出题，不引用整库其他数据。'

function buildQuestionPrompt(context: AiQuestionContext): string {
  const notes = context.notes.slice(0, AI_QUESTION_NOTE_LIMIT)
  return [
    '请根据下面这个知识点出 1–3 道能检验理解的练习题，只输出 {"questions": [...]}，不要输出解释。',
    '每道题的字段：',
    '- content：题干；',
    '- correctAnswer：参考答案或要点；',
    '- explanation：解析（可空字符串）；',
    `- suggestedErrorType：${ERROR_TYPES.join(' | ')} 之一，表示最容易出现的错误类型。`,
    '要求：题目要能区分“背结论”和“真理解”；不要出与知识点无关的题；不要修改学习状态。',
    '知识点标题：',
    context.title,
    '一句话说明：',
    context.summary || '（未填写）',
    '学习目标：',
    context.goal || '（未填写）',
    '笔记摘要：',
    notes || '（未填写）',
  ].join('\n')
}

/** 只发送当前知识点的标题/简介/目标/笔记摘要，不发送整库。失败直接抛错，不写任何数据。 */
export async function suggestQuestions(
  context: AiQuestionContext,
  options: SuggestQuestionsOptions,
): Promise<SuggestedQuestions> {
  const provider = options.provider ?? getAiProvider(options.config.provider)
  const memoryBlock = await buildAiMemoryBlock()
  const { data, suggestion } = await requestStructured(
    provider,
    options.config,
    {
      system: AI_QUESTION_SYSTEM,
      prompt: `${buildQuestionPrompt(context)}${memoryBlock}`,
      maxTokens: 1200,
      task: 'questions',
    },
    aiQuestionPayloadSchema,
  )
  return {
    questions: Array.isArray(data) ? data : data.questions,
    suggestion,
  }
}