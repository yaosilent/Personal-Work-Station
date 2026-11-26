import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { BarChart3, Brain, Clock3 } from 'lucide-react'
import { getQuestionStats } from '@/db/repositories/questions'
import { getFocusSummary, getKnowledgeBreakdown } from '@/db/repositories/stats'
import { KNOWLEDGE_STATUS_META } from '@/components/ui/StatusBadge'
import { formatMinutes } from '@/utils/date'
import type { KnowledgeStatus } from '@/types/domain'

const STATUS_ORDER: KnowledgeStatus[] = ['mastered', 'consolidating', 'learning', 'not_started']

export function StatsPanel() {
  const focus = useLiveQuery(() => getFocusSummary(7), [])
  const knowledge = useLiveQuery(() => getKnowledgeBreakdown(), [])
  const questions = useLiveQuery(() => getQuestionStats(), [])

  const maxSubjectSeconds = Math.max(1, ...(focus?.bySubject.map((item) => item.seconds) ?? [0]))

  return (
    <section className="card card-pad" aria-labelledby="stats-heading" style={{ marginTop: 18 }}>
      <div className="card-head">
        <div>
          <h2 id="stats-heading" className="card-title">
            近 7 天
          </h2>
          <p className="card-sub">计划完成、实际专注与测试证据分开统计，互不换算。</p>
        </div>
        <BarChart3 aria-hidden="true" className="push muted" size={18} />
      </div>

      <div className="analytics-grid">
        <div>
          <p className="analytics-label">
            <Clock3 aria-hidden="true" size={14} /> 实际专注
          </p>
          <p className="analytics-value">
            {focus ? formatMinutes(Math.round(focus.totalSeconds / 60)) : '…'}
          </p>
          <p className="field-hint">
            {focus ? `${focus.sessionCount} 次完整会话，只统计真实计时` : '读取中…'}
          </p>
        </div>

        <div>
          <p className="analytics-label">
            <Brain aria-hidden="true" size={14} /> 知识点状态
          </p>
          {knowledge ? (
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
          ) : (
            <p className="field-hint">读取中…</p>
          )}
          <p className="field-hint">
            {questions?.correctRate === null || questions === undefined
              ? '测试正确率：暂无足够数据'
              : `测试正确率 ${Math.round(questions.correctRate * 100)}%（${questions.attempts} 次作答）`}
          </p>
        </div>

        <div>
          <p className="analytics-label">科目时间分配</p>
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
            <p className="field-hint">还没有专注记录，完成一次计时后这里会出现分布。</p>
          )}
          <Link to="/review" className="btn btn-sm btn-ghost" style={{ marginTop: 10 }}>
            查看复习与错题
          </Link>
        </div>
      </div>
    </section>
  )
}
