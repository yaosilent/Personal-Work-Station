import { beforeEach, describe, expect, it } from 'vitest'
import { clearAllTables, db } from '@/db/db'
import { AppError } from '@/utils/errors'
import {
  AI_PLAN_INPUT_LIMIT,
  draftsToParsedPlan,
  parseAiPlanResponse,
  suggestPlanFromText,
} from '@/services/ai/plan-suggest'
import type { AiProvider, AiProviderConfig } from '@/services/ai/provider'

const mockConfig: AiProviderConfig = {
  provider: 'mock',
  baseUrl: '',
  model: 'mock-1',
  apiKey: '',
}

const badJsonProvider: AiProvider = {
  id: 'openai-compatible',
  label: '坏输出',
  async complete() {
    return { text: '抱歉，我无法给出 JSON。', provider: 'openai-compatible', model: 'bad', isMock: false }
  },
}

const unauthorizedProvider: AiProvider = {
  id: 'openai-compatible',
  label: '401',
  async complete() {
    throw new AppError('API Key 无效或没有权限')
  },
}

const invalidShapeProvider: AiProvider = {
  id: 'openai-compatible',
  label: '非法形状',
  async complete() {
    return {
      text: JSON.stringify({ tasks: [{ title: '', date: '2026-13-40' }] }),
      provider: 'openai-compatible',
      model: 'bad',
      isMock: false,
    }
  },
}

beforeEach(async () => {
  await clearAllTables()
})

describe('AI 计划解析：Zod 边界', () => {
  it('接受 { tasks: [] } 与裸数组，并拒绝非 JSON', () => {
    expect(parseAiPlanResponse('{"tasks":[{"title":"复习"}]}')).toHaveLength(1)
    expect(parseAiPlanResponse('[{"title":"复习","priority":"high"}]')[0].priority).toBe('high')
    expect(() => parseAiPlanResponse('这不是 JSON')).toThrow('合法 JSON')
  })

  it('拒绝超过 30 条、空标题与不存在的日期', () => {
    const tooMany = JSON.stringify({
      tasks: Array.from({ length: 31 }, (_, index) => ({ title: `任务 ${index + 1}` })),
    })
    expect(() => parseAiPlanResponse(tooMany)).toThrow('AI 返回格式不符合约定')

    expect(() => parseAiPlanResponse('{"tasks":[{"title":""}]}')).toThrow('AI 返回格式不符合约定')
    expect(() =>
      parseAiPlanResponse('{"tasks":[{"title":"复习","date":"2026-02-30"}]}'),
    ).toThrow('AI 返回格式不符合约定')
  })

  it('把草稿转换成与 ParsedTask 对齐的结构', () => {
    const plan = draftsToParsedPlan(
      [
        {
          title: '复习二叉树',
          date: null,
          subjectName: '数据结构',
          estimatedMinutes: 25,
          priority: 'high',
          startTime: '09:00',
          knowledgeTitles: ['二叉树'],
        },
      ],
      { rawText: '原文', today: '2026-12-01' },
    )
    expect(plan.tasks[0]).toMatchObject({
      tempId: 'ai-1',
      title: '复习二叉树',
      date: '2026-12-01',
      subjectName: '数据结构',
      estimatedMinutes: 25,
      priority: 'high',
      startTime: '09:00',
      knowledgeTitles: ['二叉树'],
      completed: false,
      line: 0,
    })
    expect(plan.sourceName).toBe('AI 建议')
  })
})

describe('AI 计划解析：Mock 全流程与失败回退', () => {
  it('Mock 返回可预览草稿，但只读取数据、不写库', async () => {
    const before = await db.tasks.count()
    const result = await suggestPlanFromText('- [ ] 复习二叉树\n- [ ] 做 5 道题', {
      config: mockConfig,
      today: '2026-12-01',
      sourceName: '粘贴的内容',
    })

    expect(result.fallbackUsed).toBe(false)
    if (result.fallbackUsed) return
    expect(result.drafts.length).toBeGreaterThanOrEqual(1)
    expect(result.drafts.length).toBeLessThanOrEqual(30)
    expect(result.suggestion.isMock).toBe(true)
    expect(result.plan.tasks.every((task) => task.date === '2026-12-01')).toBe(true)
    expect(result.plan.tasks[0].tempId).toBe('ai-1')
    expect(await db.tasks.count()).toBe(before)
    expect(await db.plans.count()).toBe(0)
  })

  it('超长输入直接回退，不发送也不写库', async () => {
    const result = await suggestPlanFromText('a'.repeat(AI_PLAN_INPUT_LIMIT + 1), {
      config: mockConfig,
      today: '2026-12-01',
    })
    expect(result.fallbackUsed).toBe(true)
    if (!result.fallbackUsed) return
    expect(result.reason).toContain(String(AI_PLAN_INPUT_LIMIT))
    expect(await db.tasks.count()).toBe(0)
  })

  it('401 与非法 JSON/Zod 输出都回退，且数据库无变化', async () => {
    for (const provider of [unauthorizedProvider, badJsonProvider, invalidShapeProvider]) {
      const result = await suggestPlanFromText('- [ ] 复习二叉树', {
        config: { ...mockConfig, provider: 'openai-compatible', apiKey: 'sk-test' },
        today: '2026-12-01',
        provider,
      })
      expect(result.fallbackUsed).toBe(true)
      if (!result.fallbackUsed) return
      expect(result.reason.length).toBeGreaterThan(0)
    }
    expect(await db.tasks.count()).toBe(0)
    expect(await db.subjects.count()).toBe(0)
    expect(await db.plans.count()).toBe(0)
  })
})