import { describe, expect, it } from 'vitest'
import {
  getElapsedSeconds,
  getProgress,
  getRemainingSeconds,
  isTimerFinished,
  type FocusTimerLike,
} from '@/domain/timer'

const base: FocusTimerLike = {
  status: 'running',
  accumulatedSeconds: 120,
  lastResumedAt: 1_000_000,
  targetSeconds: 1500,
}

describe('focus timer', () => {
  it('derives elapsed time from timestamps instead of ticking counters', () => {
    expect(getElapsedSeconds(base, 1_060_000)).toBe(180)
  })

  it('does not advance while paused', () => {
    const paused: FocusTimerLike = { ...base, status: 'paused', lastResumedAt: null }
    expect(getElapsedSeconds(paused, 9_999_999)).toBe(120)
  })

  it('rounds down partial seconds for display, without accumulating drift', () => {
    expect(getElapsedSeconds(base, 1_000_900)).toBe(120)
    expect(getElapsedSeconds(base, 1_001_000)).toBe(121)
  })

  it('clamps remaining time and progress', () => {
    expect(getRemainingSeconds(base, 1_000_000 + 10_000_000)).toBe(0)
    expect(getProgress(base, 2_500_000)).toBe(1)
  })

  it('recognizes a finished target', () => {
    expect(isTimerFinished(base, 1_000_000 + 1_380_000)).toBe(true)
    expect(isTimerFinished(base, 1_000_000 + 1_000)).toBe(false)
  })

  it('handles sessions crossing midnight because only timestamps matter', () => {
    const lateNight = { ...base, lastResumedAt: Date.parse('2026-11-26T23:50:00+08:00') }
    const afterMidnight = Date.parse('2026-11-27T00:20:00+08:00')
    expect(getElapsedSeconds(lateNight, afterMidnight)).toBe(120 + 30 * 60)
  })
})
