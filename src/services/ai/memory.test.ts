import { beforeEach, describe, expect, it } from 'vitest'
import { clearAllTables } from '@/db/db'
import {
  AI_MEMORY_MAX_CHARS,
  AI_MEMORY_PROMPT_LIMIT,
  buildAiMemoryBlock,
  emptyAiMemory,
  getAiMemory,
  parseAiMemory,
  saveAiMemory,
  saveAiMemoryText,
  serializeAiMemory,
} from '@/services/ai/memory'

beforeEach(async () => {
  await clearAllTables()
})

describe('AI memory', () => {
  it('round-trips structured fields through markdown', () => {
    const memory = {
      dailyMinutes: 120,
      restDays: '周六、周日',
      examName: '考研数学一',
      examDate: '2026-12-20',
      tone: 'strict' as const,
      subjectWeights: [{ subjectId: 'sub', name: '数学一', weight: 6 }],
      notes: '下午效率更高。',
    }
    const text = serializeAiMemory(memory)
    expect(text).toContain('# AI 记忆')
    const parsed = parseAiMemory(text)
    expect(parsed).toMatchObject({
      dailyMinutes: 120,
      restDays: '周六、周日',
      examName: '考研数学一',
      examDate: '2026-12-20',
      tone: 'strict',
      notes: '下午效率更高。',
    })
    // 科目权重以名称为准；设置页会按名称重新匹配当前科目 id。
    expect(parsed.subjectWeights).toMatchObject([{ name: '数学一', weight: 6 }])
  })

  it('keeps unrecognized hand-written lines in notes instead of dropping them', () => {
    const memory = parseAiMemory('# AI 记忆\n\n- 每天可用时长：60 分钟\n- 我手写的别的偏好\n')
    expect(memory.dailyMinutes).toBe(60)
    expect(memory.notes).toContain('我手写的别的偏好')
  })

  it('rejects memory longer than the limit without writing', async () => {
    await expect(saveAiMemoryText('x'.repeat(AI_MEMORY_MAX_CHARS + 1))).rejects.toThrow(
      `最多 ${AI_MEMORY_MAX_CHARS} 字`,
    )
    expect(await getAiMemory()).toEqual(emptyAiMemory())
  })

  it('injects nothing when empty and truncates long memory in prompts', async () => {
    expect(await buildAiMemoryBlock()).toBe('')

    await saveAiMemoryText(`# AI 记忆\n${'长'.repeat(AI_MEMORY_PROMPT_LIMIT + 200)}`)
    const block = await buildAiMemoryBlock()

    expect(block).toContain('只读')
    expect(block.length).toBeLessThanOrEqual(AI_MEMORY_PROMPT_LIMIT + 60)
  })

  it('persists through saveAiMemory for the settings page', async () => {
    await saveAiMemory({
      ...emptyAiMemory(),
      dailyMinutes: 45,
      tone: 'warm',
    })
    const memory = await getAiMemory()
    expect(memory.dailyMinutes).toBe(45)
    expect(memory.tone).toBe('warm')
  })
})