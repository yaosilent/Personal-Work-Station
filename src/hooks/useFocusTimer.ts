import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { findActiveSession } from '@/db/repositories/sessions'
import { getElapsedSeconds, getProgress, getRemainingSeconds } from '@/domain/timer'
import type { StudySession } from '@/types/domain'

export interface FocusTimerState {
  /** undefined 表示 IndexedDB 首次加载中 */
  session: StudySession | null | undefined
  loading: boolean
  /** 当前时间戳；运行中每 500ms 更新，供页面做「今天已发生」的实时换算。 */
  now: number
  elapsedSeconds: number
  remainingSeconds: number
  progress: number
  isRunning: boolean
  isPaused: boolean
}

/**
 * 专注计时的唯一数据源：会话来自 IndexedDB，秒数由时间戳推导。
 * 组件只负责渲染，任何“已过多久”都以 getElapsedSeconds 为准。
 */
export function useFocusTimer(): FocusTimerState {
  const session = useLiveQuery(() => findActiveSession(), [])
  const [now, setNow] = useState(() => Date.now())
  const isRunning = session?.status === 'running'

  useEffect(() => {
    if (!isRunning) return
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [isRunning, session?.id])

  if (!session) {
    return {
      session: session ?? null,
      loading: session === undefined,
      now,
      elapsedSeconds: 0,
      remainingSeconds: 0,
      progress: 0,
      isRunning: false,
      isPaused: false,
    }
  }

  return {
    session,
    loading: false,
    now,
    elapsedSeconds: getElapsedSeconds(session, now),
    remainingSeconds: getRemainingSeconds(session, now),
    progress: getProgress(session, now),
    isRunning: session.status === 'running',
    isPaused: session.status === 'paused',
  }
}
