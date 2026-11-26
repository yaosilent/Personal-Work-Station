import { useEffect, useState } from 'react'
import type { ISODate } from '@/types/domain'
import { todayKey } from '@/utils/date'

/** 本地“今天”日期键；跨午夜自动更新，避免页面停留在昨天。 */
export function useTodayKey(): ISODate {
  const [key, setKey] = useState<ISODate>(() => todayKey())

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = todayKey()
      setKey((previous) => (previous === next ? previous : next))
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  return key
}

/** 以固定间隔刷新 now，用于所有基于时间戳推导的展示。 */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs])

  return now
}
