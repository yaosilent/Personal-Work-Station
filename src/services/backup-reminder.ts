import { db } from '@/db/db'
import {
  getLastBackupAt,
  getLastBackupCounts,
  getSetting,
  setSetting,
  SETTING_KEYS,
  type BackupCounts,
} from '@/db/repositories/settings'

/**
 * 备份提醒的判定规则（与 UI 解耦，便于单测）：
 * - 空数据不提醒；
 * - 距上次备份超过 7 天，或距上次备份新增任务/错题各超过 30 条时提醒；
 * - 用户关闭后 3 天内不再在今日页展示（设置页仍显示建议备份）。
 */

export const BACKUP_REMINDER_DAYS = 7
export const BACKUP_REMINDER_NEW_RECORDS = 30
export const BACKUP_REMINDER_SNOOZE_DAYS = 3

const DAY_MS = 24 * 60 * 60 * 1000

export interface BackupReminder {
  due: boolean
  reasons: string[]
  lastBackupAt: number | null
  daysSinceBackup: number | null
  tasksSince: number
  questionsSince: number
  dismissedRecently: boolean
}

export interface BackupReminderInput {
  now: number
  lastBackupAt: number | null
  counts: BackupCounts
  lastCounts: BackupCounts
  dismissedAt: number | null
}

export function evaluateBackupReminder(input: BackupReminderInput): BackupReminder {
  const { now, lastBackupAt, counts, lastCounts, dismissedAt } = input
  const total = counts.tasks + counts.questions
  const dismissedRecently =
    dismissedAt !== null && now - dismissedAt < BACKUP_REMINDER_SNOOZE_DAYS * DAY_MS

  if (total === 0) {
    return {
      due: false,
      reasons: [],
      lastBackupAt,
      daysSinceBackup: null,
      tasksSince: 0,
      questionsSince: 0,
      dismissedRecently,
    }
  }

  const reasons: string[] = []
  const daysSinceBackup =
    lastBackupAt === null ? null : Math.floor((now - lastBackupAt) / DAY_MS)

  if (lastBackupAt === null) {
    reasons.push('还没有导出过备份')
  } else if (daysSinceBackup !== null && daysSinceBackup > BACKUP_REMINDER_DAYS) {
    reasons.push(`距上次备份已 ${daysSinceBackup} 天`)
  }

  const tasksSince = Math.max(0, counts.tasks - lastCounts.tasks)
  const questionsSince = Math.max(0, counts.questions - lastCounts.questions)
  if (tasksSince > BACKUP_REMINDER_NEW_RECORDS) {
    reasons.push(`新增 ${tasksSince} 条任务`)
  }
  if (questionsSince > BACKUP_REMINDER_NEW_RECORDS) {
    reasons.push(`新增 ${questionsSince} 道错题`)
  }

  return {
    due: reasons.length > 0,
    reasons,
    lastBackupAt,
    daysSinceBackup,
    tasksSince,
    questionsSince,
    dismissedRecently,
  }
}

export async function getBackupReminder(now: number = Date.now()): Promise<BackupReminder> {
  const [lastBackupAt, lastCounts, dismissedAt, tasks, questions] = await Promise.all([
    getLastBackupAt(),
    getLastBackupCounts(),
    getSetting<number | null>(SETTING_KEYS.backupReminderDismissedAt, null),
    db.tasks.filter((task) => task.deletedAt === null).count(),
    db.questions.filter((question) => question.deletedAt === null).count(),
  ])
  return evaluateBackupReminder({
    now,
    lastBackupAt,
    counts: { tasks, questions },
    lastCounts,
    dismissedAt,
  })
}

export async function dismissBackupReminder(now: number = Date.now()): Promise<void> {
  await setSetting(SETTING_KEYS.backupReminderDismissedAt, now)
}