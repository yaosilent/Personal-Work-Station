import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { listKnowledgeNodes } from '@/db/repositories/knowledge'
import { listSubjects } from '@/db/repositories/subjects'
import { createTask, updateTaskFromDraft } from '@/db/repositories/tasks'
import { formatZodError, type TaskDraft } from '@/db/validation'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import type { ISODate, KnowledgeNode, Subject, Task, TaskPriority } from '@/types/domain'

const EMPTY_SUBJECTS: Subject[] = []
const EMPTY_NODES: KnowledgeNode[] = []

interface TaskComposerProps {
  open: boolean
  task?: Task | null
  defaultDate: ISODate
  onClose: () => void
  onSaved?: () => void
}

interface FormState {
  title: string
  description: string
  subjectId: string
  date: string
  startTime: string
  estimatedMinutes: string
  priority: TaskPriority
  knowledgeIds: string[]
}

function emptyForm(date: ISODate): FormState {
  return {
    title: '',
    description: '',
    subjectId: '',
    date,
    startTime: '',
    estimatedMinutes: '',
    priority: 'medium',
    knowledgeIds: [],
  }
}

function formFromTask(task: Task): FormState {
  return {
    title: task.title,
    description: task.description,
    subjectId: task.subjectId ?? '',
    date: task.date ?? '',
    startTime: task.startTime ?? '',
    estimatedMinutes: task.estimatedMinutes === null ? '' : String(task.estimatedMinutes),
    priority: task.priority,
    knowledgeIds: [...task.knowledgeIds],
  }
}

export function TaskComposer({ open, task, defaultDate, onClose, onSaved }: TaskComposerProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  // 父组件用 key 在打开/切换任务时重挂载，这里只在挂载时初始化一次。
  const [form, setForm] = useState<FormState>(() => (task ? formFromTask(task) : emptyForm(defaultDate)))
  const [error, setError] = useState('')

  const subjects = useLiveQuery(() => listSubjects(), []) ?? EMPTY_SUBJECTS
  const nodes = useLiveQuery(() => listKnowledgeNodes(), []) ?? EMPTY_NODES

  const nodeOptions = useMemo(() => {
    const subjectName = new Map(subjects.map((subject) => [subject.id, subject.name]))
    return [...nodes]
      .sort((a, b) => {
        const left = subjectName.get(a.subjectId) ?? ''
        const right = subjectName.get(b.subjectId) ?? ''
        return left.localeCompare(right, 'zh-CN') || a.title.localeCompare(b.title, 'zh-CN')
      })
      .map((node) => ({ node, subjectName: subjectName.get(node.subjectId) ?? '未分类' }))
  }, [nodes, subjects])

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }))
  }

  const toggleKnowledge = (id: string) => {
    setForm((previous) => ({
      ...previous,
      knowledgeIds: previous.knowledgeIds.includes(id)
        ? previous.knowledgeIds.filter((item) => item !== id)
        : [...previous.knowledgeIds, id],
    }))
  }

  const handleSubmit = async () => {
    const draft: TaskDraft = {
      title: form.title,
      description: form.description,
      subjectId: form.subjectId || null,
      date: form.date || null,
      startTime: form.startTime || null,
      estimatedMinutes: form.estimatedMinutes === '' ? null : Number(form.estimatedMinutes),
      priority: form.priority,
      knowledgeIds: form.knowledgeIds,
    }
    await run(async () => {
      try {
        if (task) {
          await updateTaskFromDraft(task.id, draft)
          toast('任务已更新')
        } else {
          await createTask(draft)
          toast('任务已创建')
        }
        onSaved?.()
        onClose()
      } catch (caught) {
        setError(formatZodError(caught))
      }
    })
  }

  return (
    <Modal
      open={open}
      title={task ? '编辑任务' : '新建任务'}
      description="完成状态只代表计划执行情况，不等同于知识掌握。"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSubmit} disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {task ? '保存修改' : '创建任务'}
          </button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit()
        }}
      >
        <div className="field">
          <label className="field-label" htmlFor="task-title">
            任务标题
          </label>
          <input
            id="task-title"
            className="input"
            value={form.title}
            onChange={(event) => update('title', event.target.value)}
            placeholder="例如：复习二叉树遍历"
            maxLength={120}
            autoFocus
          />
        </div>

        <div className="form-grid">
          <div className="field">
            <label className="field-label" htmlFor="task-subject">
              科目
            </label>
            <select
              id="task-subject"
              className="select"
              value={form.subjectId}
              onChange={(event) => update('subjectId', event.target.value)}
            >
              <option value="">不指定科目</option>
              {subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="task-date">
              计划日期
            </label>
            <input
              id="task-date"
              className="input"
              type="date"
              value={form.date}
              onChange={(event) => update('date', event.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="task-start">
              开始时间
            </label>
            <input
              id="task-start"
              className="input"
              type="time"
              value={form.startTime}
              onChange={(event) => update('startTime', event.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="task-estimate">
              预计时长（分钟）
            </label>
            <input
              id="task-estimate"
              className="input"
              type="number"
              inputMode="numeric"
              min={1}
              max={1440}
              value={form.estimatedMinutes}
              onChange={(event) => update('estimatedMinutes', event.target.value)}
              placeholder="例如 45"
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="task-priority">
              优先级
            </label>
            <select
              id="task-priority"
              className="select"
              value={form.priority}
              onChange={(event) => update('priority', event.target.value as TaskPriority)}
            >
              <option value="high">高</option>
              <option value="medium">中</option>
              <option value="low">低</option>
            </select>
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="task-desc">
            描述（可选）
          </label>
          <textarea
            id="task-desc"
            className="textarea"
            value={form.description}
            onChange={(event) => update('description', event.target.value)}
            placeholder="写下完成标准、资料页码或注意事项"
            maxLength={2000}
          />
        </div>

        <div className="field">
          <span className="field-label">关联知识点</span>
          <p className="field-hint">可多选；用于把学习时间与具体知识单元对应起来。</p>
          <div
            style={{
              maxHeight: 200,
              overflowY: 'auto',
              padding: '4px 8px',
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--surface-soft)',
            }}
          >
            {nodeOptions.length === 0 && (
              <p className="field-hint" style={{ padding: 8 }}>
                还没有知识点，可先到“知识”页创建。
              </p>
            )}
            {nodeOptions.map(({ node, subjectName }) => (
              <label key={node.id} className="check">
                <input
                  type="checkbox"
                  checked={form.knowledgeIds.includes(node.id)}
                  onChange={() => toggleKnowledge(node.id)}
                />
                <span>
                  <span>{node.title}</span>{' '}
                  <span className="muted" style={{ fontSize: 12 }}>
                    {subjectName}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}

        {/* 让 Enter 在输入框内也能提交 */}
        <button type="submit" className="sr-only">
          提交
        </button>
      </form>
    </Modal>
  )
}
