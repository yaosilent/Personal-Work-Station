import { describe, expect, it } from 'vitest'
import {
  aiMasterySchema,
  assessMastery,
  hasEnoughMasteryEvidence,
} from '@/services/ai/mastery-assess'
import type { AiProvider, AiProviderConfig } from '@/services/ai/provider'
import type { MasteryEvidenceSnapshot } from '@/types/domain'

const config: AiProviderConfig = {
  provider: 'mock',
  baseUrl: '',
  model: 'mock-1',
  apiKey: '',
}

const evidence: MasteryEvidenceSnapshot = {
  attempts: 6,
  correct: 5,
  correctRate: 5 / 6,
  wrongQuestionCount: 2,
  lastReviewedAt: Date.now(),
}

const context = {
  subjectName: '数据结构',
  chapterTitle: '树与二叉树',
  title: '中序遍历',
  summary: '',
  goal: '能默写非递归写法',
  notes: '栈模拟递归。',
  currentStatus: 'learning' as const,
  evidence,
  history: [],
}

describe('AI 掌握度评估', () => {
  it('refuses to assess without real evidence', async () => {
    expect(hasEnoughMasteryEvidence({ ...evidence, attempts: 0, wrongQuestionCount: 0 })).toBe(false)
    await expect(
      assessMastery(
        { ...context, evidence: { ...evidence, attempts: 0, wrongQuestionCount: 0 } },
        { config },
      ),
    ).rejects.toThrow('暂无足够数据')
  })

  it('returns a schema-valid suggestion with rationale', async () => {
    const result = await assessMastery(context, { config })
    expect(() => aiMasterySchema.parse(result.assessment)).not.toThrow()
    expect(result.assessment.suggestedStatus).toBe('mastered')
    expect(result.assessment.rationale.length).toBeGreaterThan(0)
    expect(result.suggestion.isMock).toBe(true)
  })

  it('injects the read-only memory block and real evidence into the prompt', async () => {
    let captured = ''
    const provider: AiProvider = {
      id: 'mock',
      label: 'capture',
      async complete(_config, request) {
        captured = request.prompt
        return {
          text: JSON.stringify({
            judgement: '仍待巩固',
            rationale: '作答次数不少但错题仍存在，先巩固。',
            suggestedStatus: 'consolidating',
            confidence: 'medium',
          }),
          provider: 'mock',
          model: 'capture',
          isMock: true,
        }
      },
    }

    await assessMastery(context, { config, provider })
    expect(captured).toContain('作答次数：6')
    expect(captured).toContain('正确率：83%')
    expect(captured).toContain('不得编造')
  })
})