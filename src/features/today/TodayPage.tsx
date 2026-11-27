import { useCallback, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  DatabaseBackup,
  Flame,
  ListTodo,
  Plus,
  Sparkles,
  Timer,
  X,
} from 'lucide-react'
import { useToast } from '@/hooks/useToast'
import { EmptyState } from '@/components/ui/StatusBadge'
import { useFocusTimer } from '@/hooks/useFocusTimer'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import { useTodayKey } from '@/hooks/useNow'
import { usePagedList } from '@/hooks/usePagedList'
import { hasAnyData, seedDemoData } from '@/db/repositories/demo'
import { listKnowledgeNodes } from '@/db/repositories/knowledge'
import {
  listOverdueTasks,
  listTasksByDate,
  restoreTask,
  setTaskStatus,
  softDeleteTask,
} from '@/db/repositories/tasks'
import { listCompletedSessionsForDay } from '@/db/repositories/sessions'
import { listSubjects } from '@/db/repositories/subjects'
import { dismissBackupReminder, getBackupReminder } from '@/services/backup-reminder'
import { getTaskCompletion } from '@/domain/stats'
import { TaskItem } from '@/features/planner/TaskItem'
import { TaskComposer } from '@/features/planner/TaskComposer'
import { FocusCard } from '@/features/focus/FocusCard'
import { StatsPanel } from '@/features/analytics/StatsPanel'
import { formatClock, formatDateHeading, formatMinutes, formatTime, greeting } from '@/utils/date'
import type { KnowledgeNode, StudySession, Subject, Task } from '@/types/domain'

const EMPTY_NODES: KnowledgeNode[] = []
const EMPTY_SUBJECTS: Subject[] = []
const PAGE_SIZE = 100

