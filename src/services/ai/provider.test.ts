import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAiProvider, parseAiConfig, type AiProviderConfig } from '@/services/ai/provider'
import { clearAiKey, readAiKey, saveAiKey } from '@/services/ai/key-store'

const mockConfig: AiProviderConfig = {
  provider: 'mock',
  baseUrl: '',
  model: 'mock-1',
  apiKey: '',
}

const remoteConfig: AiProviderConfig = {
  provider: 'openai-compatible',
  baseUrl: 'https://example.com/v1',
  model: 'test-model',
  apiKey: 'sk-test',
}

afterEach(() => {
  vi.unstubAllGlobals()
  clearAiKey()
})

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

  it('Mock 对计划/出题/归因返回可直接校验的 JSON', async () => {
    const plan = await getAiProvider('mock').complete(mockConfig, {
      system: '',
      prompt: '今天是 2026-12-01，请整理计划',
      task: 'plan',
    })
    const planData = JSON.parse(plan.text) as { tasks: Array<{ date: string }> }
    expect(planData.tasks.length).toBeGreaterThan(0)
    expect(planData.tasks[0].date).toBe('2026-12-01')

    const questions = await getAiProvider('mock').complete(mockConfig, {
      system: '',
      prompt: '知识点标题：二叉树遍历',
      task: 'questions',
    })
    const questionData = JSON.parse(questions.text) as {
      questions: Array<{ content: string; suggestedErrorType: string }>
    }
    expect(questionData.questions).toHaveLength(2)
    expect(questionData.questions[0].content).toContain('二叉树遍历')

    const attribution = await getAiProvider('mock').complete(mockConfig, {
      system: '',
      prompt: '我的答案：（未填写）',
      task: 'error-type',
    })
    const attributionData = JSON.parse(attribution.text) as { errorType: string; reason: string }
    expect(attributionData.errorType).toBe('concept')
    expect(attributionData.reason.length).toBeGreaterThan(0)
  })

  it('401/403 给出中文提示', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    )
    await expect(
      getAiProvider('openai-compatible').complete(remoteConfig, { system: '', prompt: '' }),
    ).rejects.toThrow('API Key 无效或没有权限')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 403 })),
    )
    await expect(
      getAiProvider('openai-compatible').complete(remoteConfig, { system: '', prompt: '' }),
    ).rejects.toThrow('API Key 无效或没有权限')
  })

  it('CORS/网络失败与超时都有中文提示', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )
    await expect(
      getAiProvider('openai-compatible').complete(remoteConfig, { system: '', prompt: '' }),
    ).rejects.toThrow('CORS')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('aborted', 'AbortError')
      }),
    )
    await expect(
      getAiProvider('openai-compatible').complete(remoteConfig, { system: '', prompt: '' }),
    ).rejects.toThrow('超时')
  })
})
