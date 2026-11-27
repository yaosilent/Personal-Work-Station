import { z } from 'zod'
import { AppError } from '@/utils/errors'
import { toDateKey } from '@/utils/date'

export const AI_PROVIDER_IDS = ['mock', 'openai-compatible'] as const
export type AiProviderId = (typeof AI_PROVIDER_IDS)[number]

/** 结构化建议的类型；Mock 据此返回可直接演示的 JSON。 */
export type AiTaskKind = 'text' | 'plan' | 'questions' | 'error-type' | 'outline' | 'mastery'

export interface AiProviderConfig {
  provider: AiProviderId
  baseUrl: string
  model: string
  apiKey: string
}

export interface AiRequest {
  system: string
  prompt: string
  maxTokens?: number
  task?: AiTaskKind
}

export interface AiSuggestion {
  text: string
  provider: AiProviderId
  model: string
  /** mock 结果必须显式标记，避免被当成真实模型输出写入数据 */
  isMock: boolean
}

export interface AiProvider {
  id: AiProviderId
  label: string
  complete(config: AiProviderConfig, request: AiRequest): Promise<AiSuggestion>
}

const configSchema = z.object({
  provider: z.enum(AI_PROVIDER_IDS),
  baseUrl: z.string().trim().max(300),
  model: z.string().trim().min(1, '请填写模型名称').max(120),
  apiKey: z.string().max(500),
})

const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string(),
        }),
      }),
    )
    .min(1, '模型没有返回内容'),
})

function mockText(prompt: string): string {
  return `【Mock 建议】先读“${prompt.slice(0, 40)}”的核心定义，再用一道小题验证；这里不写入任何掌握度。`
}

function mockPlanJson(prompt: string): string {
  const today = /今天是\s*(\d{4}-\d{2}-\d{2})/.exec(prompt)?.[1] ?? toDateKey(new Date())
  return JSON.stringify({
    tasks: [
      {
        title: '复习核心概念并整理一张对比表',
        date: today,
        subjectName: null,
        estimatedMinutes: 25,
        priority: 'medium',
        startTime: null,
        knowledgeTitles: [],
      },
      {
        title: '做 5 道对应练习并订正',
        date: today,
        subjectName: null,
        estimatedMinutes: 45,
        priority: 'high',
        startTime: null,
        knowledgeTitles: [],
      },
    ],
  })
}

function mockQuestionsJson(prompt: string): string {
  const title = /知识点标题：\s*(.+)/.exec(prompt)?.[1]?.trim() || '这个知识点'
  return JSON.stringify({
    questions: [
      {
        content: `请用自己的话解释“${title}”的核心定义，并举一个适用场景。`,
        correctAnswer: '能说清定义、边界与一个正确场景即可。',
        explanation: '检查是否只是背结论，而没有理解定义中的限定条件。',
        suggestedErrorType: 'concept',
      },
      {
        content: `在什么情况下“${title}”最容易用错？说明原因。`,
        correctAnswer: '指出一个典型误用场景，并说明与正确做法的差别。',
        explanation: '如果只能说出结论、说不出原因，通常属于原理不熟。',
        suggestedErrorType: 'principle',
      },
    ],
  })
}

function mockMasteryJson(prompt: string): string {
  const attempts = Number(/作答次数：(\d+)/.exec(prompt)?.[1] ?? 0)
  const correct = Number(/答对次数：(\d+)/.exec(prompt)?.[1] ?? 0)
  const rate = attempts > 0 ? correct / attempts : 0
  const suggestedStatus =
    attempts === 0 ? 'consolidating' : rate >= 0.8 ? 'mastered' : rate >= 0.5 ? 'consolidating' : 'learning'
  return JSON.stringify({
    judgement:
      attempts === 0
        ? 'Mock：还没有作答记录，先按“待巩固”给建议。'
        : `Mock：作答 ${attempts} 次、答对 ${correct} 次，据此建议调整档位。`,
    rationale:
      'Mock 只依据真实作答统计给出建议，不推算掌握度；请结合自己的感受确认后再落库。',
    suggestedStatus,
    confidence: attempts >= 5 ? 'medium' : 'low',
  })
}