export function TodayPage() {
  const today = useTodayKey()
  const timer = useFocusTimer()
  const toast = useToast()
  const [composerOpen, setComposerOpen] = useState(false)
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  const { busy: seeding, run: runSeed } = useAsyncAction()
  const { busy: dismissingBackup, run: runDismissBackup } = useAsyncAction()

  const hasData = useLiveQuery(() => hasAnyData(), [])
  const tasks = useLiveQuery(() => listTasksByDate(today), [today])
  const overdue = useLiveQuery(() => listOverdueTasks(today), [today])
  const subjects = useLiveQuery(() => listSubjects(), []) ?? EMPTY_SUBJECTS
  const nodes = useLiveQuery(() => listKnowledgeNodes(), []) ?? EMPTY_NODES
  const sessions = useLiveQuery(() => listCompletedSessionsForDay(today), [today]) ?? []
  const backupReminder = useLiveQuery(() => getBackupReminder(), [])
  const showBackupReminder = Boolean(backupReminder?.due && !backupReminder.dismissedRecently)

  const subjectById = useMemo(
    () => new Map(subjects.map((subject) => [subject.id, subject])),
    [subjects],
  )
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes])

  const activeTasks = (tasks ?? []).filter((task) => task.status !== 'cancelled')
  const completion = getTaskCompletion(tasks ?? [])
  const completionRate = Math.round((completion.rate ?? 0) * 100)
  const { visible: visibleTasks, hasMore, showMore, total: totalTasks } = usePagedList(
    activeTasks,
    PAGE_SIZE,
    today,
  )
  const taskNodesById = useMemo(() => {
    const map = new Map<string, KnowledgeNode[]>()
    for (const task of tasks ?? []) {
      map.set(
        task.id,
        task.knowledgeIds
          .map((id) => nodeById.get(id))
          .filter((node): node is KnowledgeNode => Boolean(node)),
      )
    }
    return map
  }, [tasks, nodeById])
  const completedSeconds = sessions.reduce((total, session) => total + session.elapsedSeconds, 0)
  const liveSeconds = timer.session ? timer.elapsedSeconds : 0
  const focusSeconds = completedSeconds + liveSeconds

  const handleToggle = useCallback(
    async (task: Task) => {
      const nextStatus = task.status === 'done' ? 'todo' : 'done'
      try {
        await setTaskStatus(task.id, nextStatus)
        toast(nextStatus === 'done' ? '任务已完成' : '已标记为未开始', {
          action: {
            label: '撤销',
            onClick: () => {
              void setTaskStatus(task.id, task.status).catch(() =>
                toast('撤销失败，请重试', { tone: 'error' }),
              )
            },
          },
        })
      } catch {
        toast('更新任务失败', { tone: 'error' })
      }
    },
    [toast],
  )

  const handleDelete = useCallback(
    async (task: Task) => {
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
    },
    [toast],
  )

  const handleDismissBackupReminder = () =>
    runDismissBackup(async () => {
      try {
        await dismissBackupReminder()
        toast('已关闭提醒，3 天内不再出现')
      } catch {
        toast('关闭提醒失败，请重试', { tone: 'error' })
      }
    })

  const handleSeed = () =>
    runSeed(async () => {
      try {
        await seedDemoData()
        toast('示例数据已载入，可以随便试试')
      } catch (error) {
        toast(error instanceof Error ? error.message : '载入失败', { tone: 'error' })
      }
    })

  const openNewTask = useCallback(() => {
    setEditingTask(null)
    setComposerOpen(true)
  }, [])

  const openEditTask = useCallback((task: Task) => {
    setEditingTask(task)
    setComposerOpen(true)
  }, [])

  const closeComposer = useCallback(() => {
    setComposerOpen(false)
    setEditingTask(null)
  }, [])

  if (hasData === false) {
    return (
      <>
        <Welcome onSeed={handleSeed} onNewTask={openNewTask} seeding={seeding} />
        <TaskComposer
          key={composerOpen ? (editingTask?.id ?? 'new') : 'closed'}
          open={composerOpen}
          task={editingTask}
          defaultDate={today}
          onClose={closeComposer}
        />
      </>
    )
  }

  return (
    <>
      <header className="today-hero">
        <div>
          <p className="eyebrow">{formatDateHeading(today)}</p>
          <h1 className="today-greeting">{greeting()}，今天学点什么？</h1>
          <p className="today-date">
            {completion.total === 0
              ? '今天还没有安排任务，可以先建一个 25 分钟的小目标。'
              : `今日 ${completion.total} 项任务，已完成 ${completion.done} 项。`}
          </p>
        </div>
        <div className="today-focus-line">
          <Flame aria-hidden="true" size={16} />
          今日专注 {formatMinutes(Math.round(focusSeconds / 60))}
        </div>
      </header>

      {showBackupReminder && backupReminder && (
        <section className="card card-pad" aria-labelledby="backup-reminder-title">
          <div className="card-head">
            <div>
              <h2 id="backup-reminder-title" className="card-title">
                建议导出一份备份
              </h2>
              <p className="card-sub">数据只保存在这台设备；浏览器可能因空间不足清理本地存储。</p>
            </div>
            <button
              type="button"
              className="icon-btn push"
              aria-label="关闭备份提醒"
              onClick={() => void handleDismissBackupReminder()}
              disabled={dismissingBackup}
            >
              <X />
            </button>
          </div>
          <p className="field-hint">{backupReminder.reasons.join('；')}。</p>
          <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <Link to="/settings" className="btn btn-sm btn-primary">
              <DatabaseBackup aria-hidden="true" />
              去导出 .studybox
            </Link>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => void handleDismissBackupReminder()}
              disabled={dismissingBackup}
            >
              3 天内不再提醒
            </button>
          </div>
        </section>
      )}

      <section className="stats" aria-label="今日概览">
        <article className="stat">
          <p className="stat-label">
            <ListTodo aria-hidden="true" />
            今日任务
          </p>
          <p className="stat-value">
            {completion.done}
            <small>/ {completion.total}</small>
          </p>
          <div className="progress" style={{ marginTop: 8 }}>
            <span style={{ width: `${completionRate}%` }} />
          </div>
          <p className="stat-foot">完成率 {completionRate}%</p>
        </article>

        <article className="stat">
          <p className="stat-label">
            <Timer aria-hidden="true" />
            实际专注
          </p>
          <p className="stat-value">
            {Math.round(focusSeconds / 60)}
            <small>分钟</small>
          </p>
          <p className="stat-foot">只统计真实计时，不由任务完成推算</p>
        </article>

        <article className="stat">
          <p className="stat-label">
            <CalendarClock aria-hidden="true" />
            待重新安排
          </p>
          <p className="stat-value">
            {overdue?.length ?? 0}
            <small>项</small>
          </p>
          <p className="stat-foot">
            <Link to="/plan">去计划页处理</Link>
          </p>
        </article>
      </section>

      <div className="today-grid">
        <div className="stack" style={{ gap: 18 }}>
          <section className="card card-pad" aria-labelledby="today-tasks">
            <div className="card-head">
              <div>
                <h2 id="today-tasks" className="card-title">
                  今日任务
                </h2>
                <p className="card-sub">未完成的任务不会自动顺延，需要你决定下一步</p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost push" onClick={openNewTask}>
                <Plus aria-hidden="true" />
                新建
              </button>
            </div>

            {tasks === undefined ? (
              <p className="muted">正在读取本地数据…</p>
            ) : completion.total === 0 ? (
              <EmptyState
                icon={CheckCircle2}
                title="今天还是空白"
                text="安排一件具体、能在 25 分钟内开始的事，比写一长串计划更有用。"
                action={
                  <button type="button" className="btn btn-primary btn-sm" onClick={openNewTask}>
                    <Plus aria-hidden="true" />
                    添加第一个任务
                  </button>
                }
              />
            ) : (
              <>
                <ul className="task-list">
                  {visibleTasks.map((task) => (
                    <TaskItem
                      key={task.id}
                      task={task}
                      subject={task.subjectId ? subjectById.get(task.subjectId) : undefined}
                      knowledgeNodes={taskNodesById.get(task.id) ?? EMPTY_NODES}
                      onToggle={handleToggle}
                      onEdit={openEditTask}
                      onDelete={handleDelete}
                    />
                  ))}
                </ul>
                {hasMore && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-block"
                    style={{ marginTop: 12 }}
                    onClick={showMore}
                  >
                    加载更多（还剩 {totalTasks - visibleTasks.length} 条）
                  </button>
                )}
              </>
            )}
          </section>

          {(overdue?.length ?? 0) > 0 && (
            <section className="card card-pad" aria-labelledby="overdue-title">
              <div className="card-head">
                <div>
                  <h2 id="overdue-title" className="card-title">
                    待重新安排
                  </h2>
                  <p className="card-sub">
                    有 {overdue?.length} 项任务停留在过去，完成或重新安排都可以。
                  </p>
                </div>
                <Link to="/plan" className="btn btn-sm btn-ghost push">
                  处理
                  <ArrowRight aria-hidden="true" />
                </Link>
              </div>
            </section>
          )}

          <section className="card card-pad" aria-labelledby="recent-title">
            <div className="card-head">
              <div>
                <h2 id="recent-title" className="card-title">
                  最近专注
                </h2>
                <p className="card-sub">与今天有交集的已结束会话；跨午夜按实际区间计入统计</p>
              </div>
            </div>
            {sessions.length === 0 ? (
              <p className="field-hint">还没有专注记录。开始一次 25 分钟计时，就会出现在这里。</p>
            ) : (
              <div>
                {sessions.slice(0, 4).map((session) => (
                  <SessionRow key={session.id} session={session} tasks={tasks ?? []} />
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="stack" style={{ gap: 18 }}>
          <FocusCard timer={timer} tasks={tasks ?? []} />

          <section className="card card-pad" aria-labelledby="knowledge-hint">
            <div className="card-head">
              <div>
                <h2 id="knowledge-hint" className="card-title">
                  知识地图
                </h2>
                <p className="card-sub">把任务挂到知识点上，时间才有去处</p>
              </div>
              <BookOpen aria-hidden="true" className="push muted" size={18} />
            </div>
            <p className="field-hint" style={{ marginBottom: 12 }}>
              当前有 {nodes.length} 个知识点、{subjects.length} 个科目。
            </p>
            <Link to="/knowledge" className="btn btn-ghost btn-block">
              打开知识中心
              <ArrowRight aria-hidden="true" />
            </Link>
          </section>
        </div>
      </div>

      <StatsPanel />

      <TaskComposer
        key={composerOpen ? (editingTask?.id ?? 'new') : 'closed'}
        open={composerOpen}
        task={editingTask}
        defaultDate={today}
        onClose={closeComposer}
      />
    </>
  )
}

interface WelcomeProps {
  onSeed: () => void
  onNewTask: () => void
  seeding: boolean
}

function Welcome({ onSeed, onNewTask, seeding }: WelcomeProps) {
  return (
    <div className="welcome">
      <section className="card card-pad" style={{ padding: 'clamp(24px, 4vw, 40px)' }}>
        <p className="eyebrow">本地优先 · 无账号</p>
        <h1 className="page-title" style={{ marginTop: 10, fontSize: 'clamp(28px, 4vw, 38px)' }}>
          把学习放到一张安静的桌子上
        </h1>
        <p className="soft" style={{ marginTop: 10, maxWidth: '52ch' }}>
          Study Desk 帮你把计划变成任务，用番茄钟记录真实投入，再把时间和具体知识点对应起来。
          所有数据只保存在这台设备的浏览器里。
        </p>
        <div className="welcome-list">
          <p className="welcome-item">
            <CheckCircle2 aria-hidden="true" />
            先看今天做什么，而不是先面对一整份计划
          </p>
          <p className="welcome-item">
            <CheckCircle2 aria-hidden="true" />
            计时不靠页面常开，刷新后仍能接着走
          </p>
          <p className="welcome-item">
            <CheckCircle2 aria-hidden="true" />
            完成率、专注时长、掌握度分开统计，不互相冒充
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={onSeed} disabled={seeding}>
            <Sparkles aria-hidden="true" />
            {seeding ? '正在载入…' : '载入示例数据'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onNewTask}>
            <Plus aria-hidden="true" />
            直接新建任务
          </button>
        </div>
        <p className="field-hint" style={{ marginTop: 12 }}>
          示例数据只在空数据时载入，之后可在“我的”里清空。
        </p>
      </section>

      <section className="card card-pad">
        <h2 className="card-title">从哪开始</h2>
        <div className="roadmap" style={{ marginTop: 10 }}>
          <RoadmapItem index={1} title="建一个科目" text="例如数据结构、数学一，颜色只用于区分。" />
          <RoadmapItem index={2} title="拆一个知识点" text="越具体越可测，例如“二叉树中序遍历”。" />
          <RoadmapItem index={3} title="安排今天的任务" text="写清完成标准，再开始一次专注。" />
          <RoadmapItem index={4} title="记录一次专注" text="计时结束会自动保存，不用另外记账。" />
        </div>
      </section>
    </div>
  )
}

function RoadmapItem({ index, title, text }: { index: number; title: string; text: string }) {
  return (
    <div className="roadmap-item">
      <span className="roadmap-index">{index}</span>
      <div>
        <p className="roadmap-title">{title}</p>
        <p className="roadmap-text">{text}</p>
      </div>
    </div>
  )
}

function SessionRow({ session, tasks }: { session: StudySession; tasks: Task[] }) {
  const task = tasks.find((item) => item.id === session.taskId)
  return (
    <div className="session-row">
      <span className="session-dot" aria-hidden="true" />
      <span>{task?.title ?? '自由专注'}</span>
      <span className="session-time">
        {session.endedAt ? formatTime(session.endedAt) : '—'} ·{' '}
        {formatClock(session.elapsedSeconds)}
      </span>
    </div>
  )
}
