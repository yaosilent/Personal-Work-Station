import { useEffect, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import {
  createKnowledgeNode,
  updateKnowledgeNode,
} from '@/db/repositories/knowledge'
import {
  formatZodError,
  knowledgeDraftSchema,
  type KnowledgeDraft,
} from '@/db/validation'
import type { KnowledgeNode, KnowledgeStatus } from '@/types/domain'

export interface ParentOption {
  id: string
  label: string
  depth: number
}

interface KnowledgeDialogProps {
  open: boolean
  subjectId: string
  node?: KnowledgeNode | null
  defaultParentId?: string | null
  parentOptions: ParentOption[]
  onClose: () => void
  onSaved?: (node: KnowledgeNode) => void
}

const STATUS_OPTIONS: Array<{ value: KnowledgeStatus; label: string; hint: string }> = [
  { value: 'not_started', label: '未开始', hint: '还没建立理解' },
  { value: 'learning', label: '学习中', hint: '正在建立理解' },
  { value: 'consolidating', label: '待巩固', hint: '能理解，但还不稳定' },
  { value: 'mastered', label: '掌握较好', hint: '需要证据支撑，不靠感觉' },
]

export function KnowledgeDialog({
  open,
  subjectId,
  node,
  defaultParentId = null,
  parentOptions,
  onClose,
  onSaved,
}: KnowledgeDialogProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const [title, setTitle] = useState('')
  const [parentId, setParentId] = useState('')
  const [summary, setSummary] = useState('')
  const [goal, setGoal] = useState('')
  const [status, setStatus] = useState<KnowledgeStatus>('not_started')
  const [tags, setTags] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setTitle(node?.title ?? '')
    setParentId(node?.parentId ?? defaultParentId ?? '')
    setSummary(node?.summary ?? '')
    setGoal(node?.goal ?? '')
    setStatus(node?.status ?? 'not_started')
    setTags(node?.tags.join('，') ?? '')
    setNotes(node?.notes ?? '')
    setError(null)
  }, [open, node, defaultParentId])

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const draft: KnowledgeDraft = {
      subjectId,
      parentId: parentId || null,
      title,
      summary,
      goal,
      status,
      tags: tags
        .split(/[,，、\s]+/)
        .map((tag) => tag.trim())
        .filter(Boolean),
      notes,
    }
    const parsed = knowledgeDraftSchema.safeParse(draft)
    if (!parsed.success) {
      setError(formatZodError(parsed.error))
      return
    }
    setError(null)
    await run(async () => {
      try {
        const saved = node
          ? await updateKnowledgeNode(node.id, parsed.data)
          : await createKnowledgeNode(parsed.data)
        toast(node ? '知识点已更新' : '知识点已创建')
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
      title={node ? '编辑知识点' : '新建知识点'}
      description="拆成能单独检验的小块，比“学完一本书”更可执行。"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="submit" form="knowledge-form" className="btn btn-primary" disabled={busy}>
            {busy ? '保存中…' : '保存'}
          </button>
        </>
      }
    >
      <form id="knowledge-form" className="stack" onSubmit={handleSubmit}>
        <label className="field">
          <span>标题</span>
          <input
            className="input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="例如：二叉树的三种遍历"
            maxLength={80}
            autoFocus
          />
        </label>

        <label className="field">
          <span>上级知识点（可选）</span>
          <select
            className="select"
            value={parentId}
            onChange={(event) => setParentId(event.target.value)}
          >
            <option value="">作为顶层知识点</option>
            {parentOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {'　'.repeat(option.depth)}
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>学习状态</legend>
          <div className="status-options">
            {STATUS_OPTIONS.map((option) => (
              <label key={option.value} className={`status-option${status === option.value ? ' is-active' : ''}`}>
                <input
                  type="radio"
                  name="knowledge-status"
                  value={option.value}
                  checked={status === option.value}
                  onChange={() => setStatus(option.value)}
                />
                <span>
                  <strong>{option.label}</strong>
                  <small>{option.hint}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="field">
          <span>一句话说明（可选）</span>
          <textarea
            className="textarea"
            rows={2}
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            placeholder="它是什么？解决什么问题？"
            maxLength={500}
          />
        </label>

        <label className="field">
          <span>学习目标（可选）</span>
          <textarea
            className="textarea"
            rows={2}
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            placeholder="能做到什么才算学会？例如：能手写前中后序遍历"
            maxLength={500}
          />
        </label>

        <label className="field">
          <span>标签（可选，用逗号分隔）</span>
          <input
            className="input"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="递归，遍历，高频"
            maxLength={120}
          />
        </label>

        <label className="field">
          <span>笔记（可选）</span>
          <textarea
            className="textarea"
            rows={4}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="用自己的话记录理解、例题与易错点"
            maxLength={5000}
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
