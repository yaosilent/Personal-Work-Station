import { beforeEach, describe, expect, it } from 'vitest'
import { clearAllTables, db } from '@/db/db'
import {
  createQuestion,
  getQuestion,
  updateQuestionErrorType,
} from '@/db/repositories/questions'
import { AppError } from '@/utils/errors'
import {
  AI_ATTRIBUTION_TEXT_LIMIT,
  parseAiErrorAttributionResponse,
  suggestErrorType,
} from '@/services/ai/error-attribution'
import { getAiProvider, type AiProvider, type AiProviderConfig } from '@/services/ai/provider'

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

const failingProvider: AiProvider = {
  id: 'openai-compatible',
  label: '超时',
  async complete() {
    throw new AppError('请求超时；如果浏览器拦截了跨域请求，请检查接口 CORS 设置')
  },
}

async function newQuestion() {
  return createQuestion({
    subjectId: null,
    knowledgeIds: [],
    content: '二叉树中序遍历的顺序？',
    userAnswer: '根-左-右',
    correctAnswer: '左-根-右',
    explanation: '递归顺序写反了。',
    errorType: 'concept',
    source: 'manual',
    dueDate: null,
  })
}

beforeEach(async () => {
  await clearAllTables()
})

describe('AI 错题归因：Zod 边界', () => {
  it('拒绝非 JSON、非法错误类型与空原因', () => {
    expect(() => parseAiErrorAttributionResponse('不是 JSON')).toThrow('合法 JSON')
    expect(() =>
      parseAiErrorAttributionResponse('{"errorType":"unknown","reason":"x"}'),
    ).toThrow('AI 返回格式不符合约定')
    expect(() => parseAiErrorAttributionResponse('{"errorType":"concept","reason":""}')).toThrow(
      'AI 返回格式不符合约定',
    )
  })

  it('接受合法的错误类型与原因', () => {
    expect(
      parseAiErrorAttributionResponse(
        '{"errorType":"reading","reason":"看漏了题目中的否定条件。"}',
      ),
    ).toEqual({ errorType: 'reading', reason: '看漏了题目中的否定条件。' })
  })
})

describe('AI 错题归因：Mock 全流程与人工确认', () => {
  it('建议阶段只读取，数据库保持原样', async () => {
    const question = await newQuestion()
    const result = await suggestErrorType(question, { config: mockConfig })

    expect(['concept', 'principle']).toContain(result.errorType)
    expect(result.reason.length).toBeGreaterThan(0)
    expect(result.suggestion.isMock).toBe(true)
    expect((await getQuestion(question.id))?.errorType).toBe('concept')
  })

  it('只发送本题字段，长文本按上限截断', async () => {
    let capturedPrompt = ''
    const captureProvider: AiProvider = {
      id: 'mock',
      label: 'capture',
      async complete(config, request) {
        capturedPrompt = request.prompt
        return getAiProvider('mock').complete(config, request)
      },
    }
    await suggestErrorType(
      {
        content: '题干',
        userAnswer: 'y'.repeat(AI_ATTRIBUTION_TEXT_LIMIT + 200),
        correctAnswer: '正确答案',
        explanation: '解析',
      },
      { config: mockConfig, provider: captureProvider },
    )

    expect(capturedPrompt).toContain('题干')
    expect(capturedPrompt).toContain('正确答案')
    expect(capturedPrompt).not.toContain('y'.repeat(AI_ATTRIBUTION_TEXT_LIMIT + 1))
  })

  it('确认后只更新 errorType，不覆盖用户答案，也不改其他表', async () => {
    const question = await newQuestion()
    const beforeAttempts = await db.attempts.count()
    const beforeReviews = await db.reviewItems.count()

    await suggestErrorType(question, { config: mockConfig })
    const updated = await updateQuestionErrorType(question.id, 'principle')

    expect(updated.errorType).toBe('principle')
    expect(updated.userAnswer).toBe('根-左-右')
    expect(updated.correctAnswer).toBe('左-根-右')
    expect(updated.content).toBe('二叉树中序遍历的顺序？')
    expect(updated.explanation).toBe('递归顺序写反了。')

    const reloaded = await getQuestion(question.id)
    expect(reloaded?.errorType).toBe('principle')
    expect(reloaded?.userAnswer).toBe('根-左-右')
    expect(await db.attempts.count()).toBe(beforeAttempts)
    expect(await db.reviewItems.count()).toBe(beforeReviews)
  })

  it('provider 超时/失败时不写库', async () => {
    const question = await newQuestion()
    await expect(
      suggestErrorType(question, { config: remoteConfig, provider: failingProvider }),
    ).rejects.toThrow('超时')
    expect((await getQuestion(question.id))?.errorType).toBe('concept')
  })
})