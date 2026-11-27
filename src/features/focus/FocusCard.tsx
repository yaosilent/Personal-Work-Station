import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Pause, Play, Square } from 'lucide-react'
import {
  finishFocusSession,
  pauseFocusSession,
  resumeFocusSession,
  startFocusSession,
} from '@/db/repositories/sessions'
import { getDefaultFocusMinutes } from '@/db/repositories/settings'
import { listSubjects } from '@/db/repositories/subjects'
import { getTask } from '@/db/repositories/tasks'
import { DEFAULT_FOCUS_MINUTES, FOCUS_PRESETS } from '@/config'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import type { FocusTimerState } from '@/hooks/useFocusTimer'
import { formatClock, formatMinutes } from '@/utils/date'
import type { Subject, Task } from '@/types/domain'

const RADIUS = 80
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
const EMPTY_SUBJECTS: Subject[] = []

interface FocusCardProps {
  timer: FocusTimerState
  tasks: Task[]
}

export function FocusCard({ timer, tasks }: FocusCardProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const [targetOverride, setTargetOverride] = useState<number | null>(null)
  const [selectedTaskId, setSelectedTaskId] = useState('')
  const [selectedSubjectId, setSelectedSubjectId] = useState('')
  const finishingRef = useRef(false)

  const savedDefault = useLiveQuery(() => getDefaultFocusMinutes(), [])
  const subjects = useLiveQuery(() => listSubjects(), []) ?? EMPTY_SUBJECTS
  const subjectById = useMemo(
    () => new Map(subjects.map((subject) => [subject.id, subject])),
    [subjects],
  )
  const session = timer.session ?? null
  const sessionTask = useLiveQuery(
    () => (session?.taskId ? getTask(session.taskId) : Promise.resolve(null)),
    [session?.taskId],
  )

  // 用户拖动/点选后覆盖默认值；未操作时始终跟随设置页，无需 effect 同步。
  const targetMinutes = targetOverride ?? savedDefault ?? DEFAULT_FOCUS_MINUTES

  // 到点自动结算，避免用户离开页面后计时状态悬空。
  useEffect(() => {
    if (!session || session.status !== 'running') return
    if (timer.remainingSeconds > 0 || finishingRef.current) return
    finishingRef.current = true
    void finishFocusSession(session.id, 'completed')
      .then(() => toast('专注结束，本次记录已保存'))
      .catch(() => toast('自动保存失败，请手动结束本次专注', { tone: 'error' }))
      .finally(() => {
        finishingRef.current = false
      })
  }, [session, timer.remainingSeconds, toast])

  const activeTask = sessionTask ?? tasks.find((task) => task.id === session?.taskId) ?? null
  const availableTasks = tasks.filter(
    (task) => task.status === 'todo' || task.status === 'doing',
  )
  const activeSubjectName = session?.subjectId
    ? (subjectById.get(session.subjectId)?.name ?? '未分类')
    : '未分类'

  const handleStart = () =>
    run(async () => {
      try {
        await startFocusSession({
          taskId: selectedTaskId || null,
          subjectId: selectedTaskId ? null : selectedSubjectId || null,
          targetMinutes,
        })
        toast(`开始专注 ${targetMinutes} 分钟`)
      } catch (error) {
        toast(error instanceof Error ? error.message : '无法开始专注', { tone: 'error' })
      }
    })

  const handlePause = () =>
    run(async () => {
      if (!session) return
      try {
        await pauseFocusSession(session.id)
        toast('已暂停，计时已冻结')
      } catch (error) {
        toast(error instanceof Error ? error.message : '暂停失败', { tone: 'error' })
      }
    })

  const handleResume = () =>
    run(async () => {
      if (!session) return
      try {
        await resumeFocusSession(session.id)
        toast('继续专注')
      } catch (error) {
        toast(error instanceof Error ? error.message : '继续失败', { tone: 'error' })
      }
    })

  const handleFinish = () =>
    run(async () => {
      if (!session) return
      try {
        const finished = await finishFocusSession(session.id, 'completed')
        toast(`已记录本次专注 ${formatMinutes(Math.round(finished.elapsedSeconds / 60))}`)
      } catch (error) {
        toast(error instanceof Error ? error.message : '结束失败', { tone: 'error' })
      }
    })

  return (
    <section className="card card-pad focus-card" aria-labelledby="focus-heading">
      <div className="card-head">
        <div>
          <h2 id="focus-heading" className="card-title">
            专注
          </h2>
          <p className="card-sub">时间由时间戳推导，刷新或锁屏都不会偷走分钟</p>
        </div>
        {session && (
          <span className={`badge ${timer.isRunning ? 'badge-green' : 'badge-amber'} push`}>
            {timer.isRunning ? '进行中' : '已暂停'}
          </span>
        )}
      </div>

      {session ? (
        <>
          <div className="timer-wrap">
            <div className="timer-ring">
              <svg viewBox="0 0 180 180" aria-hidden="true">
                <circle className="timer-ring-track" cx="90" cy="90" r={RADIUS} />
                <circle
                  className="timer-ring-value"
                  cx="90"
                  cy="90"
                  r={RADIUS}
                  strokeDasharray={CIRCUMFERENCE}
                  strokeDashoffset={CIRCUMFERENCE * (1 - timer.progress)}
                />
              </svg>
              <div className="timer-center">
                <span className="timer-time">
                  {formatClock(timer.remainingSeconds > 0 ? timer.remainingSeconds : timer.elapsedSeconds)}
                </span>
                <span className="timer-caption">
                  {timer.remainingSeconds > 0 ? '剩余' : '已专注'}
                </span>
              </div>
            </div>
            <p className="focus-task">
              {activeTask ? activeTask.title : '自由专注'}
            </p>
            <p className="field-hint" style={{ textAlign: 'center' }}>
              科目：{activeSubjectName}
              {activeSubjectName === '未分类' && ' · 本次会按「未分类」计入时长'}
            </p>
          </div>

          <div className="focus-controls">
            {timer.isRunning ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={handlePause}
                disabled={busy}
              >
                <Pause aria-hidden="true" />
                暂停
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleResume}
                disabled={busy}
              >
                <Play aria-hidden="true" />
                继续
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={handleFinish} disabled={busy}>
              <Square aria-hidden="true" />
              结束并记录
            </button>
          </div>
          <p className="field-hint" style={{ textAlign: 'center', marginTop: 10 }}>
            本次已专注 {formatMinutes(Math.round(timer.elapsedSeconds / 60))} / 目标{' '}
            {Math.round(session.targetSeconds / 60)} 分钟
          </p>
        </>
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          <div className="field">
            <label className="field-label" htmlFor="focus-task">
              关联任务（可选）
            </label>
            <select
              id="focus-task"
              className="select"
              value={selectedTaskId}
              onChange={(event) => setSelectedTaskId(event.target.value)}
            >
              <option value="">自由专注，不关联任务</option>
              {availableTasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title}
                </option>
              ))}
            </select>
          </div>

          {selectedTaskId ? (
            <p className="field-hint">科目会跟随所选任务；任务没有科目时按「未分类」计入。</p>
          ) : (
            <div className="field">
              <label className="field-label" htmlFor="focus-subject">
                科目（可选）
              </label>
              <select
                id="focus-subject"
                className="select"
                value={selectedSubjectId}
                onChange={(event) => setSelectedSubjectId(event.target.value)}
              >
                <option value="">未分类（不指定科目）</option>
                {subjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <span className="field-label">专注时长</span>
            <div className="preset-row" role="group" aria-label="选择专注时长">
              {FOCUS_PRESETS.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  className={`preset${targetMinutes === minutes ? ' active' : ''}`}
                  onClick={() => setTargetOverride(minutes)}
                  aria-pressed={targetMinutes === minutes}
                >
                  {minutes} 分钟
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={handleStart}
            disabled={busy}
          >
            {busy ? <span className="spinner" aria-hidden="true" /> : <Play aria-hidden="true" />}
            开始专注
          </button>
          <p className="field-hint">
            同一台设备同时只允许一个专注会话；结束后会自动写入学习记录。
          </p>
        </div>
      )}
    </section>
  )
}
