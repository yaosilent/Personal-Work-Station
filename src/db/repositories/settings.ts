import { db } from '@/db/db'
import { DEFAULT_FOCUS_MINUTES, MAX_FOCUS_MINUTES } from '@/config'
import type { SettingRecord } from '@/types/domain'

export const SETTING_KEYS = {
  defaultFocusMinutes: 'preferences.defaultFocusMinutes',
  lastBackupAt: 'backup.lastExportedAt',
  aiProvider: 'ai.provider',
  aiBaseUrl: 'ai.baseUrl',
  aiModel: 'ai.model',
} as const

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const record = await db.settings.get(key)
  return record ? (record.value as T) : fallback
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  const record: SettingRecord = { key, value, updatedAt: Date.now() }
  await db.settings.put(record)
}

export async function getDefaultFocusMinutes(): Promise<number> {
  const value = await getSetting<number>(SETTING_KEYS.defaultFocusMinutes, DEFAULT_FOCUS_MINUTES)
  if (!Number.isFinite(value)) return DEFAULT_FOCUS_MINUTES
  return Math.min(MAX_FOCUS_MINUTES, Math.max(1, Math.round(value)))
}

export async function setDefaultFocusMinutes(minutes: number): Promise<void> {
  const safe = Math.min(MAX_FOCUS_MINUTES, Math.max(1, Math.round(minutes)))
  await setSetting(SETTING_KEYS.defaultFocusMinutes, safe)
}

export async function markBackupExported(timestamp: number): Promise<void> {
  await setSetting(SETTING_KEYS.lastBackupAt, timestamp)
}

export async function getLastBackupAt(): Promise<number | null> {
  const value = await getSetting<number | null>(SETTING_KEYS.lastBackupAt, null)
  return typeof value === 'number' ? value : null
}
