import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  DatabaseBackup,
  Download,
  FileUp,
  GitMerge,
  HardDrive,
  Info,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Trash2,
} from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/Modal'
import { AiSettingsCard } from '@/features/settings/AiSettingsCard'
import { AiMemoryCard } from '@/features/settings/AiMemoryCard'
import { SyncMergeDialog } from '@/features/settings/SyncMergeDialog'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import { useInstallPrompt } from '@/hooks/useInstallPrompt'
import { usePwaUpdate } from '@/hooks/usePwaUpdate'
import { applyPwaUpdate } from '@/services/pwa-update'
import { getBackupReminder } from '@/services/backup-reminder'
import { APP_NAME, APP_VERSION, FOCUS_PRESETS, MAX_FOCUS_MINUTES } from '@/config'
import { db, SCHEMA_VERSION } from '@/db/db'
import { exportJsonSnapshot } from '@/db/repositories/backup'
import { clearAllUserData, resetToDemoData } from '@/db/repositories/demo'
import {
  getDefaultFocusMinutes,
  getLastBackupAt,
  setDefaultFocusMinutes,
} from '@/db/repositories/settings'
import {
  exportMergePackage,
  exportStudyBox,
  readStudyBoxFile,
  restoreStudyBox,
  type StudyBoxBundle,
} from '@/services/studybox'
import { formatTime } from '@/utils/date'

