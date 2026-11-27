import { appendChange, CHANGE_LOG_TABLES } from '@/db/change-log'
import { db } from '@/db/db'
import { createId } from '@/db/id'
import { taskDraftSchema, type TaskDraft } from '@/db/validation'
import { AppError } from '@/utils/errors'
import type { ISODate, Task, TaskStatus } from '@/types/domain'

const STATUS_WEIGHT: Record<TaskStatus, number> = {
  doing: 0,
  todo: 1,
  done: 2,
  cancelled: 3,
}

function isActive(task: Task): boolean {
  return task.deletedAt === null
}

function compareTasks(a: Task, b: Task): number {
  const aDate = a.date ?? '9999-12-31'
  const bDate = b.date ?? '9999-12-31'
  if (aDate !== bDate) return aDate.localeCompare(bDate)
  const aTime = a.startTime ?? '99:99'
  const bTime = b.startTime ?? '99:99'
  if (aTime !== bTime) return aTime.localeCompare(bTime)
  if (STATUS_WEIGHT[a.status] !== STATUS_WEIGHT[b.status]) {
    return STATUS_WEIGHT[a.status] - STATUS_WEIGHT[b.status]
  }
  return a.createdAt - b.createdAt
}

export async function listAllTasks(): Promise<Task[]> {
  const tasks = await db.tasks.toArray()
  return tasks.filter(isActive).sort(compareTasks)
}

export async function listTasksByDate(date: ISODate): Promise<Task[]> {
  const tasks = await db.tasks.where('date').equals(date).toArray()
  return tasks.filter(isActive).sort(compareTasks)
}

export async function getTask(id: string): Promise<Task | null> {
  const task = await db.tasks.get(id)
  return task && isActive(task) ? task : null
}

export async function createTask(
  draft: TaskDraft,
  options: { source?: Task['source'] } = {},
): Promise<Task> {
  const parsed = taskDraftSchema.parse(draft)
  const now = Date.now()
  const task: Task = {
    id: createId('task'),
    title: parsed.title,
    description: parsed.description,
    subjectId: parsed.subjectId,
    date: parsed.date,
    startTime: parsed.startTime,
    estimatedMinutes: parsed.estimatedMinutes,
    priority: parsed.priority,
    status: 'todo',
    source: options.source ?? 'manual',
    knowledgeIds: Array.from(new Set(parsed.knowledgeIds)),
    completedAt: null,
    completionNote: '',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }
  await db.transaction('rw', db.tasks, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.tasks.add(task)
    await appendChange(tx, 'tasks', task.id, 'create')
  })
  return task
}

export async function updateTaskFromDraft(id: string, draft: TaskDraft): Promise<Task> {
  const parsed = taskDraftSchema.parse(draft)
  const current = await getTask(id)
  if (!current) throw new AppError('任务不存在或已删除')
  const next: Task = {
    ...current,
    title: parsed.title,
    description: parsed.description,
    subjectId: parsed.subjectId,
    date: parsed.date,
    startTime: parsed.startTime,
    estimatedMinutes: parsed.estimatedMinutes,
    priority: parsed.priority,
    knowledgeIds: Array.from(new Set(parsed.knowledgeIds)),
    updatedAt: Date.now(),
  }
  await db.transaction('rw', db.tasks, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.tasks.put(next)
    await appendChange(tx, 'tasks', next.id, 'update')
  })
  return next
}

export async function setTaskStatus(id: string, status: TaskStatus): Promise<Task> {
  const current = await getTask(id)
  if (!current) throw new AppError('任务不存在或已删除')
  const now = Date.now()
  const next: Task = {
    ...current,
    status,
    completedAt: status === 'done' ? (current.completedAt ?? now) : null,
    updatedAt: now,
  }
  await db.transaction('rw', db.tasks, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.tasks.put(next)
    await appendChange(tx, 'tasks', next.id, 'update')
  })
  return next
}

/** 手动重新安排日期：未完成任务不会自动顺延，必须由用户显式操作。 */
export async function scheduleTask(id: string, date: ISODate | null): Promise<Task> {
  const current = await getTask(id)
  if (!current) throw new AppError('任务不存在或已删除')
  const next: Task = { ...current, date, updatedAt: Date.now() }
  await db.transaction('rw', db.tasks, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.tasks.put(next)
    await appendChange(tx, 'tasks', next.id, 'update')
  })
  return next
}

export async function softDeleteTask(id: string): Promise<void> {
  const task = await db.tasks.get(id)
  if (!task || task.deletedAt !== null) return
  const now = Date.now()
  await db.transaction('rw', db.tasks, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.tasks.put({ ...task, deletedAt: now, updatedAt: now })
    await appendChange(tx, 'tasks', id, 'delete')
  })
}

export async function restoreTask(id: string): Promise<void> {
  const task = await db.tasks.get(id)
  if (!task) return
  await db.transaction('rw', db.tasks, ...CHANGE_LOG_TABLES, async (tx) => {
    await db.tasks.put({ ...task, deletedAt: null, updatedAt: Date.now() })
    await appendChange(tx, 'tasks', id, 'update')
  })
}

/** “待重新安排”：未完成且计划日期早于今天，不自动顺延。 */
export async function listOverdueTasks(today: ISODate): Promise<Task[]> {
  const tasks = await listAllTasks()
  return tasks.filter(
    (task) =>
      task.date !== null &&
      task.date < today &&
      task.status !== 'done' &&
      task.status !== 'cancelled',
  )
}

export async function countTasksForKnowledge(knowledgeId: string): Promise<number> {
  return db.tasks.where('knowledgeIds').equals(knowledgeId).filter(isActive).count()
}
