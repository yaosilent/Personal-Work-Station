import { useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { AlertTriangle, CheckCircle2, FileUp, Loader2, Sparkles } from 'lucide-react'
import { useToast } from '@/hooks/useToast'
import { Modal } from '@/components/ui/Modal'
import { listKnowledgeNodes } from '@/db/repositories/knowledge'
import { listSubjects } from '@/db/repositories/subjects'
import { listAllTasks } from '@/db/repositories/tasks'
import { loadAiConfig } from '@/services/ai/config'
import { suggestPlanFromText, type AiPlanResult } from '@/services/ai/plan-suggest'
import {
  importParsedPlan,
  MARKDOWN_SYNTAX_HELP,
  MARKDOWN_TEMPLATE,
  parseMarkdownPlan,
  resolveParsedTasks,
  type ImportPreviewContext,
  type ParsedPlan,
  type ResolvedTask,
} from '@/services/markdown-import'
import { formatDateLabel, todayKey } from '@/utils/date'

interface MarkdownImportDialogProps {
  open: boolean
  onClose: () => void
  onImported?: (result: { planId: string; created: number }) => void
}

interface PreviewRowProps {
  item: ResolvedTask
  selected: boolean
  title: string
  date: string
  onToggle: (checked: boolean) => void
  onTitleChange: (value: string) => void
  onDateChange: (value: string) => void
}

function PreviewRow({
  item,
  selected,
  title,
  date,
  onToggle,
  onTitleChange,
  onDateChange,
}: PreviewRowProps) {
  return (
    <li className={`import-row${item.duplicate ? ' is-duplicate' : ''}`}>
      <input
        type="checkbox"
        checked={selected}
        aria-label={`导入 ${item.task.title}`}
        onChange={(event) => onToggle(event.target.checked)}
      />
      <div className="import-main">
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input"
            value={title}
            aria-label="任务标题"
            onChange={(event) => onTitleChange(event.target.value)}
            style={{ minHeight: 36, flex: '1 1 180px' }}
          />
          <input
            className="input"
            type="date"
            aria-label="任务日期"
            value={date}
            onChange={(event) => onDateChange(event.target.value)}
            style={{ minHeight: 36, width: 150 }}
          />
        </div>
        <div className="task-meta">
          <span>{formatDateLabel(date || item.task.date, todayKey())}</span>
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
          {item.missingSubject && <span className="badge badge-blue">科目将新建</span>}
        </div>
        {item.knowledgeProblems.length > 0 && (
          <p className="field-hint">{item.knowledgeProblems.join('；')}</p>
        )}
      </div>
      {!item.duplicate && <CheckCircle2 size={16} className="muted" aria-hidden="true" />}
    </li>
  )
}

function rowKey(item: ResolvedTask): string {
  return `${item.task.date}|${item.subjectId ?? ''}|${item.task.title.trim()}`
}

function patchSelected(
  items: ResolvedTask[],
  selected: Set<string>,
  titles: Record<string, string>,
  dates: Record<string, string>,
): ResolvedTask[] {
  return items
    .filter((item) => selected.has(item.task.tempId))
    .map((item) => {
      const tempId = item.task.tempId
      return {
        ...item,
        task: {
          ...item.task,
          title: (titles[tempId] ?? item.task.title).trim(),
          date: dates[tempId] || item.task.date,
        },
      }
    })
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
  const [dates, setDates] = useState<Record<string, string>>({})

  // AI 建议与确定性解析并排展示；两者都只进入预览，不确认不写库。
  const [aiPlan, setAiPlan] = useState<ParsedPlan | null>(null)
  const [aiResolved, setAiResolved] = useState<ResolvedTask[]>([])
  const [aiSelected, setAiSelected] = useState<Set<string>>(new Set())
  const [aiTitles, setAiTitles] = useState<Record<string, string>>({})
  const [aiDates, setAiDates] = useState<Record<string, string>>({})
  const [aiMeta, setAiMeta] = useState<{ isMock: boolean; model: string } | null>(null)
  const [aiFallback, setAiFallback] = useState<string | null>(null)

  const [createMissingSubjects, setCreateMissingSubjects] = useState(true)
  const [busy, setBusy] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [step, setStep] = useState<'edit' | 'preview'>('edit')

  const selectedCount = selected.size + aiSelected.size
  const duplicates = useMemo(
    () => resolved.filter((item) => item.duplicate).length,
    [resolved],
  )

  const resetPreview = () => {
    setStep('edit')
    setParsed(null)
    setResolved([])
    setSelected(new Set())
    setTitles({})
    setDates({})
    setAiPlan(null)
    setAiResolved([])
    setAiSelected(new Set())
    setAiTitles({})
    setAiDates({})
    setAiMeta(null)
    setAiFallback(null)
  }

  const loadContext = async (): Promise<ImportPreviewContext> => {
    const [tasks, subjects, knowledgeNodes] = await Promise.all([
      listAllTasks(),
      listSubjects(),
      listKnowledgeNodes(),
    ])
    return {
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
    }
  }

  const applyDeterministicPreview = (nextParsed: ParsedPlan, nextResolved: ResolvedTask[]) => {
    setParsed(nextParsed)
    setResolved(nextResolved)
    setSelected(
      new Set(nextResolved.filter((item) => !item.duplicate).map((item) => item.task.tempId)),
    )
    setTitles(Object.fromEntries(nextResolved.map((item) => [item.task.tempId, item.task.title])))
    setDates(Object.fromEntries(nextResolved.map((item) => [item.task.tempId, item.task.date])))
    setStep('preview')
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
      const nextResolved = resolveParsedTasks(nextParsed, await loadContext())
      resetPreview()
      applyDeterministicPreview(nextParsed, nextResolved)
    } catch {
      toast('解析失败，请检查文件内容', { tone: 'error' })
    } finally {
      setParsing(false)
    }
  }

  const handleAiParse = async () => {
    if (parsing) return
    if (!raw.trim()) {
      toast('先粘贴或选择一个 Markdown 文件', { tone: 'error' })
      return
    }
    setParsing(true)
    try {
      const nextParsed = parseMarkdownPlan(raw, { sourceName })
      const context = await loadContext()
      const deterministicResolved = resolveParsedTasks(nextParsed, context)
      resetPreview()

      let result: AiPlanResult
      try {
        const config = await loadAiConfig()
        result = await suggestPlanFromText(raw, {
          config,
          today: todayKey(),
          sourceName,
        })
      } catch (error) {
        result = {
          fallbackUsed: true,
          reason: error instanceof Error ? error.message : 'AI 解析失败',
        }
      }

      if (result.fallbackUsed) {
        applyDeterministicPreview(nextParsed, deterministicResolved)
        setAiFallback(`AI 解析失败（${result.reason}），已回退确定性解析`)
        toast('AI 不可用，已回退确定性解析', { tone: 'error' })
        return
      }

      // 与确定性结果的重复项默认不选中，避免同一任务被导入两次。
      const deterministicKeys = new Set(deterministicResolved.map(rowKey))
      const nextAiResolved = resolveParsedTasks(result.plan, context).map((item) =>
        deterministicKeys.has(rowKey(item)) ? { ...item, duplicate: true } : item,
      )

      setParsed(nextParsed)
      setResolved(deterministicResolved)
      setSelected(new Set())
      setTitles(
        Object.fromEntries(deterministicResolved.map((item) => [item.task.tempId, item.task.title])),
      )
      setDates(
        Object.fromEntries(deterministicResolved.map((item) => [item.task.tempId, item.task.date])),
      )

      setAiPlan(result.plan)
      setAiResolved(nextAiResolved)
      setAiSelected(
        new Set(nextAiResolved.filter((item) => !item.duplicate).map((item) => item.task.tempId)),
      )
      setAiTitles(
        Object.fromEntries(nextAiResolved.map((item) => [item.task.tempId, item.task.title])),
      )
      setAiDates(
        Object.fromEntries(nextAiResolved.map((item) => [item.task.tempId, item.task.date])),
      )
      setAiMeta({ isMock: result.suggestion.isMock, model: result.suggestion.model })
      setStep('preview')
      toast(`AI 已给出 ${result.drafts.length} 条建议，请逐条确认`)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'AI 解析失败，请重试', { tone: 'error' })
    } finally {
      setParsing(false)
    }
  }

  const handleImport = async () => {
    const pickedDeterministic = patchSelected(resolved, selected, titles, dates)
    const pickedAi = aiPlan ? patchSelected(aiResolved, aiSelected, aiTitles, aiDates) : []
    if (pickedDeterministic.length === 0 && pickedAi.length === 0) {
      toast('至少选择一条任务', { tone: 'error' })
      return
    }
    const invalid = [...pickedDeterministic, ...pickedAi].find((item) => !item.task.title)
    if (invalid) {
      toast('任务标题不能为空', { tone: 'error' })
      return
    }

    setBusy(true)
    try {
      let created = 0
      const createdSubjects: string[] = []
      let planId = ''

      if (pickedDeterministic.length > 0 && parsed) {
        const result = await importParsedPlan(parsed, pickedDeterministic, { createMissingSubjects })
        created += result.created
        createdSubjects.push(...result.createdSubjects)
        planId = result.planId
      }
      if (pickedAi.length > 0 && aiPlan && pickedAi.some((item) => !item.duplicate)) {
        const result = await importParsedPlan(aiPlan, pickedAi, { createMissingSubjects })
        created += result.created
        createdSubjects.push(...result.createdSubjects)
        planId = planId || result.planId
      }

      if (created === 0) {
        toast('所选任务均已存在，没有新增内容', { tone: 'error' })
        return
      }
      const extra = createdSubjects.length ? `，新建科目：${createdSubjects.join('、')}` : ''
      toast(`已导入 ${created} 条任务${extra}`)
      onImported?.({ planId, created })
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

  const toggleSelected = (
    setter: Dispatch<SetStateAction<Set<string>>>,
    tempId: string,
    checked: boolean,
  ) => {
    setter((previous) => {
      const next = new Set(previous)
      if (checked) next.add(tempId)
      else next.delete(tempId)
      return next
    })
  }

  return (
    <Modal
      open={open}
      title="导入 Markdown 计划"
      description="确定性解析，AI 可选；确认预览后才会写入本地。AI 结果默认不写库。"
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
              className="btn btn-ghost"
              onClick={() => void handleAiParse()}
              disabled={parsing}
            >
              {parsing && <Loader2 className="spin" size={16} aria-hidden="true" />}
              <Sparkles size={16} aria-hidden="true" />
              AI 解析并预览
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleParse()}
              disabled={parsing}
            >
              {parsing && <Loader2 className="spin" size={16} aria-hidden="true" />}
              {parsing ? '解析中…' : '确定性解析'}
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
            <span className="field-hint">AI 解析上限 8000 字；超长或失败会自动回退确定性解析。</span>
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
            <span className="badge badge-green">{selectedCount} 条已选中</span>
            {duplicates > 0 && <span className="badge badge-amber">{duplicates} 条可能重复</span>}
            {aiMeta && (
              <span className="badge badge-blue">
                {aiMeta.isMock ? 'Mock AI 建议' : `AI 建议 · ${aiMeta.model}`}
              </span>
            )}
            <label className="check push">
              <input
                type="checkbox"
                checked={createMissingSubjects}
                onChange={(event) => setCreateMissingSubjects(event.target.checked)}
              />
              自动新建不存在的科目
            </label>
          </div>

          {aiFallback && (
            <div className="banner" role="status">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{aiFallback}</span>
            </div>
          )}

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

          <div className={aiPlan ? 'ai-preview-grid' : undefined}>
            {aiPlan && (
              <section className="ai-source" aria-label="AI 建议">
                <h3 className="card-title" style={{ fontSize: 14 }}>
                  AI 建议（需人工确认）
                </h3>
                {aiResolved.length === 0 ? (
                  <p className="field-hint">AI 没有给出可导入的任务。</p>
                ) : (
                  <ul className="import-list">
                    {aiResolved.map((item) => {
                      const tempId = item.task.tempId
                      return (
                        <PreviewRow
                          key={tempId}
                          item={item}
                          selected={aiSelected.has(tempId)}
                          title={aiTitles[tempId] ?? item.task.title}
                          date={aiDates[tempId] ?? item.task.date}
                          onToggle={(checked) => toggleSelected(setAiSelected, tempId, checked)}
                          onTitleChange={(value) =>
                            setAiTitles((previous) => ({ ...previous, [tempId]: value }))
                          }
                          onDateChange={(value) =>
                            setAiDates((previous) => ({ ...previous, [tempId]: value }))
                          }
                        />
                      )
                    })}
                  </ul>
                )}
              </section>
            )}

            <section className="ai-source" aria-label="确定性解析">
              <h3 className="card-title" style={{ fontSize: 14 }}>
                确定性解析{aiPlan ? '（可补充勾选）' : ''}
              </h3>
              <ul className="import-list">
                {resolved.map((item) => {
                  const tempId = item.task.tempId
                  return (
                    <PreviewRow
                      key={tempId}
                      item={item}
                      selected={selected.has(tempId)}
                      title={titles[tempId] ?? item.task.title}
                      date={dates[tempId] ?? item.task.date}
                      onToggle={(checked) => toggleSelected(setSelected, tempId, checked)}
                      onTitleChange={(value) =>
                        setTitles((previous) => ({ ...previous, [tempId]: value }))
                      }
                      onDateChange={(value) =>
                        setDates((previous) => ({ ...previous, [tempId]: value }))
                      }
                    />
                  )
                })}
              </ul>
            </section>
          </div>

          <p className="field-hint">
            两列结果默认最多选中一列中的非重复项；同一任务同时勾选两列时，第二次会按已存在跳过。
          </p>
        </div>
      )}
    </Modal>
  )
}