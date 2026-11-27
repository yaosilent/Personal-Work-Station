import { useState } from 'react'
import { Loader2, Sparkles, Trash2 } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import { createQuestion, ERROR_TYPE_META } from '@/db/repositories/questions'
import { loadAiConfig } from '@/services/ai/config'
import { suggestQuestions } from '@/services/ai/question-suggest'
import type { ErrorType, KnowledgeNode } from '@/types/domain'

interface AiQuestionDialogProps {
  open: boolean
  node: KnowledgeNode | null
  onClose: () => void
  /** 接受一道题后通知父组件；不会自动修改知识点状态。 */
  onAccepted?: () => void
}

interface DraftRow {
  key: string
  content: string
  correctAnswer: string
  explanation: string
  errorType: ErrorType
  accepted: boolean
  error: string | null
}

const ERROR_TYPES = Object.keys(ERROR_TYPE_META) as ErrorType[]

export function AiQuestionDialog({ open, node, onClose, onAccepted }: AiQuestionDialogProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const [drafts, setDrafts] = useState<DraftRow[]>([])
  const [meta, setMeta] = useState<{ isMock: boolean; model: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [acceptingKey, setAcceptingKey] = useState<string | null>(null)

  if (!node) return null

  const handleGenerate = () =>
    run(async () => {
      setError(null)
      try {
        const config = await loadAiConfig()
        const result = await suggestQuestions(node, { config })
        setDrafts(
          result.questions.map((question, index) => ({
            key: `ai-q-${index + 1}`,
            content: question.content,
            correctAnswer: question.correctAnswer,
            explanation: question.explanation,
            errorType: question.suggestedErrorType,
            accepted: false,
            error: null,
          })),
        )
        setMeta({ isMock: result.suggestion.isMock, model: result.suggestion.model })
      } catch (cause) {
        setDrafts([])
        setMeta(null)
        setError(cause instanceof Error ? cause.message : '生成失败，请重试')
      }
    })

  const patchDraft = (key: string, patch: Partial<DraftRow>) => {
    setDrafts((previous) => previous.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)))
  }

  const handleAccept = async (draft: DraftRow) => {
    if (draft.accepted) return
    if (!draft.content.trim() || !draft.correctAnswer.trim()) {
      patchDraft(draft.key, { error: '题干和答案不能为空' })
      return
    }
    setAcceptingKey(draft.key)
    try {
      await createQuestion({
        subjectId: node.subjectId,
        knowledgeIds: [node.id],
        content: draft.content,
        userAnswer: '',
        correctAnswer: draft.correctAnswer,
        explanation: draft.explanation,
        errorType: draft.errorType,
        source: 'ai',
        dueDate: null,
      })
      patchDraft(draft.key, { accepted: true, error: null })
      toast('已加入错题本；知识点状态未改变')
      onAccepted?.()
    } catch (cause) {
      patchDraft(draft.key, {
        error: cause instanceof Error ? cause.message : '保存失败，请重试',
      })
    } finally {
      setAcceptingKey(null)
    }
  }

  return (
    <Modal
      open={open}
      title="AI 生成练习题"
      description="AI 只给建议；逐题检查、修改并确认后才会写入错题本。"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
          关闭
        </button>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        <div className="banner" role="note">
          <Sparkles size={16} aria-hidden="true" />
          <div>
            <strong>{node.title}</strong>
            <p style={{ margin: '6px 0 0' }}>
              只发送这个知识点的标题、简介、学习目标与笔记摘要（最多 1500 字），不发送整库；不会自动修改掌握状态。
            </p>
          </div>
        </div>

        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={() => void handleGenerate()} disabled={busy}>
            {busy && <Loader2 className="spin" size={16} aria-hidden="true" />}
            {busy ? '生成中…' : drafts.length > 0 ? '重新生成 1–3 题' : '生成 1–3 题'}
          </button>
          {meta && (
            <span className="badge badge-blue">
              {meta.isMock ? 'Mock AI 生成' : `AI 生成 · ${meta.model}`}
            </span>
          )}
        </div>

        {error && (
          <div className="banner" role="alert">
            {error}
          </div>
        )}

        {drafts.length === 0 && !busy && !error && (
          <p className="field-hint">
            题目会包含题干、答案、解析与建议错误类型。接受后进入错题本与复习队列，但不会改知识点状态。
          </p>
        )}

        <div className="stack" style={{ gap: 10 }}>
          {drafts.map((draft, index) => (
            <section key={draft.key} className="card card-pad" aria-label={`AI 题目 ${index + 1}`}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="badge badge-blue">AI 生成</span>
                <span className="chip">第 {index + 1} 题</span>
                {draft.accepted && <span className="badge badge-green">已接受</span>}
                <button
                  type="button"
                  className="icon-btn danger push"
                  aria-label={`删除第 ${index + 1} 题`}
                  onClick={() =>
                    setDrafts((previous) => previous.filter((item) => item.key !== draft.key))
                  }
                  disabled={draft.accepted}
                >
                  <Trash2 size={15} />
                </button>
              </div>

              <label className="field" style={{ marginTop: 10 }}>
                <span>题干</span>
                <textarea
                  className="textarea"
                  rows={2}
                  value={draft.content}
                  onChange={(event) => patchDraft(draft.key, { content: event.target.value })}
                  maxLength={2000}
                  disabled={draft.accepted}
                />
              </label>

              <div className="form-grid">
                <label className="field">
                  <span>参考答案</span>
                  <textarea
                    className="textarea"
                    rows={2}
                    value={draft.correctAnswer}
                    onChange={(event) =>
                      patchDraft(draft.key, { correctAnswer: event.target.value })
                    }
                    maxLength={2000}
                    disabled={draft.accepted}
                  />
                </label>
                <label className="field">
                  <span>解析</span>
                  <textarea
                    className="textarea"
                    rows={2}
                    value={draft.explanation}
                    onChange={(event) => patchDraft(draft.key, { explanation: event.target.value })}
                    maxLength={2000}
                    disabled={draft.accepted}
                  />
                </label>
              </div>

              <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                <label className="field" style={{ minWidth: 180 }}>
                  <span>建议错误类型</span>
                  <select
                    className="select"
                    value={draft.errorType}
                    onChange={(event) =>
                      patchDraft(draft.key, { errorType: event.target.value as ErrorType })
                    }
                    disabled={draft.accepted}
                  >
                    {ERROR_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {ERROR_TYPE_META[type].label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="btn btn-primary push"
                  style={{ alignSelf: 'flex-end' }}
                  onClick={() => void handleAccept(draft)}
                  disabled={draft.accepted || acceptingKey !== null}
                >
                  {acceptingKey === draft.key && <Loader2 className="spin" size={16} aria-hidden="true" />}
                  {draft.accepted ? '已接受' : '接受这道题'}
                </button>
              </div>

              {draft.error && (
                <p className="field-error" role="alert">
                  {draft.error}
                </p>
              )}
            </section>
          ))}
        </div>
      </div>
    </Modal>
  )
}