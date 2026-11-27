import { memo, type ReactNode } from 'react'
import { Check, Clock3, Pencil, Timer, Trash2 } from 'lucide-react'
import type { KnowledgeNode, Subject, Task } from '@/types/domain'
import { PRIORITY_META } from '@/components/ui/meta'
import { formatDateShort } from '@/utils/date'

interface TaskItemProps {
  task: Task
  subject?: Subject
  knowledgeNodes?: KnowledgeNode[]
  showDate?: boolean
  /** 今日页的条目动作区；计划页不传。 */
  footer?: ReactNode
  onToggle: (task: Task) => void
  onEdit?: (task: Task) => void
  onDelete?: (task: Task) => void
}

// 列表里可能有上千条任务；props 稳定时跳过重复渲染。
export const TaskItem = memo(function TaskItem({
  task,
  subject,
  knowledgeNodes = [],
  showDate = false,
  footer,
  onToggle,
  onEdit,
  onDelete,
}: TaskItemProps) {
  const done = task.status === 'done'
  const priority = PRIORITY_META[task.priority]
  const visibleKnowledge = knowledgeNodes.slice(0, 2)
  const restKnowledge = knowledgeNodes.length - visibleKnowledge.length

  return (
    <li className={`task${done ? ' done' : ''}`}>
      <button
        type="button"
        className="task-check"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `将“${task.title}”标记为未完成` : `将“${task.title}”标记为完成`}
        onClick={() => onToggle(task)}
      >
        <span className="task-check-box">
          <Check aria-hidden="true" />
        </span>
      </button>

      <div className="task-main">
        <div className="task-title-line">
          <span
            className={`priority-dot ${priority.className}`}
            title={priority.label}
            role="img"
            aria-label={`优先级：${priority.label}`}
          />
          {onEdit ? (
            <button
              type="button"
              className="task-title"
              onClick={() => onEdit(task)}
            >
              {task.title}
            </button>
          ) : (
            <span className="task-title">{task.title}</span>
          )}
          {task.source !== 'manual' && (
            <span className="badge badge-neutral">
              {task.source === 'markdown' ? '导入' : 'AI'}
            </span>
          )}
        </div>

        {task.description && <p className="task-desc">{task.description}</p>}

        <div className="task-meta">
          {showDate && task.date && (
            <span>
              <Clock3 aria-hidden="true" />
              {formatDateShort(task.date)}
            </span>
          )}
          {task.startTime && (
            <span>
              <Clock3 aria-hidden="true" />
              {task.startTime}
            </span>
          )}
          {task.estimatedMinutes !== null && (
            <span>
              <Timer aria-hidden="true" />
              预计 {task.estimatedMinutes} 分钟
            </span>
          )}
          {subject && (
            <span className="chip" style={{ minHeight: 20, padding: '0 7px' }}>
              <span
                className="chip-dot"
                style={{ color: subject.color }}
                aria-hidden="true"
              />
              {subject.name}
            </span>
          )}
          {visibleKnowledge.map((node) => (
            <span key={node.id} className="badge badge-neutral">
              {node.title}
            </span>
          ))}
          {restKnowledge > 0 && (
            <span className="badge badge-neutral">+{restKnowledge} 知识点</span>
          )}
        </div>

        {footer}
      </div>

      {(onEdit || onDelete) && (
        <div className="task-actions">
          {onEdit && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => onEdit(task)}
              aria-label={`编辑“${task.title}”`}
            >
              <Pencil />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              className="icon-btn danger"
              onClick={() => onDelete(task)}
              aria-label={`删除“${task.title}”`}
            >
              <Trash2 />
            </button>
          )}
        </div>
      )}
    </li>
  )
})
