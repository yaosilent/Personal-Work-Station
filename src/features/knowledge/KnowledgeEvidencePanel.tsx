import { useLiveQuery } from 'dexie-react-hooks'
import { CheckCircle2, XCircle } from 'lucide-react'
import { getKnowledgeEvidence } from '@/db/repositories/stats'
import { formatDateLabel, formatTime, toDateKey, todayKey } from '@/utils/date'

interface KnowledgeEvidencePanelProps {
  knowledgeId: string
}

/** 知识点证据：只聚合已判定作答与复习记录，没有证据不估算分数。 */
export function KnowledgeEvidencePanel({ knowledgeId }: KnowledgeEvidencePanelProps) {
  const evidence = useLiveQuery(() => getKnowledgeEvidence(knowledgeId), [knowledgeId])

  return (
    <section className="evidence-panel" aria-label="知识点证据">
      <p className="detail-label">证据</p>

      {evidence === undefined ? (
        <p className="field-hint">正在读取作答与复习记录…</p>
      ) : evidence === null ? (
        <p className="field-hint">
          暂无足够数据。先做一次练习并记录对错，或完成一次复习后再看这里。
        </p>
      ) : (
        <>
          <div className="evidence-grid">
            <div className="evidence-metric">
              <span className="field-hint">正确率</span>
              <strong>{Math.round(evidence.correctRate * 100)}%</strong>
              <span className="field-hint">
                {evidence.correct}/{evidence.attempts} 次已判定作答
              </span>
            </div>
            <div className="evidence-metric">
              <span className="field-hint">作答次数</span>
              <strong>{evidence.attempts}</strong>
              <span className="field-hint">只含已判定对错</span>
            </div>
            <div className="evidence-metric">
              <span className="field-hint">关联错题</span>
              <strong>{evidence.wrongQuestionCount}</strong>
              <span className="field-hint">未删除的关联题目</span>
            </div>
            <div className="evidence-metric">
              <span className="field-hint">最近复习</span>
              <strong>
                {evidence.lastReviewedAt
                  ? formatDateLabel(
                      toDateKey(new Date(evidence.lastReviewedAt)),
                      todayKey(),
                    )
                  : '暂无'}
              </strong>
              <span className="field-hint">
                {evidence.lastReviewedAt ? formatTime(evidence.lastReviewedAt) : '还没有复习记录'}
              </span>
            </div>
          </div>

          <div>
            <p className="field-hint">最近 5 次作答</p>
            <ul className="evidence-attempts">
              {evidence.recentAttempts.map((attempt) => (
                <li key={attempt.id}>
                  {attempt.isCorrect ? (
                    <CheckCircle2
                      size={14}
                      aria-label="答对"
                      style={{ color: 'var(--green)', flex: 'none' }}
                    />
                  ) : (
                    <XCircle
                      size={14}
                      aria-label="答错"
                      style={{ color: 'var(--red)', flex: 'none' }}
                    />
                  )}
                  <span className="evidence-attempt-title">
                    {attempt.questionContent || '未记录题干'}
                  </span>
                  <span className="field-hint">
                    {formatDateLabel(toDateKey(new Date(attempt.createdAt)), todayKey())}{' '}
                    {formatTime(attempt.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <p className="field-hint">
            数据来自该知识点关联题目的已判定作答与复习记录，不按学习时长推算。
          </p>
        </>
      )}
    </section>
  )
}