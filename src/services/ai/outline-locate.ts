import { z } from 'zod'
import { normalizeOutlineTitle } from '@/domain/outline'
import {
  getAiProvider,
  type AiProvider,
  type AiProviderConfig,
  type AiSuggestion,
} from '@/services/ai/provider'
import { requestStructured } from '@/services/ai/structured'
import { buildAiMemoryBlock } from '@/services/ai/memory'

/** 单次最多让 AI 定位的知识点数量，避免一次塞进整本书。 */
export const AI_OUTLINE_MAX = 60

export const aiOutlinePlacementSchema = z.object({
  title: z.string().trim().min(1, '标题不能为空').max(120),
  chapterTitle: z.string().trim().max(120).nullable().default(null),
  level: z.enum(['chapter', 'section']).default('section'),
  reason: z.string().trim().max(300).default(''),
})

export type AiOutlinePlacement = z.output<typeof aiOutlinePlacementSchema>

export const aiOutlinePayloadSchema = z.union([
  z.object({ placements: z.array(aiOutlinePlacementSchema).min(1).max(AI_OUTLINE_MAX) }),
  z.array(aiOutlinePlacementSchema).min(1).max(AI_OUTLINE_MAX),
])

export interface OutlineLocateContext {
  subjectName: string
  /** 已有大章节标题（定位候选），不含小章节，避免 AI 把人挂到学习单元下。 */
  chapters: string[]
  /** 待定位的新知识点标题。 */
  titles: string[]
}

export interface OutlineLocateOptions {
  config: AiProviderConfig
  provider?: AiProvider
}

export interface LocatedOutline {
  placements: AiOutlinePlacement[]
  suggestion: AiSuggestion
}

export const AI_OUTLINE_SYSTEM =
  '你是课程大纲整理助手。只输出 JSON；只能使用用户给出的大章节作为归属，不得编造新科目或改学习状态。'

function buildPrompt(context: OutlineLocateContext): string {
  return [
    '请为下面每个新增知识点建议归属：已有的某个大章节，或作为新的大章节。只输出 {"placements": [...]}。',
    '每个元素的字段：',
    '- title：原样返回给定标题；',
    '- chapterTitle：已有大章节标题，或 null（表示建议新增大章节）；',
    '- level：chapter 或 section；',
    `- reason：一句不超过 40 字的依据。`,
    '规则：只能从“已有大章节”里选，不得编造；拿不准就建议新增大章节；不要输出建议以外的内容。',
    `科目：${context.subjectName}`,
    '已有大章节：',
    ...(context.chapters.length > 0
      ? context.chapters.map((chapter) => `大章节：${chapter}`)
      : ['（暂无，全部建议作为新增大章节）']),
    '新增知识点：',
    ...context.titles.map((title) => `- ${title}`),
  ].join('\n')
}

/**
 * AI 只产出草稿：结果会再按给定标题与已有章节做白名单过滤，
 * 任何编造的标题/章节都会被丢弃；调用方必须让用户确认后才写库。
 */
export async function locateOutlinePoints(
  context: OutlineLocateContext,
  options: OutlineLocateOptions,
): Promise<LocatedOutline> {
  if (context.titles.length === 0) {
    throw new Error('没有可定位的新知识点')
  }
  const provider = options.provider ?? getAiProvider(options.config.provider)
  const memoryBlock = await buildAiMemoryBlock()
  const { data, suggestion } = await requestStructured(
    provider,
    options.config,
    {
      system: AI_OUTLINE_SYSTEM,
      prompt: `${buildPrompt(context)}${memoryBlock}`,
      maxTokens: 1500,
      task: 'outline',
    },
    aiOutlinePayloadSchema,
  )

  const raw = Array.isArray(data) ? data : data.placements
  const allowedTitles = new Map(context.titles.map((title) => [normalizeOutlineTitle(title), title]))
  const allowedChapters = new Map(
    context.chapters.map((chapter) => [normalizeOutlineTitle(chapter), chapter]),
  )

  const placements: AiOutlinePlacement[] = []
  for (const item of raw) {
    const originalTitle = allowedTitles.get(normalizeOutlineTitle(item.title))
    if (!originalTitle) continue
    if (placements.some((entry) => entry.title === originalTitle)) continue
    const chapterTitle = item.chapterTitle
      ? (allowedChapters.get(normalizeOutlineTitle(item.chapterTitle)) ?? null)
      : null
    placements.push({
      ...item,
      title: originalTitle,
      chapterTitle,
      level: chapterTitle ? 'section' : item.level,
    })
  }

  if (placements.length === 0) {
    throw new Error('AI 没有给出可用的定位建议，已放弃本次建议')
  }
  return { placements, suggestion }
}