function mockErrorTypeJson(prompt: string): string {
  const emptyAnswer = /我的答案：\s*（未填写）/.test(prompt)
  return JSON.stringify({
    errorType: emptyAnswer ? 'concept' : 'principle',
    reason: emptyAnswer
      ? '没有留下作答痕迹，先按“概念不清”处理，建议重看定义并补一次作答。'
      : '答案与正确答案存在关键步骤差异，更像“原理不熟”，建议写出推导过程。',
  })
}

function mockOutlineJson(prompt: string): string {
  const titles = [...prompt.matchAll(/^- (.+)$/gm)].map((match) => match[1].trim())
  const chapters = [...prompt.matchAll(/^大章节：(.+)$/gm)].map((match) => match[1].trim())
  const placements = titles.map((title) => {
    const hit = chapters.find(
      (chapter) => [...chapter].filter((char) => title.includes(char)).length >= 2,
    )
    return {
      title,
      chapterTitle: hit ?? null,
      level: hit ? 'section' : 'chapter',
      reason: hit
        ? `Mock：与“${hit}”有共同关键词，建议挂到该章节下`
        : 'Mock：没有匹配到大章节，建议作为新的大章节草稿',
    }
  })
  return JSON.stringify({ placements })
}

const mockProvider: AiProvider = {
  id: 'mock',
  label: '本地 Mock（不联网）',
  async complete(config, request) {
    const text =
      request.task === 'plan'
        ? mockPlanJson(request.prompt)
        : request.task === 'questions'
          ? mockQuestionsJson(request.prompt)
          : request.task === 'error-type'
            ? mockErrorTypeJson(request.prompt)
            : request.task === 'outline'
              ? mockOutlineJson(request.prompt)
              : request.task === 'mastery'
                ? mockMasteryJson(request.prompt)
                : mockText(request.prompt)
    return {
      text,
      provider: 'mock',
      model: config.model || 'mock',
      isMock: true,
    }
  },
}

const openAiCompatibleProvider: AiProvider = {
  id: 'openai-compatible',
  label: 'OpenAI 兼容接口（BYOK）',
  async complete(config, request) {
    const parsed = configSchema.parse(config)
    if (!parsed.baseUrl) throw new AppError('请填写接口 Base URL')
    if (!parsed.apiKey.trim()) throw new AppError('请先填写 API Key')

    let endpoint: string
    try {
      endpoint = `${parsed.baseUrl.replace(/\/+$/, '')}/chat/completions`
      const url = new URL(endpoint)
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('bad protocol')
    } catch {
      throw new AppError('Base URL 格式不正确')
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 20_000)
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${parsed.apiKey}`,
        },
        body: JSON.stringify({
          model: parsed.model,
          temperature: 0.2,
          max_tokens: request.maxTokens ?? 300,
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.prompt },
          ],
        }),
        signal: controller.signal,
      })

      if (response.status === 401 || response.status === 403) {
        throw new AppError('API Key 无效或没有权限')
      }
      if (!response.ok) {
        throw new AppError(`接口返回 ${response.status}，请检查 Base URL 与模型名`)
      }

      const raw: unknown = await response.json()
      const parsedResponse = responseSchema.safeParse(raw)
      if (!parsedResponse.success) {
        throw new AppError('接口返回格式不符合 OpenAI 兼容约定')
      }

      return {
        text: parsedResponse.data.choices[0].message.content.trim(),
        provider: 'openai-compatible',
        model: parsed.model,
        isMock: false,
      }
    } catch (error) {
      if (error instanceof AppError) throw error
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new AppError('请求超时；如果浏览器拦截了跨域请求，请检查接口 CORS 设置')
      }
      throw new AppError('无法连接接口；常见原因是网络、CORS 或 Base URL 错误')
    } finally {
      clearTimeout(timer)
    }
  },
}

export function getAiProvider(id: AiProviderId): AiProvider {
  return id === 'mock' ? mockProvider : openAiCompatibleProvider
}

export function parseAiConfig(config: AiProviderConfig): AiProviderConfig {
  const parsed = configSchema.parse(config)
  if (parsed.provider === 'openai-compatible' && !parsed.baseUrl) {
    throw new AppError('请填写接口 Base URL')
  }
  return parsed
}
