import { Link } from 'react-router-dom'
import { BookOpen, CircleAlert, Pause, Play, RotateCcw, Square } from 'lucide-react'
import { KNOWLEDGE_STATUS_META } from '@/components/ui/meta'
import { formatMinutes } from '@/utils/date'
import type { KnowledgeNode, Task } from '@/types/domain'

export type TaskFocusState = 'idle' | 'blocked' | 'running' | 'paused'

interface TaskFocusActionsProps {
  task: Task
  knowledgeNodes: KnowledgeNode[]
  todaySeconds: number
  state: TaskFocusState
  busy: boolean
  onStart: (task: Task) => void
  onPause: () => void
  onResume: () => void
  onFinish: () => void
  onUpdateKnowledge: (task: Task) => void
  onAddQuestion: (task: Task) => void
}

/**
 * 今日条目的动作条：直接在条目上开始/暂停/结束计时，并进入知识更新与错题。
 * 状态由「是否有活动会话 + 该会话是否属于本条目」派生，不新增任务字段。
 */
export function TaskFocusActions({
  task,
  knowledgeNodes,
  todaySeconds,
  state,
  busy,
  onStart,
  onPause,
  onResume,
  onFinish,
  onUpdateKnowledge,
  onAddQuestion,
}: TaskFocusActionsProps) {
  const statusText =
    state === 'running' ? '进行中' : state === 'paused' ? '已暂停' : null

  return (
    <div className="task-focus">
      <div className="task-focus-meta">
        <span className="task-focus-time">今日 {formatMinutes(Math.round(todaySeconds / 60))}</span>
        {statusText && <span className={`badge ${state === 'running' ? 'badge-green' : 'badge-amber'}`}>{statusText}</span>}
        {knowledgeNodes.map((node) => (
          <Link
            key={node.id}
            to={`/knowledge?node=${node.id}`}
            className="badge badge-neutral task-focus-node"
            title={`打开知识点“${node.title}”`}
          >
            {node.title}
            <span className="task-focus-node-status">
              {KNOWLEDGE_STATUS_META[node.status].label}
            </span>
          </Link>
        ))}
      </div>

      <div className="task-focus-actions">
        {state === 'running' && (
          <>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onPause} disabled={busy}>
              <Pause aria-hidden="true" />
              暂停
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={onFinish} disabled={busy}>
              <Square aria-hidden="true" />
              结束并记录
            </button>
          </>
        )}

        {state === 'paused' && (
          <>
            <button type="button" className="btn btn-sm btn-primary" onClick={onResume} disabled={busy}>
              <Play aria-hidden="true" />
              继续
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onFinish} disabled={busy}>
              <Square aria-hidden="true" />
              结束并记录
            </button>
          </>
        )}

        {(state === 'idle' || state === 'blocked') && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => onStart(task)}
            disabled={busy || state === 'blocked'}
            title={state === 'blocked' ? '请先结束当前专注会话' : undefined}
          >
            <Play aria-hidden="true" />
            开始
          </button>
        )}

        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => onUpdateKnowledge(task)}
          disabled={busy}
        >
          <BookOpen aria-hidden="true" />
          更新知识
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => onAddQuestion(task)}
          disabled={busy}
        >
          <RotateCcw aria-hidden="true" />
          录错题
        </button>
      </div>

      {state === 'blocked' && (
        <p className="field-hint task-focus-hint">
          <CircleAlert aria-hidden="true" size={13} />
          已有进行中的专注会话，请先结束当前会话再开始这一条。
        </p>
      )}
    </div>
  )
}