import { BookOpen, CheckCircle2, Clock3, RotateCcw, X } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { formatMinutes } from '@/utils/date'
import type { Task } from '@/types/domain'

interface SessionFinishedDialogProps {
  open: boolean
  task: Task | null
  elapsedSeconds: number
  busy: boolean
  onUpdateKnowledge: () => void
  onAddQuestion: () => void
  onCompleteTask: () => void
  onClose: () => void
}

/** 结束计时后的轻量面板：不阻断，关掉后仍可从条目再次进入这些动作。 */
export function SessionFinishedDialog({
  open,
  task,
  elapsedSeconds,
  busy,
  onUpdateKnowledge,
  onAddQuestion,
  onCompleteTask,
  onClose,
}: SessionFinishedDialogProps) {
  return (
    <Modal
      open={open}
      title="这次专注已记录"
      description={
        task ? `“${task.title}”的今天投入已经写进学习记录。` : '本次自由专注已经写进学习记录。'
      }
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
          <X aria-hidden="true" />
          稍后
        </button>
      }
    >
      <p className="session-finished-time">
        <Clock3 aria-hidden="true" />
        本次专注 {formatMinutes(Math.round(elapsedSeconds / 60))}
      </p>
      <p className="field-hint">
        结束计时不等于完成任务；下面几步都可以跳过，之后仍能从今日条目进入。
      </p>
      <div className="session-finished-actions">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onUpdateKnowledge}
          disabled={busy || !task}
        >
          <BookOpen aria-hidden="true" />
          更新知识档位
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onAddQuestion}
          disabled={busy || !task}
        >
          <RotateCcw aria-hidden="true" />
          记一道错题
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onCompleteTask}
          disabled={busy || !task || task.status === 'done'}
        >
          <CheckCircle2 aria-hidden="true" />
          {task?.status === 'done' ? '条目已完成' : '完成条目'}
        </button>
      </div>
    </Modal>
  )
}