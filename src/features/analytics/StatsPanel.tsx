import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { BarChart3, Brain, CheckCircle2, Clock3, ListChecks, XCircle } from 'lucide-react'
import {
  getAttemptSummary,
  getFocusSummary,
  getKnowledgeBreakdown,
  getTaskCompletionSummary,
} from '@/db/repositories/stats'
import { KNOWLEDGE_STATUS_META } from '@/components/ui/meta'
import {
  formatDateShort,
  formatMinutes,
  formatTime,
  toDateKey,
} from '@/utils/date'
import type { KnowledgeStatus, TaskStatus } from '@/types/domain'

const STATUS_ORDER: KnowledgeStatus[] = ['mastered', 'consolidating', 'learning', 'not_started']
const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  todo: '待办',
  doing: '进行中',
  done: '完成',
  cancelled: '已取消',
}

const RANGE_OPTIONS = [
  { days: 7 as const, label: '近 7 天' },
  { days: 30 as const, label: '近 30 天' },
]

export function StatsPanel() {
  const [days, setDays] = useState<7 | 30>(7)
  const focus = useLiveQuery(() => getFocusSummary(days), [days])
  const tasks = useLiveQuery(() => getTaskCompletionSummary(days), [days])
  const attempts = useLiveQuery(() => getAttemptSummary(days), [days])
  const knowledge = useLiveQuery(() => getKnowledgeBreakdown(), [])

  const maxSubjectSeconds = Math.max(1, ...(focus?.bySubject.map((item) => item.seconds) ?? [0]))
  const rangeLabel = days === 7 ? '近 7 天' : '近 30 天'

  return (
    <section className="card card-pad" aria-labelledby="stats-heading" style={{ marginTop: 18 }}>
      <div className="card-head">
        <div>
          <h2 id="stats-heading" className="card-title">
            统计
          </h2>
          <p className="card-sub">
            计划完成、实际专注、测试正确率与知识点状态分开统计，互不换算；点开每块可看来源。
          </p>
        </div>
        <div className="range-switch push" role="group" aria-label="统计区间">
          {RANGE_OPTIONS.map((option) => (
            <button
              key={option.days}
              type="button"
              className={days === option.days ? 'is-active' : undefined}
              aria-pressed={days === option.days}
              onClick={() => setDays(option.days)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="analytics-grid">
        <details className="stat-source">
          <summary>
            <span className="analytics-label">
              <ListChecks aria-hidden="true" size={14} /> 计划完成率
            </span>
            <span className="analytics-value">
              {tasks === undefined
                ? '…'
                : tasks.rate === null
                  ? '暂无足够数据'
                  : `${Math.round(tasks.rate * 100)}%`}
            </span>
            <span className="field-hint">
              {tasks
                ? `${tasks.done}/${tasks.total} 个任务 · 点开看${rangeLabel}来源`
                : '读取中…'}
            </span>
          </summary>
          <div className="stat-source-body">
            <p className="field-hint">
              只统计 {tasks?.start ?? ''} 至 {tasks?.end ?? ''} 内、未取消的任务；完成不等于掌握。
            </p>
            {tasks && tasks.tasks.length > 0 ? (
              <ul className="source-list">
                {tasks.tasks.slice(0, 30).map((task) => (
                  <li key={task.id}>
                    <span className="source-main">{task.title}</span>
                    <span className="source-meta">
                      {formatDateShort(task.date)} · {TASK_STATUS_LABEL[task.status]}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="field-hint">该区间没有任务记录。</p>
            )}
          </div>
        </details>

        <details className="stat-source">
          <summary>
            <span className="analytics-label">
              <Clock3 aria-hidden="true" size={14} /> 实际专注时长
            </span>
            <span className="analytics-value">
              {focus ? formatMinutes(Math.round(focus.totalSeconds / 60)) : '…'}
            </span>
            <span className="field-hint">
              {focus ? `${focus.sessionCount} 次完整会话 · 点开看来源` : '读取中…'}
            </span>
          </summary>
          <div className="stat-source-body">
            <p className="field-hint">
              只统计已完成会话的实际计时；跨午夜按 segments 切到对应自然日，不含进行中会话。
            </p>
            {focus && focus.sessions.length > 0 ? (
              <ul className="source-list">
                {focus.sessions.slice(0, 20).map((session) => (
                  <li key={session.id}>
                    <span className="source-main">
                      {formatDateShort(toDateKey(new Date(session.endedAt)))} ·{' '}
                      {session.subjectName}
                    </span>
                    <span className="source-meta">
                      {formatTime(session.startedAt)}–{formatTime(session.endedAt)} ·{' '}
                      {Math.round(session.seconds / 60)} 分
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="field-hint">该区间还没有完成的专注会话。</p>
            )}
          </div>
        </details>

        <details className="stat-source">
          <summary>
            <span className="analytics-label">
              <BarChart3 aria-hidden="true" size={14} /> 测试正确率
            </span>
            <span className="analytics-value">
              {attempts === undefined
                ? '…'
                : attempts.rate === null
                  ? '暂无足够数据'
                  : `${Math.round(attempts.rate * 100)}%`}
            </span>
            <span className="field-hint">
              {attempts
                ? `${attempts.correct}/${attempts.total} 次已判定作答 · 点开看来源`
                : '读取中…'}
            </span>
          </summary>
          <div className="stat-source-body">
            <p className="field-hint">
              只统计区间内关联题目未删除、且已判定对错的作答；未判定、任务完成率与专注时长都不参与。
            </p>
            {attempts && attempts.recent.length > 0 ? (
              <ul className="source-list">
                {attempts.recent.map((attempt) => (
                  <li key={attempt.id}>
                    {attempt.isCorrect ? (
                      <CheckCircle2
                        size={13}
                        aria-label="答对"
                        style={{ color: 'var(--green)', flex: 'none' }}
                      />
                    ) : (
                      <XCircle
                        size={13}
                        aria-label="答错"
                        style={{ color: 'var(--red)', flex: 'none' }}
                      />
                    )}
                    <span className="source-main">{attempt.questionContent || '未记录题干'}</span>
                    <span className="source-meta">
                      {formatDateShort(toDateKey(new Date(attempt.createdAt)))}{' '}
                      {formatTime(attempt.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="field-hint">该区间没有已判定的作答。</p>
            )}
          </div>
        </details>

        <details className="stat-source">
          <summary>
            <span className="analytics-label">
              <Brain aria-hidden="true" size={14} /> 知识点状态
            </span>
            <span className="analytics-value">{knowledge ? `${knowledge.total} 个` : '…'}</span>
            <span className="field-hint">当前快照，不随 7/30 天变化 · 点开看来源</span>
          </summary>
          <div className="stat-source-body">
            {knowledge ? (
              <>
                <div className="status-counts">
                  {STATUS_ORDER.map((status) => (
                    <span key={status} className="status-count">
                      <span className={`badge ${KNOWLEDGE_STATUS_META[status].className}`}>
                        {KNOWLEDGE_STATUS_META[status].label}
                      </span>
                      <strong>{knowledge.byStatus[status]}</strong>
                    </span>
                  ))}
                </div>
                {knowledge.nodes.length > 0 ? (
                  <ul className="source-list">
                    {knowledge.nodes.slice(0, 60).map((node) => (
                      <li key={node.id}>
                        <span className="source-main">{node.title}</span>
                        <span className="source-meta">
                          {KNOWLEDGE_STATUS_META[node.status].label}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="field-hint">还没有知识点。</p>
                )}
              </>
            ) : (
              <p className="field-hint">读取中…</p>
            )}
          </div>
        </details>
      </div>

      <div className="subject-block">
        <p className="analytics-label">各科目区间总时长</p>
        <p className="field-hint">
          只统计真实专注会话的实际时长，不用任务预计时长；跨午夜按区间切分，未指定科目的会话归「未分类」。
        </p>
        {focus && focus.bySubject.length > 0 ? (
          <div className="subject-bars">
            {focus.bySubject.slice(0, 5).map((item) => (
              <div key={item.subjectId ?? 'none'} className="subject-bar">
                <span className="subject-bar-name">{item.name}</span>
                <span className="subject-bar-track">
                  <span
                    style={{
                      width: `${Math.round((item.seconds / maxSubjectSeconds) * 100)}%`,
                      background: item.color,
                    }}
                  />
                </span>
                <span className="subject-bar-value">{Math.round(item.seconds / 60)} 分</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="field-hint">该区间还没有专注记录，完成一次计时后这里会出现分布。</p>
        )}
        {focus && focus.sessions.length > 0 && (
          <details className="stat-source" style={{ marginTop: 10 }}>
            <summary>
              <span className="field-hint">查看会话来源（{focus.sessionCount} 次）</span>
            </summary>
            <div className="stat-source-body">
              <ul className="source-list">
                {focus.sessions.slice(0, 20).map((session) => (
                  <li key={session.id}>
                    <span className="source-main">
                      {formatDateShort(toDateKey(new Date(session.endedAt)))} ·{' '}
                      {session.subjectName}
                    </span>
                    <span className="source-meta">
                      {Math.round(session.seconds / 60)} 分
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        )}
        <Link to="/review" className="btn btn-sm btn-ghost" style={{ marginTop: 10 }}>
          查看复习与错题
        </Link>
      </div>
    </section>
  )
}