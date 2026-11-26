import { z } from 'zod'
import { AppError } from '@/utils/errors'

export const AI_PROVIDER_IDS = ['mock', 'openai-compatible'] as const
export type AiProviderId = (typeof AI_PROVIDER_IDS)[number]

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

const mockProvider: AiProvider = {
  id: 'mock',
  label: '本地 Mock（不联网）',
  async complete(config, request) {
    return {
      text: `【Mock 建议】先读“${request.prompt.slice(0, 40)}”的核心定义，再用一道小题验证；这里不写入任何掌握度。`,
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
