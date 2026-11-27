import type { KnowledgeStatus, TaskPriority } from '@/types/domain'

/** 非组件常量单独放置，避免组件文件混合导出破坏 Fast Refresh。 */
export const KNOWLEDGE_STATUS_META: Record<
  KnowledgeStatus,
  { label: string; className: string }
> = {
  not_started: { label: '未开始', className: 'badge-neutral' },
  learning: { label: '学习中', className: 'badge-blue' },
  consolidating: { label: '待巩固', className: 'badge-amber' },
  mastered: { label: '掌握较好', className: 'badge-green' },
}

export const PRIORITY_META: Record<TaskPriority, { label: string; className: string }> = {
  high: { label: '高优先级', className: 'priority-high' },
  medium: { label: '中优先级', className: 'priority-medium' },
  low: { label: '低优先级', className: 'priority-low' },
}