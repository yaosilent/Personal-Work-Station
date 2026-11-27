import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileUp, Loader2 } from 'lucide-react'
import { useToast } from '@/components/ui/Toast'
import { Modal } from '@/components/ui/Modal'
import { listKnowledgeNodes } from '@/db/repositories/knowledge'
import { listSubjects } from '@/db/repositories/subjects'
import { listAllTasks } from '@/db/repositories/tasks'
import {
  importParsedPlan,
  MARKDOWN_SYNTAX_HELP,
  MARKDOWN_TEMPLATE,
  parseMarkdownPlan,
  resolveParsedTasks,
  type ParsedPlan,
  type ResolvedTask,
} from '@/services/markdown-import'
import { formatDateLabel, todayKey } from '@/utils/date'

interface MarkdownImportDialogProps {
  open: boolean
  onClose: () => void
  onImported?: (result: { planId: string; created: number }) => void
}

export function MarkdownImportDialog({ open, onClose, onImported }: MarkdownImportDialogProps) {
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [raw, setRaw] = useState('')
  const [sourceName, setSourceName] = useState('粘贴的 Markdown')
  const [parsed, setParsed] = useState<ParsedPlan | null>(null)
  const [resolved, setResolved] = useState<ResolvedTask[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [titles, setTitles] = useState<Record<string, string>>({})
  const [createMissingSubjects, setCreateMissingSubjects] = useState(true)
  const [busy, setBusy] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [step, setStep] = useState<'edit' | 'preview'>('edit')

  useEffect(() => {
    if (!open) return
    setStep('edit')
    setParsed(null)
    setResolved([])
    setSelected(new Set())
    setTitles({})
    setBusy(false)
    setParsing(false)
  }, [open])

  const selectedCount = selected.size
  const duplicates = useMemo(
    () => resolved.filter((item) => item.duplicate).length,
    [resolved],
  )

  const resetPreview = () => {
    setStep('edit')
    setParsed(null)
    setResolved([])
  }

  const handleParse = async () => {
    if (parsing) return
    if (!raw.trim()) {
      toast('先粘贴或选择一个 Markdown 文件', { tone: 'error' })
      return
    }
    setParsing(true)
    try {
      const nextParsed = parseMarkdownPlan(raw, { sourceName })
      const [tasks, subjects, knowledgeNodes] = await Promise.all([
        listAllTasks(),
        listSubjects(),
        listKnowledgeNodes(),
      ])
      const nextResolved = resolveParsedTasks(nextParsed, {
        existingTasks: tasks.map((task) => ({
          title: task.title,
          date: task.date,
          subjectId: task.subjectId,
        })),
        subjects: subjects.map((subject) => ({ id: subject.id, name: subject.name })),
        knowledgeNodes: knowledgeNodes.map((node) => ({
          id: node.id,
          subjectId: node.subjectId,
          title: node.title,
        })),
      })
      setParsed(nextParsed)
      setResolved(nextResolved)
      setSelected(
        new Set(nextResolved.filter((item) => !item.duplicate).map((item) => item.task.tempId)),
      )
      setTitles(
        Object.fromEntries(nextResolved.map((item) => [item.task.tempId, item.task.title])),
      )
      setStep('preview')
    } catch {
      toast('解析失败，请检查文件内容', { tone: 'error' })
    } finally {
      setParsing(false)
    }
  }

  const handleImport = async () => {
    if (!parsed) return
    const picked = resolved.filter((item) => selected.has(item.task.tempId))
    if (picked.length === 0) {
      toast('至少选择一条任务', { tone: 'error' })
      return
    }
    setBusy(true)
    try {
      const patched: ResolvedTask[] = picked.map((item) => ({
        ...item,
        task: { ...item.task, title: (titles[item.task.tempId] ?? item.task.title).trim() },
      }))
      const invalid = patched.find((item) => !item.task.title)
      if (invalid) throw new Error('任务标题不能为空')
      const result = await importParsedPlan(parsed, patched, { createMissingSubjects })
      const extra = result.createdSubjects.length
        ? `，新建科目：${result.createdSubjects.join('、')}`
        : ''
      toast(`已导入 ${result.created} 条任务${extra}`)
      onImported?.({ planId: result.planId, created: result.created })
      setRaw('')
      onClose()
    } catch (error) {
      toast(error instanceof Error ? error.message : '导入失败', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    if (!/\.(md|markdown|txt)$/i.test(file.name)) {
      toast('请选择 .md / .markdown / .txt 文件', { tone: 'error' })
      return
    }
    const text = await file.text()
    setRaw(text)
    setSourceName(file.name)
    resetPreview()
  }

  return (
    <Modal
      open={open}
      title="导入 Markdown 计划"
      description="确定性解析，不调用 AI。确认预览后才会写入本地。"
      onClose={() => {
        if (busy) return
        onClose()
      }}
      footer={
        step === 'edit' ? (
          <>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleParse()}
              disabled={parsing}
            >
              {parsing && <Loader2 className="spin" size={16} aria-hidden="true" />}
              {parsing ? '解析中…' : '解析并预览'}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setStep('edit')} disabled={busy}>
              返回修改
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleImport()}
              disabled={busy || selectedCount === 0}
            >
              {busy && <Loader2 className="spin" size={16} aria-hidden="true" />}
              导入 {selectedCount} 条任务
            </button>
          </>
        )
      }
    >
      {step === 'edit' ? (
        <div className="stack" style={{ gap: 14 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => fileRef.current?.click()}>
              <FileUp size={16} aria-hidden="true" />
              选择 .md 文件
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setRaw(MARKDOWN_TEMPLATE)
                setSourceName('示例模板')
                resetPreview()
              }}
            >
              填入示例
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".md,.markdown,.txt,text/markdown,text/plain"
              hidden
              onChange={(event) => {
                void handleFile(event.target.files?.[0])
                event.target.value = ''
              }}
            />
            <span className="field-hint push">来源：{sourceName}</span>
          </div>

          <div className="field">
            <label className="label" htmlFor="md-input">
              Markdown 内容
            </label>
            <textarea
              id="md-input"
              className="textarea"
              rows={12}
              spellCheck={false}
              value={raw}
              onChange={(event) => {
                setRaw(event.target.value)
              }}
              placeholder={MARKDOWN_TEMPLATE}
            />
          </div>

          <details className="syntax-help">
            <summary>支持的语法</summary>
            <ul>
              {MARKDOWN_SYNTAX_HELP.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
        </div>
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <span className="badge badge-green">{resolved.length} 条解析结果</span>
            {duplicates > 0 && <span className="badge badge-amber">{duplicates} 条可能重复</span>}
            <label className="check push">
              <input
                type="checkbox"
                checked={createMissingSubjects}
                onChange={(event) => setCreateMissingSubjects(event.target.checked)}
              />
              自动新建不存在的科目
            </label>
          </div>

          {parsed && parsed.issues.length > 0 && (
            <div className="banner" role="status">
              <AlertTriangle size={16} aria-hidden="true" />
              <div>
                <strong>解析提示</strong>
                <ul style={{ margin: '6px 0 0 16px' }}>
                  {parsed.issues.slice(0, 8).map((issue) => (
                    <li key={`${issue.line}-${issue.message}`}>
                      第 {issue.line} 行：{issue.message}
                    </li>
                  ))}
                </ul>
                {parsed.issues.length > 8 && <p>还有 {parsed.issues.length - 8} 条提示。</p>}
              </div>
            </div>
          )}

          <ul className="import-list">
            {resolved.map((item) => {
              const tempId = item.task.tempId
              const isSelected = selected.has(tempId)
              return (
                <li key={tempId} className={`import-row${item.duplicate ? ' is-duplicate' : ''}`}>
                  <input
                    type="checkbox"
                    checked={isSelected}
                    aria-label={`导入 ${item.task.title}`}
                    onChange={(event) => {
                      setSelected((previous) => {
                        const next = new Set(previous)
                        if (event.target.checked) next.add(tempId)
                        else next.delete(tempId)
                        return next
                      })
                    }}
                  />
                  <div className="import-main">
                    <input
                      className="input"
                      value={titles[tempId] ?? item.task.title}
                      aria-label="任务标题"
                      onChange={(event) =>
                        setTitles((previous) => ({ ...previous, [tempId]: event.target.value }))
                      }
                      style={{ minHeight: 36 }}
                    />
                    <div className="task-meta">
                      <span>{formatDateLabel(item.task.date, todayKey())}</span>
                      <span>{item.subjectName ?? '未分科目'}</span>
                      {item.task.startTime && <span>{item.task.startTime}</span>}
                      {item.task.estimatedMinutes && <span>{item.task.estimatedMinutes} 分钟</span>}
                      {item.task.knowledgeTitles.length > 0 && (
                        <span>知识点：{item.task.knowledgeTitles.join('、')}</span>
                      )}
                      {item.duplicate && (
                        <span className="badge badge-amber">
                          <AlertTriangle size={12} aria-hidden="true" />
                          已存在，默认不导入
                        </span>
                      )}
                      {item.missingSubject && (
                        <span className="badge badge-blue">科目将新建</span>
                      )}
                    </div>
                    {item.knowledgeProblems.length > 0 && (
                      <p className="field-hint">{item.knowledgeProblems.join('；')}</p>
                    )}
                  </div>
                  {!item.duplicate && <CheckCircle2 size={16} className="muted" aria-hidden="true" />}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Modal>
  )
}
