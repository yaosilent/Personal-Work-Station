import { useMemo, useState } from 'react'
import { FileUp, Loader2, Sparkles, Upload } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import { importOutline } from '@/db/repositories/knowledge'
import { loadAiConfig } from '@/services/ai/config'
import { locateOutlinePoints } from '@/services/ai/outline-locate'
import {
  normalizeOutlineTitle,
  parseOutline,
  type OutlineLevel,
} from '@/domain/outline'
import type { KnowledgeNode } from '@/types/domain'

interface OutlineImportDialogProps {
  open: boolean
  subjectId: string
  subjectName: string
  nodes: KnowledgeNode[]
  onClose: () => void
  onImported: () => void
}

interface OutlineRow {
  key: string
  title: string
  level: OutlineLevel
  chapterKey: string | null
  selected: boolean
  source: 'text' | 'ai'
  reason: string
  line: number
}

const PLACEHOLDER = `# 第一章 线性表
## 顺序表
## 链表

# 第二章 树
## 二叉树
## 二叉搜索树`

export function OutlineImportDialog({
  open,
  subjectId,
  subjectName,
  nodes,
  onClose,
  onImported,
}: OutlineImportDialogProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const { busy: aiBusy, run: runAi } = useAsyncAction()
  const [text, setText] = useState('')
  const [rows, setRows] = useState<OutlineRow[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [aiNote, setAiNote] = useState<string | null>(null)
  const [aiMeta, setAiMeta] = useState<{ isMock: boolean; model: string } | null>(null)

  const existingChapters = useMemo(
    () =>
      new Set(
        nodes.filter((node) => node.level === 'chapter').map((node) => normalizeOutlineTitle(node.title)),
      ),
    [nodes],
  )
  const existingSections = useMemo(() => {
    const titleById = new Map(nodes.map((node) => [node.id, node.title]))
    const map = new Map<string, Set<string>>()
    for (const node of nodes) {
      if (node.level !== 'section' || !node.parentId) continue
      const parentTitle = titleById.get(node.parentId)
      if (!parentTitle) continue
      const key = normalizeOutlineTitle(parentTitle)
      const set = map.get(key) ?? new Set<string>()
      set.add(normalizeOutlineTitle(node.title))
      map.set(key, set)
    }
    return map
  }, [nodes])

  const chapterTitleOf = (row: OutlineRow) =>
    rows.find((item) => item.key === row.chapterKey)?.title ?? ''
  const isExisting = (row: OutlineRow) => {
    const title = normalizeOutlineTitle(row.title)
    if (!title) return false
    if (row.level === 'chapter') return existingChapters.has(title)
    return existingSections.get(normalizeOutlineTitle(chapterTitleOf(row)))?.has(title) ?? false
  }

  const selectedCount = rows.filter((row) => row.selected && row.title.trim()).length
  const draftChapters = rows.filter((row) => row.level === 'chapter')

  const handleParse = () => {
    setError(null)
    setAiMeta(null)
    setAiNote(null)
    const result = parseOutline(text)
    if (result.nodes.length === 0) {
      setRows([])
      setWarnings(result.warnings)
      setError('没有解析到可用的条目；请检查是否使用标题或缩进。')
      return
    }
    const parsedRows: OutlineRow[] = result.nodes.map((node) => {
      const chapterTitle = node.level === 'chapter'
        ? node.title
        : (result.nodes.find((item) => item.key === node.chapterKey)?.title ?? '')
      const exists =
        node.level === 'chapter'
          ? existingChapters.has(normalizeOutlineTitle(node.title))
          : (existingSections.get(normalizeOutlineTitle(chapterTitle))?.has(
              normalizeOutlineTitle(node.title),
            ) ?? false)
      return {
        key: node.key,
        title: node.title,
        level: node.level,
        chapterKey: node.chapterKey,
        selected: !exists,
        source: 'text',
        reason: '',
        line: node.line,
      }
    })
    setRows(parsedRows)
    setWarnings(result.warnings)
  }

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 200_000) {
      setError('文件超过 200 KB，请先精简大纲。')
      return
    }
    try {
      setText(await file.text())
      setError(null)
    } catch {
      setError('读取文件失败，请改用粘贴文本。')
    }
  }

  const patchRow = (key: string, patch: Partial<OutlineRow>) => {
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row
        const next = { ...row, ...patch }
        if (patch.level === 'chapter') next.chapterKey = null
        if (patch.level === 'section' && !next.chapterKey) {
          next.chapterKey = current.find((item) => item.level === 'chapter')?.key ?? null
        }
        return next
      }),
    )
  }

  const toggleRow = (key: string) => {
    setRows((current) => {
      const target = current.find((row) => row.key === key)
      if (!target) return current
      const nextSelected = !target.selected
      return current.map((row) => {
        if (row.key === key) return { ...row, selected: nextSelected }
        // 勾选小章节时自动勾上父级大章节；取消大章节时连带取消其小章节。
        if (target.level === 'chapter') {
          if (row.level === 'section' && row.chapterKey === target.key && !nextSelected) {
            return { ...row, selected: false }
          }
        }
        if (target.level === 'section' && nextSelected && row.key === target.chapterKey) {
          return { ...row, selected: true }
        }
        return row
      })
    })
  }

  const handleAiLocate = () =>
    runAi(async () => {
      setError(null)
      setAiNote(null)
      try {
        const titles = rows
          .filter((row) => row.selected && row.title.trim())
          .map((row) => row.title.trim())
        if (titles.length === 0) throw new Error('先解析并选择要定位的条目')
        const config = await loadAiConfig()
        const result = await locateOutlinePoints(
          {
            subjectName,
            chapters: nodes.filter((node) => node.level === 'chapter').map((node) => node.title),
            titles,
          },
          { config },
        )
        setRows((current) => {
          const next = [...current]
          for (const placement of result.placements) {
            const index = next.findIndex((row) => row.title.trim() === placement.title)
            if (index < 0) continue
            if (!placement.chapterTitle) {
              next[index] = {
                ...next[index],
                level: 'chapter',
                chapterKey: null,
                source: 'ai',
                reason: placement.reason,
              }
              continue
            }
            const chapterTitle = placement.chapterTitle
            let chapterRow = next.find(
              (row) =>
                row.level === 'chapter' &&
                normalizeOutlineTitle(row.title) === normalizeOutlineTitle(chapterTitle),
            )
            if (!chapterRow) {
              chapterRow = {
                key: `ai-chapter-${next.length + 1}`,
                title: chapterTitle,
                level: 'chapter',
                chapterKey: null,
                selected: true,
                source: 'ai',
                reason: 'AI 定位到已有大章节',
                line: 0,
              }
              next.push(chapterRow)
            }
            chapterRow.selected = true
            next[index] = {
              ...next[index],
              level: 'section',
              chapterKey: chapterRow.key,
              source: 'ai',
              reason: placement.reason,
            }
          }
          return next
        })
        setAiMeta({ isMock: result.suggestion.isMock, model: result.suggestion.model })
        setAiNote('AI 只给了定位草稿，下面的层级与归属仍需你确认后才会写入。')
      } catch (cause) {
        setAiMeta(null)
        setAiNote(cause instanceof Error ? cause.message : 'AI 定位失败，已保留手动草稿')
      }
    })

  const handleImport = () =>
    run(async () => {
      setError(null)
      const chapters = rows.filter(
        (row) => row.selected && row.level === 'chapter' && row.title.trim(),
      )
      if (chapters.length === 0) {
        setError('至少选择一条大章节；只选小章节时请先给它指定上级。')
        return
      }
      const plan = chapters.map((chapter) => ({
        title: chapter.title.trim(),
        sections: rows
          .filter(
            (row) =>
              row.selected &&
              row.level === 'section' &&
              row.chapterKey === chapter.key &&
              row.title.trim(),
          )
          .map((row) => row.title.trim()),
      }))
      try {
        const result = await importOutline(subjectId, plan)
        toast(
          `已导入：新增大章节 ${result.chaptersCreated}、小章节 ${result.sectionsCreated}；同名复用 ${result.reused}`,
        )
        onImported()
        onClose()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '导入失败，未写入任何数据')
      }
    })

  return (
    <Modal
      open={open}
      title="导入大纲"
      description={`导入到「${subjectName}」。解析结果只是草稿：可改标题与层级，确认后才会写入。`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleImport()}
            disabled={busy || selectedCount === 0}
          >
            {busy ? '导入中…' : `确认导入 ${selectedCount} 条`}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        <label className="field">
          <span>Markdown 或纯文本</span>
          <textarea
            className="textarea"
            rows={7}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={PLACEHOLDER}
            maxLength={50_000}
          />
        </label>

        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
            <FileUp aria-hidden="true" />
            选择文件
            <input
              type="file"
              accept=".md,.markdown,.txt,text/plain,text/markdown"
              style={{ display: 'none' }}
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
          </label>
          <button type="button" className="btn btn-sm btn-ghost" onClick={handleParse} disabled={!text.trim()}>
            <Upload aria-hidden="true" />
            解析预览
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => void handleAiLocate()}
            disabled={aiBusy || rows.length === 0}
          >
            {aiBusy && <Loader2 className="spin" size={15} aria-hidden="true" />}
            <Sparkles aria-hidden="true" />
            {aiBusy ? '定位中…' : 'AI 按大纲定位'}
          </button>
          {aiMeta && (
            <span className="badge badge-blue">
              {aiMeta.isMock ? 'Mock AI 建议' : `AI 建议 · ${aiMeta.model}`}
            </span>
          )}
        </div>

        {warnings.length > 0 && (
          <div className="banner" role="note">
            <div>
              {warnings.slice(0, 5).map((warning) => (
                <p key={warning} style={{ margin: '2px 0' }}>
                  {warning}
                </p>
              ))}
              {warnings.length > 5 && <p style={{ margin: '2px 0' }}>还有 {warnings.length - 5} 条提示…</p>}
            </div>
          </div>
        )}

        {aiNote && (
          <div className="banner" role="note">
            <Sparkles size={16} aria-hidden="true" />
            <span>{aiNote}</span>
          </div>
        )}

        {error && (
          <div className="banner" role="alert">
            {error}
          </div>
        )}

        {rows.length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <p className="field-hint">
              勾选要导入的条目；层级可改。同名节点会显示「已存在」并默认不勾选，导入时会复用而不是重复创建。
            </p>
            {rows.map((row) => {
              const parentTitle = chapterTitleOf(row)
              return (
                <div key={row.key} className="outline-row">
                  <label className="outline-check">
                    <input type="checkbox" checked={row.selected} onChange={() => toggleRow(row.key)} />
                  </label>
                  <select
                    className="select outline-level"
                    value={row.level}
                    onChange={(event) =>
                      patchRow(row.key, { level: event.target.value as OutlineLevel })
                    }
                    aria-label="层级"
                  >
                    <option value="chapter">大章节</option>
                    <option value="section">小章节</option>
                  </select>
                  <input
                    className="input outline-title"
                    value={row.title}
                    onChange={(event) => patchRow(row.key, { title: event.target.value })}
                    maxLength={120}
                    aria-label="标题"
                  />
                  {row.level === 'section' && (
                    <select
                      className="select outline-parent"
                      value={row.chapterKey ?? ''}
                      onChange={(event) => patchRow(row.key, { chapterKey: event.target.value })}
                      aria-label="所属大章节"
                    >
                      <option value="">选择大章节…</option>
                      {draftChapters
                        .filter((chapter) => chapter.key !== row.key)
                        .map((chapter) => (
                          <option key={chapter.key} value={chapter.key}>
                            {chapter.title || '未命名'}
                          </option>
                        ))}
                    </select>
                  )}
                  {isExisting(row) && <span className="badge badge-neutral">已存在</span>}
                  {row.source === 'ai' && <span className="badge badge-blue">AI 建议</span>}
                  {row.reason && <span className="field-hint outline-reason">{row.reason}</span>}
                  {parentTitle && <span className="sr-only">上级：{parentTitle}</span>}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </Modal>
  )
}