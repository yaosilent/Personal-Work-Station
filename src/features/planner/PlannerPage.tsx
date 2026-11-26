import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Inbox,
  Plus,
} from 'lucide-react'
import { useToast } from '@/components/ui/Toast'
import { EmptyState } from '@/components/ui/StatusBadge'
import { useTodayKey } from '@/hooks/useNow'
import { listKnowledgeNodes } from '@/db/repositories/knowledge'
import { listSubjects } from '@/db/repositories/subjects'
import {
  listOverdueTasks,
  listTasksByDate,
  restoreTask,
  scheduleTask,
  setTaskStatus,
  softDeleteTask,
} from '@/db/repositories/tasks'
import { TaskComposer } from '@/features/planner/TaskComposer'
import { MarkdownImportDialog } from '@/features/planner/MarkdownImportDialog'
import { TaskItem } from '@/features/planner/TaskItem'
import {
  addDaysKey,
  formatDateHeading,
  formatDateLabel,
  formatMinutes,
} from '@/utils/date'
import type { Task } from '@/types/domain'

export function PlannerPage() {
  const today = useTodayKey()
  const toast = useToast()
  const [date, setDate] = useState(today)
  const [composerOpen, setComposerOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [editingTask, setEditingTask] = useState<Task | null>(null)

  useEffect(() => {
    setDate((previous) => (previous === today ? previous : today))
  }, [today])

  const tasks = useLiveQuery(() => listTasksByDate(date), [date])
  const overdue = useLiveQuery(() => listOverdueTasks(today), [today])
  const subjects = useLiveQuery(() => listSubjects(), []) ?? []
  const nodes = useLiveQuery(() => listKnowledgeNodes(), []) ?? []

  const subjectById = useMemo(() => new Map(subjects.map((item) => [item.id, item])), [subjects])
  const nodeById = useMemo(() => new Map(nodes.map((item) => [item.id, item])), [nodes])

  const activeTasks = (tasks ?? []).filter((task) => task.status !== 'cancelled')
  const doneCount = activeTasks.filter((task) => task.status === 'done').length
  const plannedMinutes = activeTasks.reduce(
    (total, task) => total + (task.estimatedMinutes ?? 0),
    0,
  )

  const openNew = () => {
    setEditingTask(null)
    setComposerOpen(true)
  }

  const openEdit = (task: Task) => {
    setEditingTask(task)
    setComposerOpen(true)
  }

  const closeComposer = () => {
    setComposerOpen(false)
    setEditingTask(null)
  }

  const handleToggle = async (task: Task) => {
    const nextStatus = task.status === 'done' ? 'todo' : 'done'
    try {
      await setTaskStatus(task.id, nextStatus)
      toast(nextStatus === 'done' ? '任务已完成' : '已标记为未开始')
    } catch {
      toast('更新任务失败', { tone: 'error' })
    }
  }

  const handleDelete = async (task: Task) => {
    try {
      await softDeleteTask(task.id)
      toast('任务已删除', {
        action: {
          label: '撤销',
          onClick: () => {
            void restoreTask(task.id).catch(() => toast('恢复失败，请重试', { tone: 'error' }))
          },
        },
      })
    } catch {
      toast('删除失败', { tone: 'error' })
    }
  }

  const handleScheduleToday = async (task: Task) => {
    try {
      await scheduleTask(task.id, today)
      toast('已移动到今天')
    } catch {
      toast('重新安排失败', { tone: 'error' })
    }
  }

  const dayTaskNodes = (task: Task) =>
    task.knowledgeIds
      .map((id) => nodeById.get(id))
      .filter((node): node is NonNullable<typeof node> => Boolean(node))

  return (
    <>
      <header className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Planner</p>
          <h1 className="page-title">计划</h1>
          <p className="page-sub">按天安排任务，未完成项进入待重新安排，不会静默顺延。</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setImportOpen(true)}>
            <FileUp aria-hidden="true" />
            Markdown 导入
          </button>
          <button type="button" className="btn btn-primary" onClick={openNew}>
            <Plus aria-hidden="true" />
            新建任务
          </button>
        </div>
      </header>

      <div className="planner-bar">
        <div className="day-nav">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setDate(addDaysKey(date, -1))}
            aria-label="前一天"
          >
            <ChevronLeft />
          </button>
          <div className="day-label">
            {formatDateLabel(date, today)}
            <small>{formatDateHeading(date)}</small>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setDate(addDaysKey(date, 1))}
            aria-label="后一天"
          >
            <ChevronRight />
          </button>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <input
            className="input"
            type="date"
            aria-label="选择日期"
            value={date}
            onChange={(event) => {
              if (event.target.value) setDate(event.target.value)
            }}
            style={{ width: 150, minHeight: 36 }}
          />
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setDate(today)}
            disabled={date === today}
          >
            回到今天
          </button>
        </div>

        <p className="muted push" style={{ fontSize: 13 }}>
          {activeTasks.length} 项 · 已完成 {doneCount} 项 · 预计{' '}
          {formatMinutes(plannedMinutes)}
        </p>
      </div>

      <div className="planner-grid">
        <section className="card card-pad" aria-labelledby="plan-tasks">
          <div className="card-head">
            <div>
              <h2 id="plan-tasks" className="card-title">
                {formatDateLabel(date, today)}的任务
              </h2>
              <p className="card-sub">日期变更只影响安排，不会改动已有的学习记录。</p>
            </div>
            <button type="button" className="btn btn-sm btn-ghost push" onClick={openNew}>
              <Plus aria-hidden="true" />
              添加
            </button>
          </div>

          {tasks === undefined ? (
            <p className="muted">正在读取本地数据…</p>
          ) : activeTasks.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="这一天还没有任务"
              text="安排一件明确的事，比如“做 10 道二叉树遍历题”，而不是“学数据结构”。"
              action={
                <button type="button" className="btn btn-primary btn-sm" onClick={openNew}>
                  <Plus aria-hidden="true" />
                  安排任务
                </button>
              }
            />
          ) : (
            <ul className="task-list">
              {activeTasks.map((task) => (
                <TaskItem
                  key={task.id}
                  task={task}
                  subject={task.subjectId ? subjectById.get(task.subjectId) : undefined}
                  knowledgeNodes={dayTaskNodes(task)}
                  onToggle={handleToggle}
                  onEdit={openEdit}
                  onDelete={handleDelete}
                />
              ))}
            </ul>
          )}
        </section>

        <aside className="stack" style={{ gap: 18 }}>
          <section className="card card-pad" aria-labelledby="overdue-heading">
            <div className="card-head">
              <div>
                <h2 id="overdue-heading" className="card-title">
                  待重新安排
                </h2>
                <p className="card-sub">过去未完成的任务，不自动顺延</p>
              </div>
              <Inbox aria-hidden="true" className="push muted" size={18} />
            </div>

            {overdue === undefined ? (
              <p className="muted">读取中…</p>
            ) : overdue.length === 0 ? (
              <p className="field-hint">没有滞后的任务，保持轻装。</p>
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                {overdue.slice(0, 6).map((task) => (
                  <div
                    key={task.id}
                    style={{
                      padding: '10px 0',
                      borderBottom: '1px dashed var(--line)',
                    }}
                  >
                    <p className="task-title" style={{ fontSize: 13.5 }}>
                      {task.title}
                    </p>
                    <p className="field-hint" style={{ marginTop: 2 }}>
                      原计划 {task.date ? formatDateLabel(task.date, today) : '未安排'}
                      {task.date ? `（${task.date}）` : ''}
                    </p>
                    <div className="row" style={{ gap: 6, marginTop: 8 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => handleScheduleToday(task)}
                      >
                        移到今天
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => openEdit(task)}
                      >
                        改日期
                      </button>
                    </div>
                  </div>
                ))}
                {overdue.length > 6 && (
                  <p className="field-hint">还有 {overdue.length - 6} 项，先处理最靠前的。</p>
                )}
              </div>
            )}
          </section>

          <section className="card card-pad">
            <h2 className="card-title">一个小原则</h2>
            <p className="field-hint" style={{ marginTop: 8 }}>
              任务完成只说明计划被执行，不自动提升知识点掌握度。掌握度需要测试、错题或明确自评作为证据。
            </p>
          </section>
        </aside>
      </div>

      <TaskComposer
        open={composerOpen}
        task={editingTask}
        defaultDate={date}
        onClose={closeComposer}
      />

      <MarkdownImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => setImportOpen(false)}
      />
    </>
  )
}
