import { useState } from 'react'
import { Loader2, Sparkles } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import { ERROR_TYPE_META, updateQuestionErrorType } from '@/db/repositories/questions'
import { loadAiConfig } from '@/services/ai/config'
import {
  suggestErrorType,
  type SuggestedErrorType,
} from '@/services/ai/error-attribution'
import type { ErrorType, Question } from '@/types/domain'

interface AiErrorAttributionDialogProps {
  open: boolean
  question: Question | null
  onClose: () => void
  onApplied?: (errorType: ErrorType) => void
}

export function AiErrorAttributionDialog({
  open,
  question,
  onClose,
  onApplied,
}: AiErrorAttributionDialogProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const [result, setResult] = useState<SuggestedErrorType | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [applying, setApplying] = useState(false)
  const [applied, setApplied] = useState(false)

  if (!question) return null

  const handleSuggest = () =>
    run(async () => {
      setError(null)
      setApplied(false)
      try {
        const config = await loadAiConfig()
        const suggestion = await suggestErrorType(question, { config })
        setResult(suggestion)
      } catch (cause) {
        setResult(null)
        setError(cause instanceof Error ? cause.message : 'AI 归因失败，请重试')
      }
    })

  const handleApply = async () => {
    if (!result) return
    setApplying(true)
    try {
      await updateQuestionErrorType(question.id, result.errorType)
      setApplied(true)
      toast(`错误类型已更新为“${ERROR_TYPE_META[result.errorType].label}”`)
      onApplied?.(result.errorType)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '更新失败，请重试')
    } finally {
      setApplying(false)
    }
  }

  return (
    <Modal
      open={open}
      title="AI 错题归因"
      description="AI 只给建议；确认后才会更新错误类型。"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy || applying}>
          关闭
        </button>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        <div className="banner" role="note">
          <Sparkles size={16} aria-hidden="true" />
          <span>
            只发送这道题的题干、你的答案、正确答案与已有解析；不会覆盖你的答案，也不会改掌握度。
          </span>
        </div>

        <div className="stack" style={{ gap: 10 }}>
          <div>
            <p className="field-hint">题干</p>
            <p>{question.content}</p>
          </div>
          <div>
            <p className="field-hint">我的答案</p>
            <p>{question.userAnswer || '（未填写）'}</p>
          </div>
          <div>
            <p className="field-hint">正确答案</p>
            <p>{question.correctAnswer || '（未填写）'}</p>
          </div>
          <div>
            <p className="field-hint">已有解析</p>
            <p>{question.explanation || '（未填写）'}</p>
          </div>
          <p className="field-hint">
            当前错误类型：{ERROR_TYPE_META[question.errorType].label}
          </p>
        </div>

        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={() => void handleSuggest()} disabled={busy}>
            {busy && <Loader2 className="spin" size={16} aria-hidden="true" />}
            {busy ? '分析中…' : result ? '重新归因' : 'AI 归因'}
          </button>
          {result && (
            <span className="badge badge-blue">
              {result.suggestion.isMock ? 'Mock AI 建议' : `AI 建议 · ${result.suggestion.model}`}
            </span>
          )}
          {applied && result && <span className="badge badge-green">已更新错误类型</span>}
        </div>

        {error && (
          <div className="banner" role="alert">
            {error}
          </div>
        )}

        {result && (
          <section className="card card-pad" aria-label="AI 归因建议">
            <p>
              <strong>{ERROR_TYPE_META[result.errorType].label}</strong>{' '}
              <span className="field-hint">{ERROR_TYPE_META[result.errorType].hint}</span>
            </p>
            <p style={{ marginTop: 6 }}>{result.reason}</p>
            <p className="field-hint" style={{ marginTop: 6 }}>
              AI 建议仅供参考；采用后只修改错误类型，答案与解析保持不变。
            </p>
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleApply()}
                disabled={applied || applying}
              >
                {applying && <Loader2 className="spin" size={16} aria-hidden="true" />}
                {applied ? '已采用' : '采用建议'}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setResult(null)}
                disabled={applying}
              >
                不采用
              </button>
            </div>
          </section>
        )}
      </div>
    </Modal>
  )
}