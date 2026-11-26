import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { KnowledgeStatus, TaskPriority } from '@/types/domain'

export const KNOWLEDGE_STATUS_META: Record<
  KnowledgeStatus,
  { label: string; className: string }
> = {
  not_started: { label: '未开始', className: 'badge-neutral' },
  learning: { label: '学习中', className: 'badge-blue' },
  consolidating: { label: '待巩固', className: 'badge-amber' },
  mastered: { label: '掌握较好', className: 'badge-green' },
}

export function KnowledgeStatusBadge({
  status,
  compact = false,
}: {
  status: KnowledgeStatus
  compact?: boolean
}) {
  const meta = KNOWLEDGE_STATUS_META[status]
  return (
    <span className={`badge ${meta.className}${compact ? ' badge-sm' : ''}`}>{meta.label}</span>
  )
}

export const PRIORITY_META: Record<TaskPriority, { label: string; className: string }> = {
  high: { label: '高优先级', className: 'priority-high' },
  medium: { label: '中优先级', className: 'priority-medium' },
  low: { label: '低优先级', className: 'priority-low' },
}

interface EmptyStateProps {
  icon: LucideIcon
  title: string
  text: string
  action?: ReactNode
}

export function EmptyState({ icon: Icon, title, text, action }: EmptyStateProps) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden="true">
        <Icon />
      </div>
      <p className="empty-title">{title}</p>
      <p className="empty-text">{text}</p>
      {action}
    </div>
  )
}
