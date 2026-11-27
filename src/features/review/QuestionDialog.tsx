import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import {
  createQuestion,
  ERROR_TYPE_META,
  updateQuestion,
} from '@/db/repositories/questions'
import { listKnowledgeNodes } from '@/db/repositories/knowledge'
import { listSubjects } from '@/db/repositories/subjects'
import { formatZodError, questionDraftSchema, type QuestionDraft } from '@/db/validation'
import { addDaysKey, todayKey } from '@/utils/date'
import type { ErrorType, KnowledgeNode, Question, Subject } from '@/types/domain'

const EMPTY_SUBJECTS: Subject[] = []
const EMPTY_NODES: KnowledgeNode[] = []

interface QuestionDialogProps {
  open: boolean
  question?: Question | null
  /** 从今日条目进入时预填科目、知识点与来源；不改变保存校验。 */
  defaults?: {
    subjectId?: string | null
    knowledgeIds?: string[]
    source?: string
  }
  onClose: () => void
  onSaved?: (question: Question) => void
}

const ERROR_TYPES = Object.keys(ERROR_TYPE_META) as ErrorType[]

export function QuestionDialog({ open, question, defaults, onClose, onSaved }: QuestionDialogProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const subjects = useLiveQuery(() => listSubjects(), []) ?? EMPTY_SUBJECTS
  const nodes = useLiveQuery(() => listKnowledgeNodes(), []) ?? EMPTY_NODES

  // 父组件用 key 控制重挂载，避免在 effect 中同步外部 props。
  const [subjectId, setSubjectId] = useState(
    () => question?.subjectId ?? defaults?.subjectId ?? '',
  )
  const [knowledgeIds, setKnowledgeIds] = useState<string[]>(
    () => question?.knowledgeIds ?? defaults?.knowledgeIds ?? [],
  )
  const [content, setContent] = useState(() => question?.content ?? '')
  const [userAnswer, setUserAnswer] = useState(() => question?.userAnswer ?? '')
  const [correctAnswer, setCorrectAnswer] = useState(() => question?.correctAnswer ?? '')
  const [explanation, setExplanation] = useState(() => question?.explanation ?? '')
  const [errorType, setErrorType] = useState<ErrorType>(() => question?.errorType ?? 'concept')
  const [source, setSource] = useState(() => question?.source ?? defaults?.source ?? '')
  const [dueDate, setDueDate] = useState(() => addDaysKey(todayKey(), 1))
  const [error, setError] = useState<string | null>(null)

  const filteredNodes = useMemo(
    () => nodes.filter((node) => !subjectId || node.subjectId === subjectId),
    [nodes, subjectId],
  )

  const toggleKnowledge = (id: string) => {
    setKnowledgeIds((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    )
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const draft: QuestionDraft = {
      subjectId: subjectId || null,
      knowledgeIds,
      content,
      userAnswer,
      correctAnswer,
      explanation,
      errorType,
      source,
      dueDate,
    }
    const parsed = questionDraftSchema.safeParse(draft)
    if (!parsed.success) {
      setError(formatZodError(parsed.error))
      return
    }
    setError(null)
    await run(async () => {
      try {
        const saved = question
          ? await updateQuestion(question.id, parsed.data)
          : await createQuestion(parsed.data)
        toast(question ? '错题已更新' : '错题已记录，已加入复习队列')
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
      title={question ? '编辑错题' : '记录错题'}
      description="题目与每次作答分开保存；错题会自动进入第二天的复习队列。"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="submit" form="question-form" className="btn btn-primary" disabled={busy}>
            {busy ? '保存中…' : '保存'}
          </button>
        </>
      }
    >
      <form id="question-form" className="stack" onSubmit={handleSubmit}>
        <div className="form-grid">
          <label className="field">
            <span>科目（可选）</span>
            <select
              className="select"
              value={subjectId}
              onChange={(event) => {
                setSubjectId(event.target.value)
                setKnowledgeIds([])
              }}
            >
              <option value="">不指定科目</option>
              {subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>错误类型</span>
            <select
              className="select"
              value={errorType}
              onChange={(event) => setErrorType(event.target.value as ErrorType)}
            >
              {ERROR_TYPES.map((type) => (
                <option key={type} value={type}>
                  {ERROR_TYPE_META[type].label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="field">
          <span>题目 / 错题内容</span>
          <textarea
            className="textarea"
            rows={4}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder="例如：写出二叉树后序遍历的访问顺序，并说明递归终止条件。"
            maxLength={5000}
            autoFocus
          />
        </label>

        <div className="form-grid">
          <label className="field">
            <span>我的答案</span>
            <textarea
              className="textarea"
              rows={3}
              value={userAnswer}
              onChange={(event) => setUserAnswer(event.target.value)}
              placeholder="当时是怎么答的？"
              maxLength={5000}
            />
          </label>
          <label className="field">
            <span>正确答案 / 要点</span>
            <textarea
              className="textarea"
              rows={3}
              value={correctAnswer}
              onChange={(event) => setCorrectAnswer(event.target.value)}
              placeholder="正确结论与关键步骤"
              maxLength={5000}
            />
          </label>
        </div>

        <label className="field">
          <span>错因说明（可选）</span>
          <textarea
            className="textarea"
            rows={2}
            value={explanation}
            onChange={(event) => setExplanation(event.target.value)}
            placeholder="为什么错？下次提醒自己注意什么？"
            maxLength={5000}
          />
        </label>

        {filteredNodes.length > 0 && (
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
              关联知识点（可选）
            </legend>
            <div className="check-grid">
              {filteredNodes.map((node) => (
                <label key={node.id} className="check">
                  <input
                    type="checkbox"
                    checked={knowledgeIds.includes(node.id)}
                    onChange={() => toggleKnowledge(node.id)}
                  />
                  <span>{node.title}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <div className="form-grid">
          <label className="field">
            <span>来源（可选）</span>
            <input
              className="input"
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder="例如：王道 3.2 选择题 5"
              maxLength={200}
            />
          </label>
          <label className="field">
            <span>下次复习日期</span>
            <input
              className="input"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </label>
        </div>

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
