import { appendChange, CHANGE_LOG_TABLES } from '@/db/change-log'
import { db } from '@/db/db'
import { DEFAULT_FOCUS_MINUTES, MAX_FOCUS_MINUTES } from '@/config'
import type { SettingRecord } from '@/types/domain'

export const SETTING_KEYS = {
  defaultFocusMinutes: 'preferences.defaultFocusMinutes',
  lastBackupAt: 'backup.lastExportedAt',
  /** 上次备份时的任务/错题基数，用于判断“新增 > 30 条”。 */
  lastBackupCounts: 'backup.lastCounts',
  /** 用户手动关闭备份提醒的时间；关闭后 3 天内不再展示。 */
  backupReminderDismissedAt: 'backup.reminderDismissedAt',
  aiProvider: 'ai.provider',
  aiBaseUrl: 'ai.baseUrl',
  aiModel: 'ai.model',
} as const

export interface BackupCounts {
  tasks: number
  questions: number
}

/**
 * 需要写入 changeLog 的设置项。
 * backup.*（本机导出时间/计数/提醒）与 ai.*（本机 provider 配置）属于设备本地状态，
 * 不参与跨设备变更追踪。
 */
const SYNCED_SETTING_KEYS = new Set<string>([SETTING_KEYS.defaultFocusMinutes])

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const record = await db.settings.get(key)
  return record ? (record.value as T) : fallback
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  const record: SettingRecord = { key, value, updatedAt: Date.now() }
  if (!SYNCED_SETTING_KEYS.has(key)) {
    await db.settings.put(record)
    return
  }
  await db.transaction('rw', db.settings, ...CHANGE_LOG_TABLES, async (tx) => {
    const existing = await db.settings.get(key)
    await db.settings.put(record)
    await appendChange(tx, 'settings', key, existing ? 'update' : 'create')
  })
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

/** 记录备份时间与当时的任务/错题数量；只写 settings 表，不涉及业务数据。 */
export async function markBackupExported(timestamp: number): Promise<void> {
  const [tasks, questions] = await Promise.all([
    db.tasks.filter((task) => task.deletedAt === null).count(),
    db.questions.filter((question) => question.deletedAt === null).count(),
  ])
  const counts: BackupCounts = { tasks, questions }
  await Promise.all([
    setSetting(SETTING_KEYS.lastBackupAt, timestamp),
    setSetting(SETTING_KEYS.lastBackupCounts, counts),
  ])
}

export async function getLastBackupCounts(): Promise<BackupCounts> {
  const value = await getSetting<BackupCounts>(SETTING_KEYS.lastBackupCounts, {
    tasks: 0,
    questions: 0,
  })
  return {
    tasks: typeof value?.tasks === 'number' ? value.tasks : 0,
    questions: typeof value?.questions === 'number' ? value.questions : 0,
  }
}

export async function getLastBackupAt(): Promise<number | null> {
  const value = await getSetting<number | null>(SETTING_KEYS.lastBackupAt, null)
  return typeof value === 'number' ? value : null
}
