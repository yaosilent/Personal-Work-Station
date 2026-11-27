import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  ClipboardList,
  Clock,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { EmptyState, KnowledgeStatusBadge } from '@/components/ui/StatusBadge'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import { listKnowledgeNodes } from '@/db/repositories/knowledge'
import {
  DAILY_REVIEW_LIMIT,
  ERROR_TYPE_META,
  getQuestionStats,
  listDueReviewQueue,
  listQuestions,
  recordReview,
  softDeleteQuestion,
} from '@/db/repositories/questions'
import { listSubjects } from '@/db/repositories/subjects'
import { QuestionDialog } from '@/features/review/QuestionDialog'
import { AiErrorAttributionDialog } from '@/features/review/AiErrorAttributionDialog'
import { formatDateLabel, todayKey } from '@/utils/date'
import type { Question } from '@/types/domain'

const RESULT_OPTIONS = [
  { value: 'hard', label: '困难', hint: '明天再来' },
  { value: 'ok', label: '一般', hint: '间隔翻倍' },
  { value: 'easy', label: '容易', hint: '拉长间隔' },
] as const

export function ReviewPage() {
  const toast = useToast()
  const { busy: reviewing, run: runReview } = useAsyncAction()
  const { busy: deleting, run: runDelete } = useAsyncAction()
  const today = todayKey()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [attributionQuestion, setAttributionQuestion] = useState<Question | null>(null)
  const [searchParams] = useSearchParams()
  const filterKnowledgeId = searchParams.get('knowledgeId')
  const filterSubjectId = searchParams.get('subjectId')
  const hasFilter = Boolean(filterKnowledgeId ?? filterSubjectId)

  const nodesQuery = useLiveQuery(() => listKnowledgeNodes(), [])
  const nodes = nodesQuery ?? []
  const subjects = useLiveQuery(() => listSubjects(), []) ?? []
  const dueQuery = useLiveQuery(() => listDueReviewQueue(today), [today])
  const due = dueQuery?.items ?? []
  const dueTotal = dueQuery?.total ?? 0
  const questionsQuery = useLiveQuery(() => listQuestions(), [])
  const questions = questionsQuery ?? []
  const stats = useLiveQuery(() => getQuestionStats(), [])

  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]))
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const questionById = new Map(questions.map((question) => [question.id, question]))

  const matchesQuestion = (question: Question) => {
    if (filterKnowledgeId && !question.knowledgeIds.includes(filterKnowledgeId)) return false
    if (filterSubjectId && question.subjectId !== filterSubjectId) return false
    return true
  }
  const visibleQuestions = hasFilter ? questions.filter(matchesQuestion) : questions
  const visibleDue = hasFilter
    ? due.filter(({ item }) => {
        if (item.targetType === 'knowledge') {
          return filterKnowledgeId ? item.targetId === filterKnowledgeId : true
        }
        const question = questionById.get(item.targetId)
        return question ? matchesQuestion(question) : false
      })
    : due
  const filterLabel = filterKnowledgeId
    ? `知识点“${nodeById.get(filterKnowledgeId)?.title ?? '未知知识点'}”`
    : (subjectById.get(filterSubjectId ?? '')?.name ?? '当前科目')

  const attention = nodes
    .filter((node) => node.status === 'consolidating' || node.status === 'learning')
    .slice(0, 6)

  const handleReview = (reviewItemId: string, result: 'hard' | 'ok' | 'easy') =>
    runReview(async () => {
      try {
        const next = await recordReview(reviewItemId, result)
        toast(`已记录，下次复习：${formatDateLabel(next.dueDate, today)}`)
      } catch {
        toast('记录复习结果失败', { tone: 'error' })
      }
    })

  const handleDelete = (id: string, title: string) =>
    runDelete(async () => {
      try {
        await softDeleteQuestion(id)
        toast(`已删除错题“${title.slice(0, 16)}${title.length > 16 ? '…' : ''}”`)
      } catch {
        toast('删除失败', { tone: 'error' })
      }
    })

  return (
    <>
      <header className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Review</p>
          <h1 className="page-title">复习</h1>
          <p className="page-sub">用测试与错题作为证据，而不是用学习时长推断掌握。</p>
        </div>
        <div className="page-actions">
          <Link to="/" className="btn btn-sm btn-ghost">
            返回今日
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => setDialogOpen(true)}>
            <Plus aria-hidden="true" />
            记录错题
          </button>
        </div>
      </header>

      {hasFilter && (
        <div className="banner" role="status" style={{ marginBottom: 16 }}>
          <RotateCcw aria-hidden="true" size={16} />
          <span>
            来自 {filterLabel} 的复习与错题，共 {visibleDue.length} 条待复习、
            {visibleQuestions.length} 道错题。
          </span>
          <Link to="/review" className="btn btn-sm btn-ghost" style={{ marginLeft: 'auto' }}>
            查看全部
          </Link>
        </div>
      )}

      <div className="stats" style={{ marginBottom: 18 }}>
        <div className="stat card card-pad">
          <span className="stat-label">今日待复习</span>
          <strong className="stat-value">{stats ? stats.dueToday : '…'}</strong>
          <span className="stat-hint">
            {stats
              ? `每日先完成 ${dueTotal > DAILY_REVIEW_LIMIT ? DAILY_REVIEW_LIMIT : dueTotal} 条`
              : '错题与知识点'}
          </span>
        </div>
        <div className="stat card card-pad">
          <span className="stat-label">错题本</span>
          <strong className="stat-value">{stats ? stats.total : '…'}</strong>
          <span className="stat-hint">每道题保留独立作答记录</span>
        </div>
        <div className="stat card card-pad">
          <span className="stat-label">测试正确率</span>
          <strong className="stat-value">
            {stats?.correctRate === null || stats === undefined
              ? '暂无足够数据'
              : `${Math.round(stats.correctRate * 100)}%`}
          </strong>
          <span className="stat-hint">
            {stats && stats.attempts > 0 ? `基于 ${stats.attempts} 次作答` : '先记录一次错题'}
          </span>
        </div>
      </div>

      <div className="review-hero">
        <section className="card card-pad" aria-labelledby="due-heading">
          <div className="card-head">
            <div>
              <h2 id="due-heading" className="card-title">
                待复习
              </h2>
              <p className="card-sub">
                v1 使用简单间隔：困难 1 天、一般翻倍、容易三倍，间隔最多 60 天；每日最多 20 条。
              </p>
            </div>
            <Clock aria-hidden="true" className="push muted" size={18} />
          </div>

          {dueQuery !== undefined && dueTotal > due.length && (
            <div className="banner" role="status" style={{ marginBottom: 12 }}>
              <Clock aria-hidden="true" size={16} />
              <span>
                今天共 {dueTotal} 条到期，先完成这 {due.length} 条，剩下的明天继续。
              </span>
            </div>
          )}

          {dueQuery === undefined ? (
            <p className="muted">正在读取本地数据…</p>
          ) : visibleDue.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title={hasFilter ? '这个范围今天没有到期复习' : '今天没有到期的复习'}
              text={
                hasFilter
                  ? '可以点上方“查看全部”回到完整队列，或先记录一道这道题的错题。'
                  : '记录错题后会自动排入复习队列；也可以直接把某个知识点标成“待巩固”。'
              }
            />
          ) : (
            <div className="stack" style={{ gap: 12 }}>
              {visibleDue.map(({ item, title, subtitle }) => (
                <div key={item.id} className="review-row">
                  <div className="review-row-main">
                    <p className="task-title" style={{ fontSize: 14 }}>
                      {title}
                    </p>
                    <p className="field-hint">
                      {subtitle} · 原定 {formatDateLabel(item.dueDate, today)} · 已复习{' '}
                      {item.lastReviewedAt ? '有记录' : '0 次'}
                    </p>
                  </div>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {RESULT_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className="btn btn-sm btn-ghost"
                        title={option.hint}
                        onClick={() => handleReview(item.id, option.value)}
                        disabled={reviewing}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <aside className="stack" style={{ gap: 18 }}>
          <section className="card card-pad" aria-labelledby="attention-heading">
            <div className="card-head">
              <div>
                <h2 id="attention-heading" className="card-title">
                  值得回看
                </h2>
                <p className="card-sub">状态为“学习中”或“待巩固”的知识点</p>
              </div>
              <RotateCcw aria-hidden="true" className="push muted" size={16} />
            </div>

            {nodesQuery === undefined ? (
              <p className="muted">正在读取本地数据…</p>
            ) : attention.length === 0 ? (
              <p className="field-hint">
                还没有标记为学习中或待巩固的知识点。学习状态只是自评，真正的掌握需要测试证据。
              </p>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {attention.map((node) => (
                  <div key={node.id} className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <span className="tree-title" style={{ flex: 1 }}>
                      {node.title}
                    </span>
                    <span className="field-hint">
                      {node.subjectId ? (subjectById.get(node.subjectId)?.name ?? '') : ''}
                    </span>
                    <KnowledgeStatusBadge status={node.status} compact />
                  </div>
                ))}
              </div>
            )}

            <Link to="/knowledge" className="btn btn-sm btn-ghost" style={{ marginTop: 12 }}>
              去知识中心
              <ArrowRight aria-hidden="true" />
            </Link>
          </section>

          <section className="card card-pad">
            <h2 className="card-title">掌握度怎么来的</h2>
            <p className="field-hint" style={{ marginTop: 8 }}>
              最近测试正确率、复习次数、错题数与自评并列展示。没有作答记录时显示“暂无足够数据”，不估算一个看起来合理的分数。
            </p>
          </section>
        </aside>
      </div>

      <section className="card card-pad" style={{ marginTop: 18 }} aria-labelledby="mistakes-heading">
        <div className="card-head">
          <div>
            <h2 id="mistakes-heading" className="card-title">
              错题本
            </h2>
            <p className="card-sub">题目、我的答案与正确答案分开保存，一次作答不覆盖题目。</p>
          </div>
          <ClipboardList aria-hidden="true" className="push muted" size={18} />
        </div>

        {questionsQuery === undefined ? (
          <p className="muted">正在读取本地数据…</p>
        ) : visibleQuestions.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={hasFilter ? '这个范围还没有错题' : '还没有错题记录'}
            text={
              hasFilter
                ? '可以点上方“查看全部”看整个错题本，或直接在这里记录一道错题。'
                : '把错题、错误类型和正确思路记下来，比“下次注意”更有用。'
            }
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialogOpen(true)}>
                <Plus aria-hidden="true" />
                记录第一道错题
              </button>
            }
          />
        ) : (
          <div className="stack" style={{ gap: 10 }}>
            {visibleQuestions.map((question) => (
              <details key={question.id} className="question-row">
                <summary>
                  <span className="badge badge-red">{ERROR_TYPE_META[question.errorType].label}</span>
                  <span className="question-title">{question.content}</span>
                  <span className="field-hint push">
                    {question.subjectId
                      ? (subjectById.get(question.subjectId)?.name ?? '未分科目')
                      : '未分科目'}
                  </span>
                </summary>
                <div className="question-body">
                  <p>
                    <strong>我的答案：</strong>
                    {question.userAnswer || '（未填写）'}
                  </p>
                  <p>
                    <strong>正确答案：</strong>
                    {question.correctAnswer || '（未填写）'}
                  </p>
                  {question.explanation && (
                    <p>
                      <strong>错因：</strong>
                      {question.explanation}
                    </p>
                  )}
                  {question.knowledgeIds.length > 0 && (
                    <p className="field-hint">
                      知识点：
                      {question.knowledgeIds
                        .map((id) => nodeById.get(id)?.title)
                        .filter(Boolean)
                        .join('、')}
                    </p>
                  )}
                  <div className="row" style={{ gap: 6, marginTop: 8 }}>
                    <span className="field-hint push">
                      {question.source ? `来源：${question.source}` : '未记录来源'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setAttributionQuestion(question)}
                    >
                      <Sparkles size={14} aria-hidden="true" />
                      AI 归因
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger"
                      aria-label="删除错题"
                      onClick={() => void handleDelete(question.id, question.content)}
                      disabled={deleting}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </section>

      <div className="banner" style={{ marginTop: 18 }}>
        <Brain aria-hidden="true" />
        <span>v1 不要求 FSRS；复习日期由简单规则或你手动决定，系统只负责提醒与记录。</span>
      </div>

      <QuestionDialog
        key={dialogOpen ? 'open' : 'closed'}
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
      />

      <AiErrorAttributionDialog
        key={attributionQuestion?.id ?? 'closed'}
        open={Boolean(attributionQuestion)}
        question={attributionQuestion}
        onClose={() => setAttributionQuestion(null)}
      />
    </>
  )
}
