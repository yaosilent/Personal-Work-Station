import { useState } from 'react'
import { AlertTriangle, GitMerge, Loader2 } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import { readStudyBoxFile } from '@/services/studybox'
import {
  applyMerge,
  buildMergePreview,
  type ConflictChoice,
  type MergePreview,
} from '@/services/sync'

interface SyncMergeDialogProps {
  open: boolean
  onClose: () => void
  onMerged?: () => void
}

export function SyncMergeDialog({ open, onClose, onMerged }: SyncMergeDialogProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<MergePreview | null>(null)
  const [choices, setChoices] = useState<Record<string, ConflictChoice>>({})
  const [loading, setLoading] = useState(false)

  const reset = () => {
    setFile(null)
    setPreview(null)
    setChoices({})
    setLoading(false)
  }

  const chooseFile = async (picked: File | undefined) => {
    if (!picked) return
    setFile(picked)
    setPreview(null)
    setChoices({})
    setLoading(true)
    try {
      const bundle = await readStudyBoxFile(picked)
      const next = await buildMergePreview(bundle)
      setPreview(next)
      setChoices(
        Object.fromEntries(
          next.conflicts.map((conflict) => [`${conflict.entity}:${conflict.id}`, 'skip']),
        ),
      )
      if (next.alreadyMerged) toast('这个包之前合并过；重复应用仍会按冲突规则处理')
    } catch (error) {
      toast(error instanceof Error ? error.message : '读取合并包失败', { tone: 'error' })
    } finally {
      setLoading(false)
    }
  }

  const setAll = (choice: ConflictChoice) => {
    if (!preview) return
    setChoices(
      Object.fromEntries(
        preview.conflicts.map((conflict) => [`${conflict.entity}:${conflict.id}`, choice]),
      ),
    )
  }

  const handleApply = () =>
    run(async () => {
      if (!preview) return
      try {
        const result = await applyMerge(preview, choices)
        console.info(
          `[sync] 合并完成：路径=${preview.kind === 'incremental' ? '增量' : '完整对比'}，应用 ${result.added + result.deleted + result.appended + result.tookRemote} 条`,
        )
        const parts = [
          `新增 ${result.added}`,
          `删除 ${result.deleted}`,
          `追加 ${result.appended}`,
          `采用对方 ${result.tookRemote}`,
          `保留本机 ${result.keptLocal}`,
        ]
        toast(`合并完成：${parts.join(' · ')}`)
        reset()
        onMerged?.()
        onClose()
      } catch {
        toast('合并失败，本地数据未被改动', { tone: 'error' })
      }
    })

  const unresolved = preview
    ? preview.conflicts.filter(
        (conflict) => (choices[`${conflict.entity}:${conflict.id}`] ?? 'skip') === 'skip',
      ).length
    : 0

  return (
    <Modal
      open={open}
      title="导入合并"
      description="与另一台设备的合并包对比。删除优先；内容冲突默认跳过，不会静默覆盖。"
      onClose={() => {
        if (busy) return
        reset()
        onClose()
      }}
      footer={
        <>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              reset()
              onClose()
            }}
            disabled={busy}
          >
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleApply()}
            disabled={busy || !preview || loading}
          >
            {busy && <Loader2 size={16} className="spin" aria-hidden="true" />}
            应用合并
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <label className="btn btn-sm btn-ghost" style={{ cursor: 'pointer' }}>
            <GitMerge size={16} aria-hidden="true" />
            选择合并包
            <input
              type="file"
              accept=".studybox,application/zip"
              hidden
              onChange={(event) => {
                void chooseFile(event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </label>
          {file && <span className="field-hint push">{file.name}</span>}
        </div>

        {loading && (
          <p className="muted">
            <Loader2 size={16} className="spin" aria-hidden="true" /> 正在校验并对比…
          </p>
        )}

        {preview && (
          <>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <span className="badge badge-green">新增 {preview.adds.length}</span>
              <span className="badge badge-amber">删除 {preview.deletes.length}</span>
              <span className="badge badge-blue">冲突 {preview.conflicts.length}</span>
              <span className="badge badge-neutral">追加 {preview.appends.length}</span>
              <span className="badge badge-neutral">跳过 {preview.skipped}</span>
            </div>

            {preview.kind === 'incremental' && !preview.alreadyMerged && (
              <div className="banner" role="status">
                <GitMerge size={16} aria-hidden="true" />
                本次只需应用 {preview.changeCount} 条变更，没有整包逐表对比。
              </div>
            )}

            {preview.kind === 'full' && preview.fallbackReason && (
              <div className="banner" role="status">
                <AlertTriangle size={16} aria-hidden="true" />
                {preview.fallbackReason === 'baseline'
                  ? '基线不一致，已切换完整对比'
                  : preview.fallbackReason === 'gap'
                    ? 'seq 缺口，已切换完整对比'
                    : '这是完整快照包，已切换完整对比'}
                {preview.conflicts.length > 0 ? `，共 ${preview.conflicts.length} 个冲突` : ''}。
              </div>
            )}

            {preview.alreadyMerged && (
              <div className="banner" role="status">
                <AlertTriangle size={16} aria-hidden="true" />
                这个包的校验和与上次合并相同；如果本机没有新改动，通常会全部跳过。
              </div>
            )}

            {preview.conflicts.length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 14 }}>冲突处理</strong>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setAll('local')}
                  >
                    全部保留本机
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setAll('remote')}
                  >
                    全部采用对方
                  </button>
                </div>
                <div className="import-list">
                  {preview.conflicts.map((conflict) => {
                    const key = `${conflict.entity}:${conflict.id}`
                    const choice = choices[key] ?? 'skip'
                    return (
                      <div key={key} className="import-row">
                        <div className="import-main">
                          <strong>{conflict.label}</strong>
                          <p className="field-hint" style={{ margin: '4px 0 6px' }}>
                            本机：{conflict.localSummary}
                          </p>
                          <p className="field-hint" style={{ margin: '0 0 6px' }}>
                            对方：{conflict.remoteSummary}
                          </p>
                          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                            {(
                              [
                                ['local', '保留本机'],
                                ['remote', '采用对方'],
                                ['skip', '跳过'],
                              ] as const
                            ).map(([value, label]) => (
                              <label key={value} className="check">
                                <input
                                  type="radio"
                                  name={`merge-${key}`}
                                  checked={choice === value}
                                  onChange={() =>
                                    setChoices((current) => ({ ...current, [key]: value }))
                                  }
                                />
                                {label}
                              </label>
                            ))}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
                {unresolved > 0 && (
                  <p className="field-hint">还有 {unresolved} 项冲突保留默认“跳过”。</p>
                )}
              </div>
            )}

            {preview.adds.length === 0 &&
              preview.deletes.length === 0 &&
              preview.appends.length === 0 &&
              preview.conflicts.length === 0 && (
                <div className="empty">
                  <p>没有需要合并的变化</p>
                  <p className="field-hint">两台设备的数据已经一致。</p>
                </div>
              )}
          </>
        )}
      </div>
    </Modal>
  )
}
