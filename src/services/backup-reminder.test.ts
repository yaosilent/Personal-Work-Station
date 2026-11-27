import { beforeEach, describe, expect, it } from 'vitest'
import { clearAllTables } from '@/db/db'
import { createTask } from '@/db/repositories/tasks'
import { markBackupExported } from '@/db/repositories/settings'
import {
  BACKUP_REMINDER_DAYS,
  dismissBackupReminder,
  evaluateBackupReminder,
  getBackupReminder,
} from '@/services/backup-reminder'

const DAY = 24 * 60 * 60 * 1000
const now = new Date(2026, 10, 27, 10, 0, 0).getTime()

function input(overrides: Partial<Parameters<typeof evaluateBackupReminder>[0]> = {}) {
  return {
    now,
    lastBackupAt: now - DAY,
    counts: { tasks: 5, questions: 1 },
    lastCounts: { tasks: 4, questions: 1 },
    dismissedAt: null,
    ...overrides,
  }
}

describe('backup reminder rules', () => {
  it('does not remind when there is no data', () => {
    const reminder = evaluateBackupReminder(
      input({ counts: { tasks: 0, questions: 0 }, lastCounts: { tasks: 0, questions: 0 } }),
    )
    expect(reminder.due).toBe(false)
    expect(reminder.reasons).toEqual([])
  })

  it('does not remind right after a backup with few new records', () => {
    const reminder = evaluateBackupReminder(input())
    expect(reminder.due).toBe(false)
    expect(reminder.tasksSince).toBe(1)
  })

  it('reminds when the last backup is older than the threshold', () => {
    const reminder = evaluateBackupReminder(
      input({ lastBackupAt: now - (BACKUP_REMINDER_DAYS + 1) * DAY }),
    )
    expect(reminder.due).toBe(true)
    expect(reminder.reasons.some((reason) => reason.includes('天'))).toBe(true)
  })

  it('reminds when more than 30 tasks were added since the last backup', () => {
    const reminder = evaluateBackupReminder(
      input({ counts: { tasks: 40, questions: 0 }, lastCounts: { tasks: 5, questions: 0 } }),
    )
    expect(reminder.due).toBe(true)
    expect(reminder.tasksSince).toBe(35)
    expect(reminder.reasons.some((reason) => reason.includes('任务'))).toBe(true)
  })

  it('reminds when never backed up but data exists', () => {
    const reminder = evaluateBackupReminder(input({ lastBackupAt: null }))
    expect(reminder.due).toBe(true)
    expect(reminder.reasons).toContain('还没有导出过备份')
  })

  it('stays hidden during the 3-day snooze window', () => {
    const recent = evaluateBackupReminder(
      input({ lastBackupAt: now - 30 * DAY, dismissedAt: now - DAY }),
    )
    expect(recent.due).toBe(true)
    expect(recent.dismissedRecently).toBe(true)

    const expired = evaluateBackupReminder(
      input({ lastBackupAt: now - 30 * DAY, dismissedAt: now - 4 * DAY }),
    )
    expect(expired.dismissedRecently).toBe(false)
  })
})

describe('backup reminder repository wiring', () => {
  beforeEach(async () => {
    await clearAllTables()
  })

  it('records counts on export and reflects new data afterwards', async () => {
    await createTask({
      title: '任务一',
      description: '',
      subjectId: null,
      date: null,
      startTime: null,
      estimatedMinutes: null,
      priority: 'medium',
      knowledgeIds: [],
    })
    await markBackupExported(now)

    const afterBackup = await getBackupReminder(now + 1000)
    expect(afterBackup.due).toBe(false)
    expect(afterBackup.lastBackupAt).toBe(now)

    await createTask({
      title: '任务二',
      description: '',
      subjectId: null,
      date: null,
      startTime: null,
      estimatedMinutes: null,
      priority: 'medium',
      knowledgeIds: [],
    })
    const later = await getBackupReminder(now + 2000)
    expect(later.tasksSince).toBe(1)
    expect(later.due).toBe(false)
  })

  it('persists dismissal', async () => {
    await createTask({
      title: '任务一',
      description: '',
      subjectId: null,
      date: null,
      startTime: null,
      estimatedMinutes: null,
      priority: 'medium',
      knowledgeIds: [],
    })
    await dismissBackupReminder(now)

    const reminder = await getBackupReminder(now + DAY)
    expect(reminder.dismissedRecently).toBe(true)
  })
})