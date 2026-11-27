import { z } from 'zod'
import { AppError } from '@/utils/errors'
import type { AiProvider, AiProviderConfig, AiRequest, AiSuggestion } from '@/services/ai/provider'

const FENCED_JSON = /```(?:json)?\s*([\s\S]*?)```/i

/** 模型常把 JSON 放进代码块或前后加解释，这里只取最外层 JSON 文本。 */
export function extractJsonText(raw: string): string {
  const trimmed = raw.trim()
  const fenced = FENCED_JSON.exec(trimmed)
  if (fenced) return fenced[1].trim()
  const start = trimmed.search(/[[{]/)
  if (start === -1) return trimmed
  const end = Math.max(trimmed.lastIndexOf(']'), trimmed.lastIndexOf('}'))
  return end > start ? trimmed.slice(start, end + 1) : trimmed.slice(start)
}

export interface StructuredResult<T> {
  data: T
  suggestion: AiSuggestion
}

/**
 * 调用 provider 并把文本解析成结构化结果。
 * 解析或校验失败必须抛错，调用方不得把半成品当作建议展示或写入。
 */
export async function requestStructured<T>(
  provider: AiProvider,
  config: AiProviderConfig,
  request: AiRequest,
  schema: z.ZodType<T>,
): Promise<StructuredResult<T>> {
  const suggestion = await provider.complete(config, request)

  let raw: unknown
  try {
    raw = JSON.parse(extractJsonText(suggestion.text))
  } catch {
    throw new AppError('AI 返回的不是合法 JSON，已放弃本次建议')
  }

  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new AppError(
      `AI 返回格式不符合约定${issue?.message ? `：${issue.message}` : '，已放弃本次建议'}`,
    )
  }
  return { data: parsed.data, suggestion }
}