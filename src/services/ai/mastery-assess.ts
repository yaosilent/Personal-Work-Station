import { z } from 'zod'
import { buildAiMemoryBlock } from '@/services/ai/memory'
import {
  getAiProvider,
  type AiProvider,
  type AiProviderConfig,
  type AiSuggestion,
} from '@/services/ai/provider'
import { requestStructured } from '@/services/ai/structured'
import type { KnowledgeStatus, MasteryAssessment, MasteryEvidenceSnapshot } from '@/types/domain'

export const MASTERY_STATUSES = [
  'not_started',
  'learning',
  'consolidating',
  'mastered',
] as const satisfies readonly KnowledgeStatus[]

const STATUS_LABELS: Record<KnowledgeStatus, string> = {
  not_started: '未开始',
  learning: '学习中',
  consolidating: '待巩固',
  mastered: '已掌握',
}

export const aiMasterySchema = z.object({
  judgement: z.string().trim().min(1, 'AI 必须给出一句话判断').max(300),
  rationale: z.string().trim().min(1, 'AI 必须给出依据').max(800),
  suggestedStatus: z.enum(['not_started', 'learning', 'consolidating', 'mastered']),
  confidence: z.enum(['low', 'medium', 'high']),
})

export type AiMasterySuggestion = z.output<typeof aiMasterySchema>

export interface MasteryContext {
  subjectName: string
  chapterTitle: string | null
  title: string
  summary: string
  goal: string
  notes: string
  currentStatus: KnowledgeStatus
  evidence: MasteryEvidenceSnapshot
  history: MasteryAssessment[]
}

export interface MasteryAssessOptions {
  config: AiProviderConfig
  provider?: AiProvider
}

export interface MasteryAssessResult {
  assessment: AiMasterySuggestion
  suggestion: AiSuggestion
}

export const AI_MASTERY_SYSTEM =
  '你是学习评估助手。只能依据给出的真实作答与错题证据给建议，不能编造分数或证据；最终档位必须由用户确认。'

/** 证据不足时不调用模型：展示「暂无足够数据」，不造分。 */
export function hasEnoughMasteryEvidence(evidence: MasteryEvidenceSnapshot): boolean {
  return evidence.attempts > 0 || evidence.wrongQuestionCount > 0
}

function formatRate(evidence: MasteryEvidenceSnapshot): string {
  if (evidence.correctRate === null) return '暂无'
  return `${Math.round(evidence.correctRate * 100)}%`
}

function buildPrompt(context: MasteryContext): string {
  const evidence = context.evidence
  const history =
    context.history.length === 0
      ? ['（暂无评估记录）']
      : context.history
          .slice(0, 3)
          .map(
            (item) =>
              `- ${new Date(item.createdAt).toISOString().slice(0, 10)}：${STATUS_LABELS[item.fromStatus]} → ${STATUS_LABELS[item.toStatus]}（${item.source}）`,
          )
  return [
    '请依据下面的大纲位置与真实作答证据，给出掌握档位建议。只输出 JSON：',
    '{"judgement":"一句话判断","rationale":"依据，引用具体数字","suggestedStatus":"not_started|learning|consolidating|mastered","confidence":"low|medium|high"}',
    '规则：evidence 里的数字是唯一事实来源，不得外推、不得编造；证据薄弱时 confidence 必须为 low，不要直接建议 mastered。',
    '',
    `科目：${context.subjectName}`,
    `大章节：${context.chapterTitle ?? '（无）'}`,
    `知识点：${context.title}`,
    `简介：${context.summary || '（无）'}`,
    `目标：${context.goal || '（无）'}`,
    `笔记：${context.notes.slice(0, 240) || '（无）'}`,
    `当前档位：${STATUS_LABELS[context.currentStatus]}`,
    '',
    '真实证据：',
    `作答次数：${evidence.attempts}`,
    `答对次数：${evidence.correct}`,
    `正确率：${formatRate(evidence)}`,
    `关联错题数：${evidence.wrongQuestionCount}`,
    `最近作答：${evidence.lastReviewedAt ? new Date(evidence.lastReviewedAt).toISOString().slice(0, 10) : '无'}`,
    '',
    '最近的档位变化：',
    ...history,
  ].join('\n')
}

/** AI 只给判断 + 依据 + 建议档位；落库由用户在界面上确认后另行调用。 */
export async function assessMastery(
  context: MasteryContext,
  options: MasteryAssessOptions,
): Promise<MasteryAssessResult> {
  if (!hasEnoughMasteryEvidence(context.evidence)) {
    throw new Error('暂无足够数据：先做几道题或记录错题，再让 AI 评估掌握度。')
  }
  const provider = options.provider ?? getAiProvider(options.config.provider)
  const memoryBlock = await buildAiMemoryBlock()
  const { data, suggestion } = await requestStructured(
    provider,
    options.config,
    {
      system: AI_MASTERY_SYSTEM,
      prompt: `${buildPrompt(context)}${memoryBlock}`,
      maxTokens: 700,
      task: 'mastery',
    },
    aiMasterySchema,
  )
  return { assessment: data, suggestion }
}