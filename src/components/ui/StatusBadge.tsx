import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { KnowledgeStatus } from '@/types/domain'
import { KNOWLEDGE_STATUS_META } from '@/components/ui/meta'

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
