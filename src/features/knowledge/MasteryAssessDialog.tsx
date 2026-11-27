import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Brain, Check, Loader2 } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { KNOWLEDGE_STATUS_META } from '@/components/ui/meta'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import {
  getMasteryEvidence,
  listMasteryAssessments,
  setKnowledgeStatusWithAssessment,
} from '@/db/repositories/knowledge'
import { loadAiConfig } from '@/services/ai/config'
import {
  assessMastery,
  hasEnoughMasteryEvidence,
  type AiMasterySuggestion,
} from '@/services/ai/mastery-assess'
import type { KnowledgeNode, KnowledgeStatus, MasteryAssessment } from '@/types/domain'

const EMPTY_HISTORY: MasteryAssessment[] = []
const STATUS_ORDER: KnowledgeStatus[] = ['not_started', 'learning', 'consolidating', 'mastered']

interface MasteryAssessDialogProps {
  open: boolean
  node: KnowledgeNode
  subjectName: string
  chapterTitle: string | null
  onClose: () => void
}

export function MasteryAssessDialog({
  open,
  node,
  subjectName,
  chapterTitle,
  onClose,
}: MasteryAssessDialogProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const { busy: aiBusy, run: runAi } = useAsyncAction()
  const evidence = useLiveQuery(() => getMasteryEvidence(node.id), [node.id])
  const history = useLiveQuery(() => listMasteryAssessments(node.id, 5), [node.id]) ?? EMPTY_HISTORY

  const [draft, setDraft] = useState<AiMasterySuggestion | null>(null)
  const [rationale, setRationale] = useState('')
  const [finalStatus, setFinalStatus] = useState<KnowledgeStatus>(node.status)
  const [meta, setMeta] = useState<{ isMock: boolean; model: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const canAssess = evidence ? hasEnoughMasteryEvidence(evidence) : false

  const handleGenerate = () =>
    runAi(async () => {
      setError(null)
      if (!evidence) return
      try {
        const config = await loadAiConfig()
        const result = await assessMastery(
          {
            subjectName,
            chapterTitle,
            title: node.title,
            summary: node.summary,
            goal: node.goal,
            notes: node.notes,
            currentStatus: node.status,
            evidence,
            history,
          },
          { config },
        )
        setDraft(result.assessment)
        setRationale(result.assessment.rationale)
        setFinalStatus(result.assessment.suggestedStatus)
        setMeta({ isMock: result.suggestion.isMock, model: result.suggestion.model })
      } catch (cause) {
        setDraft(null)
        setError(cause instanceof Error ? cause.message : 'AI 评估失败，请稍后再试')
      }
    })

  const handleConfirm = () =>
    run(async () => {
      if (!evidence) return
      setError(null)
      try {
        await setKnowledgeStatusWithAssessment({
          knowledgeId: node.id,
          fromStatus: node.status,
          toStatus: finalStatus,
          source: 'ai-confirmed',
          rationale: rationale.trim(),
          evidence,
          ai: meta ? { isMock: meta.isMock, model: meta.model, confidence: draft?.confidence ?? 'low' } : null,
        })
        toast(`已按确认结果更新为「${KNOWLEDGE_STATUS_META[finalStatus].label}」`)
        onClose()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '保存失败，请重试')
      }
    })

  return (
    <Modal
      open={open}
      title="AI 评估掌握度"
      description={`「${node.title}」· ${subjectName}${chapterTitle ? ` / ${chapterTitle}` : ''}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleConfirm()}
            disabled={busy || !draft || finalStatus === node.status}
          >
            <Check aria-hidden="true" />
            {busy ? '保存中…' : finalStatus === node.status ? '档位未变化' : '确认写入'}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        {evidence === undefined ? (
          <p className="muted">正在读取作答证据…</p>
        ) : (
          <div className="evidence-grid">
            <div className="evidence-item">
              <span>作答</span>
              <strong>{evidence.attempts} 次</strong>
            </div>
            <div className="evidence-item">
              <span>答对</span>
              <strong>{evidence.correct} 次</strong>
            </div>
            <div className="evidence-item">
              <span>正确率</span>
              <strong>
                {evidence.correctRate === null
                  ? '暂无'
                  : `${Math.round(evidence.correctRate * 100)}%`}
              </strong>
            </div>
            <div className="evidence-item">
              <span>关联错题</span>
              <strong>{evidence.wrongQuestionCount} 道</strong>
            </div>
          </div>
        )}

        {!canAssess && evidence && (
          <div className="banner" role="note">
            暂无足够数据：先做几道关联题目或记录错题，再来让 AI 评估。档位仍可手动调整。
          </div>
        )}

        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => void handleGenerate()}
          disabled={aiBusy || !canAssess}
        >
          {aiBusy ? <Loader2 className="spin" size={16} aria-hidden="true" /> : <Brain size={16} aria-hidden="true" />}
          {aiBusy ? '评估中…' : '让 AI 给出建议'}
        </button>

        {meta && <span className="badge badge-blue">{meta.isMock ? 'Mock AI 建议' : `AI · ${meta.model}`}</span>}

        {draft && (
          <div className="stack" style={{ gap: 10 }}>
            <div>
              <p className="detail-label">判断</p>
              <p>{draft.judgement}</p>
            </div>
            <label className="field">
              <span>依据（可编辑，会随记录保存）</span>
              <textarea
                className="textarea"
                rows={3}
                value={rationale}
                onChange={(event) => setRationale(event.target.value)}
                maxLength={800}
              />
            </label>
            <label className="field">
              <span>建议档位：{KNOWLEDGE_STATUS_META[draft.suggestedStatus].label}（置信度 {draft.confidence}）</span>
              <select
                className="select"
                value={finalStatus}
                onChange={(event) => setFinalStatus(event.target.value as KnowledgeStatus)}
              >
                {STATUS_ORDER.map((status) => (
                  <option key={status} value={status}>
                    {KNOWLEDGE_STATUS_META[status].label}
                  </option>
                ))}
              </select>
            </label>
            <p className="field-hint">
              AI 只给建议；确认后才写入档位，并追加一条带来源的评估记录，历史不会被覆盖。
            </p>
          </div>
        )}

        {history.length > 0 && (
          <div>
            <p className="detail-label">最近评估</p>
            <div className="stack" style={{ gap: 6 }}>
              {history.map((item) => (
                <p key={item.id} className="field-hint" style={{ margin: 0 }}>
                  {new Date(item.createdAt).toLocaleString('zh-CN', { hour12: false })} ·{' '}
                  {KNOWLEDGE_STATUS_META[item.fromStatus].label} →{' '}
                  {KNOWLEDGE_STATUS_META[item.toStatus].label} · {item.source}
                  {item.ai?.isMock ? '（Mock）' : ''}
                </p>
              ))}
            </div>
          </div>
        )}

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}