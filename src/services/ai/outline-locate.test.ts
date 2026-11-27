import { describe, expect, it } from 'vitest'
import { locateOutlinePoints } from '@/services/ai/outline-locate'
import type { AiProvider, AiProviderConfig } from '@/services/ai/provider'

const mockConfig: AiProviderConfig = {
  provider: 'mock',
  baseUrl: '',
  model: 'mock-1',
  apiKey: '',
}

const context = {
  subjectName: '数据结构',
  chapters: ['线性表', '树与二叉树'],
  titles: ['顺序表', '二叉树遍历', '图的最短路'],
}

describe('AI 大纲定位', () => {
  it('returns placements limited to the given titles and chapters', async () => {
    const result = await locateOutlinePoints(context, { config: mockConfig })

    expect(result.suggestion.isMock).toBe(true)
    for (const placement of result.placements) {
      expect(context.titles).toContain(placement.title)
      if (placement.chapterTitle) expect(context.chapters).toContain(placement.chapterTitle)
    }
  })

  it('drops invented titles and chapters instead of trusting the model', async () => {
    const inventingProvider: AiProvider = {
      id: 'mock',
      label: 'invent',
      async complete() {
        return {
          text: JSON.stringify({
            placements: [
              { title: '不存在的知识点', chapterTitle: null, level: 'chapter', reason: '编造' },
              { title: '顺序表', chapterTitle: '编造的大章节', level: 'section', reason: '编造' },
              { title: '二叉树遍历', chapterTitle: '树与二叉树', level: 'section', reason: '合理' },
            ],
          }),
          provider: 'mock',
          model: 'invent',
          isMock: true,
        }
      },
    }

    const result = await locateOutlinePoints(context, {
      config: mockConfig,
      provider: inventingProvider,
    })

    expect(result.placements).toEqual([
      {
        title: '顺序表',
        chapterTitle: null,
        level: 'section',
        reason: '编造',
      },
      {
        title: '二叉树遍历',
        chapterTitle: '树与二叉树',
        level: 'section',
        reason: '合理',
      },
    ])
  })

  it('refuses to run without any new titles', async () => {
    await expect(
      locateOutlinePoints({ ...context, titles: [] }, { config: mockConfig }),
    ).rejects.toThrow('没有可定位的新知识点')
  })
})