export function SettingsPage() {
  const toast = useToast()
  const { busy: exporting, run: runExport } = useAsyncAction()
  const { busy: restoring, run: runRestore } = useAsyncAction()
  const { busy: resetting, run: runReset } = useAsyncAction()
  const { busy: savingMinutes, run: runSaveMinutes } = useAsyncAction()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const defaultMinutes = useLiveQuery(() => getDefaultFocusMinutes(), [])
  const lastBackupAt = useLiveQuery(() => getLastBackupAt(), [])
  const backupReminder = useLiveQuery(() => getBackupReminder(), [])
  const pwa = usePwaUpdate()
  const counts = useLiveQuery(async () => {
    const [subjects, nodes, tasks, sessions] = await Promise.all([
      db.subjects.count(),
      db.knowledgeNodes.count(),
      db.tasks.count(),
      db.studySessions.count(),
    ])
    return { subjects, nodes, tasks, sessions }
  }, [])

  const [minutesDraft, setMinutesDraft] = useState<string | null>(null)
  // 未编辑时跟随已保存设置；编辑后使用本地草稿，避免 effect 同步。
  const minutes = minutesDraft ?? (defaultMinutes === undefined ? '' : String(defaultMinutes))
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null)
  const install = useInstallPrompt()
  const [confirmClear, setConfirmClear] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [pendingRestore, setPendingRestore] = useState<StudyBoxBundle | null>(null)
  const [mergeOpen, setMergeOpen] = useState(false)

  useEffect(() => {
    if (!navigator.storage) return
    void navigator.storage.persisted().then(setPersisted)
    void navigator.storage.estimate().then((estimate) => {
      if (estimate.usage !== undefined && estimate.quota !== undefined) {
        setStorage({ usage: estimate.usage, quota: estimate.quota })
      }
    })
  }, [])

  const saveMinutes = () =>
    runSaveMinutes(async () => {
      const parsed = Number(minutes)
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > MAX_FOCUS_MINUTES) {
        toast(`专注时长需要在 1–${MAX_FOCUS_MINUTES} 分钟之间`, { tone: 'error' })
        return
      }
      try {
        await setDefaultFocusMinutes(parsed)
        setMinutesDraft(null)
        toast('默认专注时长已保存')
      } catch {
        toast('保存失败，请重试', { tone: 'error' })
      }
    })

  const requestPersistence = async () => {
    if (!navigator.storage?.persist) {
      toast('当前浏览器不支持持久化存储申请', { tone: 'error' })
      return
    }
    try {
      const granted = await navigator.storage.persist()
      setPersisted(granted)
      toast(granted ? '已申请持久化存储' : '浏览器暂未授予持久化，仍可正常使用')
    } catch {
      toast('申请失败，请稍后再试', { tone: 'error' })
    }
  }

  const handleExport = () =>
    runExport(async () => {
      try {
        const manifest = await exportJsonSnapshot()
        const total = Object.values(manifest.recordCounts).reduce((sum, count) => sum + count, 0)
        toast(`已导出 ${total} 条记录的快照`)
      } catch {
        toast('导出失败，请检查浏览器下载权限', { tone: 'error' })
      }
    })

  const handleExportBox = () =>
    runExport(async () => {
      try {
        const manifest = await exportStudyBox()
        const total = Object.values(manifest.recordCounts).reduce((sum, count) => sum + count, 0)
        toast(`已导出 .studybox（${total} 条记录）`)
      } catch {
        toast('导出失败，请检查浏览器下载权限', { tone: 'error' })
      }
    })

  const handleExportMerge = () =>
    runExport(async () => {
      try {
        const manifest = await exportMergePackage()
        const total = Object.values(manifest.recordCounts).reduce((sum, count) => sum + count, 0)
        const modeText = manifest.mode === 'incremental' ? '增量' : '完整快照'
        toast(
          `已导出合并包（${modeText}，${manifest.changeCount ?? 0} 条变更 / ${total} 条记录）`,
        )
      } catch {
        toast('导出失败，请检查浏览器下载权限', { tone: 'error' })
      }
    })

  const handlePickRestore = async (file: File | undefined) => {
    if (!file) return
    try {
      const bundle = await readStudyBoxFile(file)
      setPendingRestore(bundle)
    } catch (error) {
      toast(error instanceof Error ? error.message : '读取备份失败', { tone: 'error' })
    }
  }

  const handleRestore = () =>
    runRestore(async () => {
      if (!pendingRestore) return
      try {
        await restoreStudyBox(pendingRestore)
        setPendingRestore(null)
        toast('恢复完成，本地数据已替换为备份内容')
      } catch {
        toast('恢复失败，本地数据未被改动', { tone: 'error' })
      }
    })

  const handleInstall = async () => {
    const outcome = await install.promptInstall()
    if (outcome === 'accepted') toast('已开始安装')
    else if (outcome === 'dismissed') toast('已取消安装')
    else if (outcome === 'error') toast('安装未完成，可从浏览器菜单手动添加', { tone: 'error' })
    else toast('当前浏览器没有提供安装入口，请按下方说明操作', { tone: 'error' })
  }

  const handleClear = () =>
    runReset(async () => {
      try {
        await clearAllUserData()
        setConfirmClear(false)
        toast('本地数据已清空，刷新后可重新开始')
      } catch {
        toast('清空失败，请重试', { tone: 'error' })
      }
    })

  const handleResetDemo = () =>
    runReset(async () => {
      try {
        await resetToDemoData()
        setConfirmReset(false)
        toast('已重置为示例数据')
      } catch {
        toast('重置失败，请重试', { tone: 'error' })
      }
    })

  const usageText =
    storage && storage.quota > 0
      ? `${(storage.usage / 1024 / 1024).toFixed(2)} MB / ${(storage.quota / 1024 / 1024 / 1024).toFixed(1)} GB`
      : '浏览器未提供存储用量'

  return (
    <>
      <header className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Settings</p>
          <h1 className="page-title">我的</h1>
          <p className="page-sub">数据在你自己的设备上。备份与偏好都在这里管理。</p>
        </div>
      </header>

      <div className="settings-grid">
        <section className="card card-pad" aria-labelledby="preference-heading">
          <div className="card-head">
            <div>
              <h2 id="preference-heading" className="card-title">
                学习偏好
              </h2>
              <p className="card-sub">专注计时默认时长，可在开始前临时调整。</p>
            </div>
          </div>

          <div className="setting-row">
            <div>
              <p className="setting-label">默认专注时长</p>
              <p className="field-hint">番茄钟打开时预选这个时长</p>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <input
                className="input"
                type="number"
                min={1}
                max={MAX_FOCUS_MINUTES}
                value={minutes}
                onChange={(event) => setMinutesDraft(event.target.value)}
                style={{ width: 88, minHeight: 36 }}
                aria-label="默认专注时长（分钟）"
              />
              <span className="field-hint">分钟</span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={saveMinutes}
                disabled={savingMinutes}
              >
                {savingMinutes ? '保存中…' : '保存'}
              </button>
            </div>
          </div>

          <div className="row" style={{ gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
            {FOCUS_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`chip${Number(minutes) === preset ? ' is-active' : ''}`}
                onClick={() => setMinutesDraft(String(preset))}
              >
                {preset} 分钟
              </button>
            ))}
          </div>
        </section>

        <AiSettingsCard />

        <AiMemoryCard />

        <section className="card card-pad" aria-labelledby="data-heading">
          <div className="card-head">
            <div>
              <h2 id="data-heading" className="card-title">
                数据与备份
              </h2>
              <p className="card-sub">.studybox 是完整备份包，可在另一台设备恢复。</p>
            </div>
            <DatabaseBackup aria-hidden="true" className="push muted" size={18} />
          </div>

          <div className="metric-row">
            <span>科目 / 知识点</span>
            <strong>{counts ? `${counts.subjects} / ${counts.nodes}` : '…'}</strong>
          </div>
          <div className="metric-row">
            <span>任务 / 专注记录</span>
            <strong>{counts ? `${counts.tasks} / ${counts.sessions}` : '…'}</strong>
          </div>
          <div className="metric-row">
            <span>上次导出</span>
            <strong>
              {lastBackupAt === undefined
                ? '…'
                : lastBackupAt
                  ? formatTime(lastBackupAt)
                  : '从未导出'}
            </strong>
          </div>
          <div className="metric-row">
            <span>备份状态</span>
            <strong>
              {backupReminder === undefined
                ? '…'
                : backupReminder.due
                  ? '建议备份'
                  : '暂无需要'}
            </strong>
          </div>
          {backupReminder?.due && backupReminder.reasons.length > 0 && (
            <p className="field-hint" style={{ marginTop: 4 }}>
              建议原因：{backupReminder.reasons.join('；')}。
            </p>
          )}

          <div className="row" style={{ gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleExportBox}
              disabled={exporting || restoring}
            >
              <Download aria-hidden="true" />
              {exporting ? '导出中…' : '导出 .studybox'}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => fileInputRef.current?.click()}
              disabled={exporting || restoring}
            >
              <FileUp aria-hidden="true" />
              导入恢复
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={handleExportMerge}
              disabled={exporting || restoring}
            >
              <GitMerge aria-hidden="true" />
              导出合并包
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setMergeOpen(true)}
              disabled={exporting || restoring}
            >
              <GitMerge aria-hidden="true" />
              导入合并
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleExport}
              disabled={exporting || restoring}
            >
              导出 JSON（只读）
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".studybox,application/zip"
              hidden
              onChange={(event) => {
                void handlePickRestore(event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </div>

          <p className="field-hint" style={{ marginTop: 10 }}>
            “导出 .studybox / 导入恢复”是整体替换；“导出合并包 /
            导入合并”会把两台设备的修改合并，冲突先预览。损坏或校验失败的文件不会写入任何内容。
          </p>
        </section>

        <section className="card card-pad" aria-labelledby="storage-heading">
          <div className="card-head">
            <div>
              <h2 id="storage-heading" className="card-title">
                本地存储
              </h2>
              <p className="card-sub">数据存放在 IndexedDB，不上传云端。</p>
            </div>
            <HardDrive aria-hidden="true" className="push muted" size={18} />
          </div>

          <div className="metric-row">
            <span>存储状态</span>
            <strong>
              {persisted === null ? '检测中…' : persisted ? '已持久化' : '可被浏览器清理'}
            </strong>
          </div>
          <div className="metric-row">
            <span>已用空间</span>
            <strong>{usageText}</strong>
          </div>

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ marginTop: 12 }}
            onClick={requestPersistence}
            disabled={persisted === true}
          >
            <Smartphone aria-hidden="true" />
            {persisted ? '已申请持久化' : '申请持久化存储'}
          </button>
          <p className="field-hint" style={{ marginTop: 8 }}>
            浏览器仍可能因空间不足清理数据。定期导出是唯一可靠的防丢手段。
          </p>
        </section>

        <section className="card card-pad" aria-labelledby="danger-heading">
          <div className="card-head">
            <div>
              <h2 id="danger-heading" className="card-title">
                示例与重置
              </h2>
              <p className="card-sub">会覆盖本地数据，操作前请先导出。</p>
            </div>
          </div>

          <div className="stack" style={{ gap: 10 }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setConfirmReset(true)}
              disabled={resetting}
            >
              <RotateCcw aria-hidden="true" />
              重置为示例数据
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setConfirmClear(true)}
              disabled={resetting}
            >
              <Trash2 aria-hidden="true" />
              清空全部本地数据
            </button>
          </div>
        </section>

        <section className="card card-pad" aria-labelledby="install-heading">
          <div className="card-head">
            <div>
              <h2 id="install-heading" className="card-title">
                安装到设备
              </h2>
              <p className="card-sub">
                安装后从桌面启动，独立窗口、离线可用。需要 HTTPS 或 localhost。
              </p>
            </div>
          </div>
          {install.canInstall ? (
            <button type="button" className="btn btn-primary" onClick={handleInstall}>
              安装 {APP_NAME}
            </button>
          ) : (
            <div className="install-guide">
              {install.standalone && (
                <p className="field-hint">当前已经在独立窗口中运行，无需再次安装。</p>
              )}
              <p className="field-hint">
                电脑 Chrome：右上角 ⋮ → “投射、保存和分享” →
                “安装页面为应用”。地址栏的安装图标可能被浏览器隐藏。
              </p>
              <p className="field-hint">
                安卓：请用 Chrome 打开，⋮ →
                “安装应用”。夸克等浏览器可能只创建快捷方式，不支持独立安装与离线。
              </p>
              <p className="field-hint">
                用局域网 IP 的 http 地址访问时，浏览器不会提供安装；请用 localhost（ADB 转发）或
                HTTPS。
              </p>
            </div>
          )}
        </section>

        <section className="card card-pad" aria-labelledby="about-heading">
          <div className="card-head">
            <div>
              <h2 id="about-heading" className="card-title">
                关于
              </h2>
              <p className="card-sub">Local-first 的个人学习工作台。</p>
            </div>
            <Info aria-hidden="true" className="push muted" size={18} />
          </div>
          <div className="metric-row">
            <span>应用版本</span>
            <strong>{APP_VERSION}</strong>
          </div>
          <div className="metric-row">
            <span>数据 schema</span>
            <strong>v{SCHEMA_VERSION}</strong>
          </div>
          <div className="metric-row">
            <span>应用更新</span>
            <strong>
              {pwa.needRefresh
                ? '有新版本'
                : pwa.offlineReady
                  ? '离线缓存已就绪'
                  : '本次启动已是最新'}
            </strong>
          </div>
          {pwa.needRefresh && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              style={{ marginTop: 10 }}
              onClick={() => void applyPwaUpdate()}
            >
              <RefreshCw aria-hidden="true" />
              刷新到新版本
            </button>
          )}
          <p className="field-hint" style={{ marginTop: 10 }}>
            当前已接入任务、专注记录、知识树、错题复习、合并包与 AI 接口边界；AI
            不会自动改计划或掌握度。
          </p>
        </section>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="清空全部本地数据？"
        description="科目、知识点、任务、专注记录都会从这台设备删除，无法撤销。请先导出快照。"
        confirmLabel="清空数据"
        danger
        busy={resetting}
        onCancel={() => setConfirmClear(false)}
        onConfirm={handleClear}
      />

      <ConfirmDialog
        open={pendingRestore !== null}
        title="用备份替换本地数据？"
        description={
          pendingRestore
            ? `备份包含 ${Object.values(pendingRestore.manifest.recordCounts).reduce(
                (sum, count) => sum + count,
                0,
              )} 条记录，导出时间 ${new Date(pendingRestore.manifest.exportedAt).toLocaleString()}。当前设备上的数据会被完整替换，且不会自动合并。`
            : ''
        }
        confirmLabel={restoring ? '恢复中…' : '确认恢复'}
        danger
        busy={restoring}
        onCancel={() => setPendingRestore(null)}
        onConfirm={handleRestore}
      />

      <ConfirmDialog
        open={confirmReset}
        title="重置为示例数据？"
        description="现有本地数据会被清空并替换为示例科目、知识点与任务。请先导出快照。"
        confirmLabel="重置"
        danger
        busy={resetting}
        onCancel={() => setConfirmReset(false)}
        onConfirm={handleResetDemo}
      />

      <SyncMergeDialog open={mergeOpen} onClose={() => setMergeOpen(false)} />
    </>
  )
}
