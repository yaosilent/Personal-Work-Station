import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Brain, Download, Save, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/Modal'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import { listSubjects } from '@/db/repositories/subjects'
import {
  AI_MEMORY_MAX_CHARS,
  AI_MEMORY_TONES,
  AI_MEMORY_TONE_LABELS,
  emptyAiMemory,
  getAiMemory,
  saveAiMemory,
  serializeAiMemory,
  type AiMemory,
  type AiMemorySubjectWeight,
  type AiMemoryTone,
} from '@/services/ai/memory'
import type { Subject } from '@/types/domain'

const EMPTY_SUBJECTS: Subject[] = []

/** 把解析出的同名权重对齐到当前科目 id；找不到就丢掉，避免留下假 id。 */
function mergeWeights(
  subjects: Subject[],
  saved: AiMemorySubjectWeight[],
): AiMemorySubjectWeight[] {
  return subjects.map((subject) => {
    const hit = saved.find((item) => item.name === subject.name)
    return { subjectId: subject.id, name: subject.name, weight: hit?.weight ?? 0 }
  })
}

export function AiMemoryCard() {
  const memory = useLiveQuery(() => getAiMemory(), [])
  const subjects = useLiveQuery(() => listSubjects(), []) ?? EMPTY_SUBJECTS

  if (memory === undefined) {
    return (
      <section className="card card-pad" aria-labelledby="ai-memory-heading">
        <div className="card-head">
          <div>
            <h2 id="ai-memory-heading" className="card-title">
              AI 记忆
            </h2>
            <p className="card-sub">正在读取本地记忆…</p>
          </div>
        </div>
      </section>
    )
  }

  return (
    <AiMemoryForm
      key={serializeAiMemory(memory)}
      initial={memory}
      subjects={subjects}
    />
  )
}

interface AiMemoryFormProps {
  initial: AiMemory
  subjects: Subject[]
}

