import { useEffect, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import {
  createSubject,
  updateSubject,
} from '@/db/repositories/subjects'
import { SUBJECT_COLORS } from '@/config'
import { formatZodError, subjectDraftSchema } from '@/db/validation'
import type { Subject } from '@/types/domain'

interface SubjectDialogProps {
  open: boolean
  subject?: Subject | null
  onClose: () => void
  onSaved?: (subject: Subject) => void
}

export function SubjectDialog({ open, subject, onClose, onSaved }: SubjectDialogProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(SUBJECT_COLORS[0])
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setName(subject?.name ?? '')
    setColor(subject?.color ?? SUBJECT_COLORS[0])
    setDescription(subject?.description ?? '')
    setError(null)
  }, [open, subject])

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const parsed = subjectDraftSchema.safeParse({ name, color, description })
    if (!parsed.success) {
      setError(formatZodError(parsed.error))
      return
    }
    setError(null)
    await run(async () => {
      try {
        const saved = subject
          ? await updateSubject(subject.id, parsed.data)
          : await createSubject(parsed.data)
        toast(subject ? '科目已更新' : '科目已创建')
        onSaved?.(saved)
        onClose()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '保存失败，请重试')
      }
    })
  }

  return (
    <Modal
      open={open}
      title={subject ? '编辑科目' : '新建科目'}
      description="科目是任务、知识点与统计的共同归属。"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="submit" form="subject-form" className="btn btn-primary" disabled={busy}>
            {busy ? '保存中…' : '保存'}
          </button>
        </>
      }
    >
      <form id="subject-form" className="stack" onSubmit={handleSubmit}>
        <label className="field">
          <span>名称</span>
          <input
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：数据结构"
            maxLength={30}
            autoFocus
          />
        </label>

        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>标识色</legend>
          <div className="row" style={{ gap: 8 }} role="group" aria-label="科目标识色">
            {SUBJECT_COLORS.map((option) => (
              <button
                key={option}
                type="button"
                className="color-swatch"
                aria-label={`选择颜色 ${option}`}
                aria-pressed={color === option}
                style={{ background: option }}
                onClick={() => setColor(option)}
              />
            ))}
          </div>
        </fieldset>

        <label className="field">
          <span>简介（可选）</span>
          <textarea
            className="textarea"
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="这个科目要解决什么问题？"
            maxLength={200}
          />
        </label>

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="sr-only">
          保存
        </button>
      </form>
    </Modal>
  )
}
