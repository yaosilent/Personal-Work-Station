/**
 * 日期工具：全应用使用“本地日期键”YYYY-MM-DD，
 * 不使用 toISOString()（会因时区把日期推前/推后一天）。
 */
import type { ISODate } from '@/types/domain'

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

export function toDateKey(date: Date = new Date()): ISODate {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function todayKey(): ISODate {
  return toDateKey()
}

/** 用本地时间解析日期键，避免 new Date('YYYY-MM-DD') 的 UTC 偏移。 */
export function parseDateKey(key: ISODate): Date {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1)
}

export function addDaysKey(key: ISODate, days: number): ISODate {
  const date = parseDateKey(key)
  date.setDate(date.getDate() + days)
  return toDateKey(date)
}

export function startOfDayTimestamp(date: Date = new Date()): number {
  const copy = new Date(date)
  copy.setHours(0, 0, 0, 0)
  return copy.getTime()
}

export function endOfDayTimestamp(date: Date = new Date()): number {
  const copy = new Date(date)
  copy.setHours(23, 59, 59, 999)
  return copy.getTime()
}

export function timestampRangeOfDay(key: ISODate): { start: number; end: number } {
  const start = startOfDayTimestamp(parseDateKey(key))
  const end = start + 24 * 60 * 60 * 1000 - 1
  return { start, end }
}

export function weekdayShort(key: ISODate): string {
  return WEEKDAYS[parseDateKey(key).getDay()]
}

/** “2026年11月26日 · 周四” */
export function formatDateHeading(key: ISODate = todayKey()): string {
  const date = parseDateKey(key)
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 · ${weekdayShort(key)}`
}

/** “11月26日 周四” */
export function formatDateShort(key: ISODate): string {
  const date = parseDateKey(key)
  return `${date.getMonth() + 1}月${date.getDate()}日 ${weekdayShort(key)}`
}

/** 今天 / 明天 / 昨天 / 11月26日 */
export function formatDateLabel(key: ISODate, base: ISODate = todayKey()): string {
  if (key === base) return '今天'
  if (key === addDaysKey(base, 1)) return '明天'
  if (key === addDaysKey(base, -1)) return '昨天'
  return formatDateShort(key)
}

export function isOverdue(key: ISODate | null, base: ISODate = todayKey()): boolean {
  return key !== null && key < base
}

export function greeting(date: Date = new Date()): string {
  const hour = date.getHours()
  if (hour < 5) return '凌晨好'
  if (hour < 9) return '早上好'
  if (hour < 12) return '上午好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

export function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** 90 → “1 小时 30 分钟”；45 → “45 分钟” */
export function formatMinutes(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return '0 分钟'
  const minutes = Math.round(totalMinutes)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} 分钟`
  if (rest === 0) return `${hours} 小时`
  return `${hours} 小时 ${rest} 分钟`
}

/** 秒 → mm:ss / h:mm:ss */
export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const seconds = safe % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}