function AiMemoryForm({ initial, subjects }: AiMemoryFormProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const [dailyMinutes, setDailyMinutes] = useState(
    initial.dailyMinutes === null ? '' : String(initial.dailyMinutes),
  )
  const [restDays, setRestDays] = useState(initial.restDays)
  const [examName, setExamName] = useState(initial.examName)
  const [examDate, setExamDate] = useState(initial.examDate ?? '')
  const [tone, setTone] = useState<AiMemoryTone>(initial.tone)
  const [weights, setWeights] = useState<AiMemorySubjectWeight[]>(() =>
    mergeWeights(subjects, initial.subjectWeights),
  )
  const [notes, setNotes] = useState(initial.notes)
  const [error, setError] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  const draft: AiMemory = useMemo(
    () => ({
      dailyMinutes: dailyMinutes.trim() ? Number(dailyMinutes) : null,
      restDays,
      examName,
      examDate: examDate || null,
      tone,
      subjectWeights: weights,
      notes,
    }),
    [dailyMinutes, restDays, examName, examDate, tone, weights, notes],
  )
  const serialized = serializeAiMemory(draft)
  const overLimit = serialized.length > AI_MEMORY_MAX_CHARS

  const handleSave = () =>
    run(async () => {
      setError(null)
      if (overLimit) {
        setError(`AI 记忆超过 ${AI_MEMORY_MAX_CHARS} 字，请精简后再保存。`)
        return
      }
      if (dailyMinutes.trim() && (!Number.isFinite(Number(dailyMinutes)) || Number(dailyMinutes) < 0)) {
        setError('每天可用时长需要是 0 或正整数。')
        return
      }
      try {
        await saveAiMemory(draft)
        toast('AI 记忆已保存')
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '保存失败，请重试')
      }
    })

  const handleClear = () =>
    run(async () => {
      try {
        await saveAiMemory(emptyAiMemory())
        toast('AI 记忆已清空')
        setConfirmClear(false)
      } catch {
        toast('清空失败，请重试', { tone: 'error' })
      }
    })

  const handleExport = () => {
    const blob = new Blob([serialized], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'memory.md'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="card card-pad" aria-labelledby="ai-memory-heading">
      <div className="card-head">
        <div>
          <h2 id="ai-memory-heading" className="card-title">
            AI 记忆
          </h2>
          <p className="card-sub">
            写给 AI 的长期偏好。只读注入到 AI 请求，AI 不会修改它；不参与完成率与掌握度统计。
          </p>
        </div>
        <Brain aria-hidden="true" className="push muted" size={18} />
      </div>

      <div className="form-grid" style={{ marginTop: 12 }}>
        <label className="field">
          <span>每天可用时长（分钟）</span>
          <input
            className="input"
            type="number"
            min={0}
            max={720}
            step={5}
            value={dailyMinutes}
            onChange={(event) => setDailyMinutes(event.target.value)}
            placeholder="例如 120"
          />
        </label>

        <label className="field">
          <span>不学的日子</span>
          <input
            className="input"
            value={restDays}
            onChange={(event) => setRestDays(event.target.value)}
            placeholder="例如 周六、周日"
            maxLength={80}
          />
        </label>

        <label className="field">
          <span>目标考试</span>
          <input
            className="input"
            value={examName}
            onChange={(event) => setExamName(event.target.value)}
            placeholder="例如 考研数学一"
            maxLength={80}
          />
        </label>

        <label className="field">
          <span>考试时间</span>
          <input
            className="input"
            type="date"
            value={examDate}
            onChange={(event) => setExamDate(event.target.value)}
          />
        </label>

        <label className="field">
          <span>语气偏好</span>
          <select
            className="select"
            value={tone}
            onChange={(event) => setTone(event.target.value as AiMemoryTone)}
          >
            {AI_MEMORY_TONES.map((item) => (
              <option key={item} value={item}>
                {AI_MEMORY_TONE_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {weights.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <p className="detail-label">科目权重（0–10，只影响建议的侧重）</p>
          <div className="stack" style={{ gap: 8, marginTop: 6 }}>
            {weights.map((item) => (
              <label key={item.subjectId} className="row" style={{ gap: 10 }}>
                <span style={{ flex: 1 }}>{item.name}</span>
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={10}
                  value={item.weight}
                  style={{ width: 88 }}
                  onChange={(event) =>
                    setWeights((current) =>
                      current.map((weight) =>
                        weight.subjectId === item.subjectId
                          ? { ...weight, weight: Math.min(10, Math.max(0, Number(event.target.value) || 0)) }
                          : weight,
                      ),
                    )
                  }
                  aria-label={`${item.name} 权重`}
                />
              </label>
            ))}
          </div>
        </div>
      )}

      <label className="field" style={{ marginTop: 12 }}>
        <span>补充说明</span>
        <textarea
          className="textarea"
          rows={3}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="例如：下午效率更高；做题时先自己想 5 分钟再看解析。"
          maxLength={1000}
        />
      </label>

      <details style={{ marginTop: 10 }}>
        <summary className="field-hint">查看 memory.md 预览</summary>
        <pre className="memory-preview">{serialized}</pre>
      </details>

      <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="btn btn-primary" onClick={() => void handleSave()} disabled={busy}>
          <Save aria-hidden="true" />
          {busy ? '保存中…' : '保存记忆'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={handleExport}>
          <Download aria-hidden="true" />
          导出 memory.md
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => setConfirmClear(true)}
          disabled={busy}
          style={{ color: 'var(--danger)' }}
        >
          <Trash2 aria-hidden="true" />
          清空
        </button>
        <span className={`field-hint${overLimit ? ' field-error' : ''}`} style={{ marginLeft: 'auto' }}>
          {serialized.length} / {AI_MEMORY_MAX_CHARS} 字
        </span>
      </div>

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}

      <ConfirmDialog
        open={confirmClear}
        title="清空 AI 记忆？"
        description="会删除本机保存的 AI 记忆，并随同步同步到其它设备。此操作不可撤销。"
        confirmLabel="清空记忆"
        danger
        busy={busy}
        onCancel={() => setConfirmClear(false)}
        onConfirm={handleClear}
      />
    </section>
  )
}