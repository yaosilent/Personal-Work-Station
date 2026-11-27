import { getSetting, SETTING_KEYS } from '@/db/repositories/settings'
import { readAiKey } from '@/services/ai/key-store'
import {
  AI_PROVIDER_IDS,
  parseAiConfig,
  type AiProviderConfig,
  type AiProviderId,
} from '@/services/ai/provider'

/**
 * 读取当前标签页的 AI 配置：
 * - provider/baseUrl/model 存在 settings（可跨刷新保留）；
 * - API Key 只从 sessionStorage 读取，绝不写入 IndexedDB。
 */
export async function loadAiConfig(): Promise<AiProviderConfig> {
  const [savedProvider, baseUrl, model] = await Promise.all([
    getSetting<AiProviderId>(SETTING_KEYS.aiProvider, 'mock'),
    getSetting(SETTING_KEYS.aiBaseUrl, 'https://api.openai.com/v1'),
    getSetting(SETTING_KEYS.aiModel, 'gpt-4o-mini'),
  ])
  const provider = AI_PROVIDER_IDS.includes(savedProvider) ? savedProvider : 'mock'
  return parseAiConfig({ provider, baseUrl, model, apiKey: readAiKey() })
}