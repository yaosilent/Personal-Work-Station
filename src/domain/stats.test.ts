import { describe, expect, it } from 'vitest'
import { getTaskCompletion } from '@/domain/stats'

describe('T-07 完成率口径', () => {
  it('没有任务时返回 null，而不是 0%', () => {
    expect(getTaskCompletion([])).toEqual({ done: 0, total: 0, rate: null })
  })

  it('只统计未取消任务，已完成数不冒充总数', () => {
    const completion = getTaskCompletion([
      { status: 'done' },
      { status: 'done' },
      { status: 'todo' },
      { status: 'doing' },
      { status: 'cancelled' },
    ])
    expect(completion.done).toBe(2)
    expect(completion.total).toBe(4)
    expect(completion.rate).toBe(0.5)
  })
})