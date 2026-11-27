import { beforeEach, describe, expect, it } from 'vitest'
import { clearAllTables, db } from '@/db/db'
import { createKnowledgeNode } from '@/db/repositories/knowledge'
import { createQuestion } from '@/db/repositories/questions'
import { AppError } from '@/utils/errors'
import {
  AI_QUESTION_NOTE_LIMIT,
  parseAiQuestionResponse,
  suggestQuestions,
} from '@/services/ai/question-suggest'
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

const context = {
  title: '二叉树遍历',
  summary: '前序、中序、后序与层序遍历',
  goal: '能手写三种递归遍历',
  notes: '中序在二叉搜索树上得到有序序列。',
}

const failingProvider: AiProvider = {
  id: 'openai-compatible',
  label: 'CORS',
  async complete() {
    throw new AppError('无法连接接口；常见原因是网络、CORS 或 Base URL 错误')
  },
}

beforeEach(async () => {
  await clearAllTables()
})

describe('AI 出题：Zod 边界', () => {
  it('拒绝超过 3 题、空答案与非法错误类型', () => {
    const four = JSON.stringify({
      questions: Array.from({ length: 4 }, (_, index) => ({
        content: `题 ${index + 1}`,
        correctAnswer: '答案',
      })),
    })
    expect(() => parseAiQuestionResponse(four)).toThrow('AI 返回格式不符合约定')
    expect(() =>
      parseAiQuestionResponse('{"questions":[{"content":"题","correctAnswer":""}]}'),
    ).toThrow('AI 返回格式不符合约定')
    expect(() =>
      parseAiQuestionResponse(
        '{"questions":[{"content":"题","correctAnswer":"答案","suggestedErrorType":"unknown"}]}',
      ),
    ).toThrow('AI 返回格式不符合约定')
  })

  it('接受 { questions: [] } 与裸数组', () => {
    expect(
      parseAiQuestionResponse(
        '{"questions":[{"content":"题","correctAnswer":"答案","suggestedErrorType":"reading"}]}',
      )[0].suggestedErrorType,
    ).toBe('reading')
    expect(parseAiQuestionResponse('[{"content":"题","correctAnswer":"答案"}]')).toHaveLength(1)
  })
})

describe('AI 出题：Mock 全流程与人工确认', () => {
  it('Mock 返回 1–3 题，只请求当前知识点且不写库', async () => {
    let capturedPrompt = ''
    const captureProvider: AiProvider = {
      id: 'mock',
      label: 'capture',
      async complete(config, request) {
        capturedPrompt = request.prompt
        return getAiProvider('mock').complete(config, request)
      },
    }
    const result = await suggestQuestions(
      { ...context, notes: 'x'.repeat(AI_QUESTION_NOTE_LIMIT + 500) },
      { config: mockConfig, provider: captureProvider },
    )

    expect(result.questions.length).toBeGreaterThanOrEqual(1)
    expect(result.questions.length).toBeLessThanOrEqual(3)
    expect(result.suggestion.isMock).toBe(true)
    expect(capturedPrompt).toContain('二叉树遍历')
    expect(capturedPrompt).not.toContain('x'.repeat(AI_QUESTION_NOTE_LIMIT + 1))
    expect(await db.questions.count()).toBe(0)
    expect(await db.knowledgeNodes.count()).toBe(0)
  })

  it('逐题接受后才写入错题本，source=ai，且不改知识点状态', async () => {
    const node = await createKnowledgeNode({
      subjectId: 'sub-1',
      parentId: null,
      title: '二叉树遍历',
      summary: '前序、中序、后序',
      goal: '能手写递归遍历',
      status: 'not_started',
      tags: [],
      notes: '',
    })
    const result = await suggestQuestions(node, { config: mockConfig })
    const draft = result.questions[0]

    expect(await db.questions.count()).toBe(0)

    const saved = await createQuestion({
      subjectId: node.subjectId,
      knowledgeIds: [node.id],
      content: draft.content,
      userAnswer: '',
      correctAnswer: draft.correctAnswer,
      explanation: draft.explanation,
      errorType: draft.suggestedErrorType,
      source: 'ai',
      dueDate: null,
    })

    expect(saved.source).toBe('ai')
    expect(saved.userAnswer).toBe('')
    expect(await db.questions.count()).toBe(1)
    expect(await db.attempts.count()).toBe(1)
    expect(await db.reviewItems.count()).toBe(1)
    expect((await db.knowledgeNodes.get(node.id))?.status).toBe('not_started')
  })

  it('provider 失败时不写库', async () => {
    await expect(
      suggestQuestions(context, { config: remoteConfig, provider: failingProvider }),
    ).rejects.toThrow('CORS')
    expect(await db.questions.count()).toBe(0)
    expect(await db.reviewItems.count()).toBe(0)
  })
})