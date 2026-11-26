import { describe, expect, it } from 'vitest'
import { getAiProvider, parseAiConfig, type AiProviderConfig } from '@/services/ai/provider'
import { clearAiKey, readAiKey, saveAiKey } from '@/services/ai/key-store'

const mockConfig: AiProviderConfig = {
  provider: 'mock',
  baseUrl: '',
  model: 'mock-1',
  apiKey: '',
}

describe('AI provider boundary', () => {
  it('returns a clearly marked mock suggestion without touching the network', async () => {
    const result = await getAiProvider('mock').complete(mockConfig, {
      system: '不修改任何状态',
      prompt: '复习二叉树',
    })
    expect(result.isMock).toBe(true)
    expect(result.provider).toBe('mock')
    expect(result.text).toContain('Mock')
  })

  it('rejects an incomplete BYOK configuration before sending anything', () => {
    expect(() =>
      parseAiConfig({
        provider: 'openai-compatible',
        baseUrl: '',
        model: 'gpt-4o-mini',
        apiKey: 'sk-test',
      }),
    ).toThrow('请填写接口 Base URL')
  })

  it('keeps the key in the tab session and clears it on demand', () => {
    saveAiKey('  sk-session-only  ')
    expect(readAiKey()).toBe('sk-session-only')
    clearAiKey()
    expect(readAiKey()).toBe('')
  })
})
