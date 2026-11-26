/**
 * 专注计时的纯函数层。
 * 关键约束：不依赖 setInterval 累加秒数，所有时长都由时间戳推导。
 */
import type { FocusSessionStatus } from '@/types/domain'

export interface FocusTimerLike {
  status: FocusSessionStatus
  accumulatedSeconds: number
  lastResumedAt: number | null
  targetSeconds: number
}

/** 当前已专注秒数（运行中含当前区间；暂停时等于累计值）。 */
export function getElapsedSeconds(timer: FocusTimerLike, now: number = Date.now()): number {
  const base = Math.max(0, timer.accumulatedSeconds)
  if (timer.status !== 'running' || timer.lastResumedAt === null) {
    return Math.floor(base)
  }
  const currentSegment = Math.max(0, now - timer.lastResumedAt) / 1000
  return Math.floor(base + currentSegment)
}

export function getRemainingSeconds(timer: FocusTimerLike, now: number = Date.now()): number {
  return Math.max(0, timer.targetSeconds - getElapsedSeconds(timer, now))
}

export function getProgress(timer: FocusTimerLike, now: number = Date.now()): number {
  if (timer.targetSeconds <= 0) return 0
  return Math.min(1, getElapsedSeconds(timer, now) / timer.targetSeconds)
}

export function isTimerFinished(timer: FocusTimerLike, now: number = Date.now()): boolean {
  return timer.status === 'running' && getRemainingSeconds(timer, now) <= 0
}
