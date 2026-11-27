import type { Task } from '@/types/domain'

export interface TaskCompletion {
  done: number
  total: number
  /** 没有可统计任务时为 null，避免把“没数据”显示成 0%。 */
  rate: number | null
}

/**
 * 完成率口径：只统计未取消的任务；没有任务时返回 null。
 * 与专注时长、测试正确率分开计算，互相不推导。
 */
export function getTaskCompletion(tasks: readonly Pick<Task, 'status'>[]): TaskCompletion {
  const active = tasks.filter((task) => task.status !== 'cancelled')
  const done = active.filter((task) => task.status === 'done').length
  return {
    done,
    total: active.length,
    rate: active.length === 0 ? null : done / active.length,
  }
}