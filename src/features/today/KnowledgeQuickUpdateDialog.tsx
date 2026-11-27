import { useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import { setKnowledgeStatus } from '@/db/repositories/knowledge'
import { KNOWLEDGE_STATUS_META } from '@/components/ui/meta'
import type { KnowledgeNode, KnowledgeStatus, Task } from '@/types/domain'

const STATUS_ORDER: KnowledgeStatus[] = [
  'not_started',
  'learning',
  'consolidating',
  'mastered',
]

interface KnowledgeQuickUpdateDialogProps {
  open: boolean
  task: Task
  nodes: KnowledgeNode[]
  onClose: () => void
}

/**
 * 从今日条目更新关联知识点的掌握档位。
 * 逐节点保存、逐节点明确失败；不做「一个失败全回滚」的假象。
 */
export function KnowledgeQuickUpdateDialog({
  open,
  task,
  nodes,
  onClose,
}: KnowledgeQuickUpdateDialogProps) {
  const toast = useToast()
  const { busy, run } = useAsyncAction()
  const [draft, setDraft] = useState<Record<string, KnowledgeStatus>>(() =>
    Object.fromEntries(nodes.map((node) => [node.id, node.status])),
  )

  const changed = nodes.filter((node) => draft[node.id] && draft[node.id] !== node.status)

  const handleSave = () =>
    run(async () => {
      if (changed.length === 0) {
        onClose()
        return
      }
      const failed: string[] = []
      for (const node of changed) {
        try {
          await setKnowledgeStatus(node.id, draft[node.id])
        } catch {
          failed.push(node.title)
        }
      }
      if (failed.length > 0) {
        toast(`已保存 ${changed.length - failed.length} 个，失败：${failed.join('、')}`, {
          tone: 'error',
        })
        return
      }
      toast(`已更新 ${changed.length} 个知识点的档位`)
      onClose()
    })

  return (
    <Modal
      open={open}
      title="更新知识档位"
      description={`来自今日条目“${task.title}”。只改掌握档位，不动笔记与其他字段。`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleSave()}
            disabled={busy}
          >
            {busy ? '保存中…' : changed.length === 0 ? '关闭' : `保存 ${changed.length} 项`}
          </button>
        </>
      }
    >
      {nodes.length === 0 ? (
        <div className="empty" style={{ padding: '20px 12px' }}>
          <p className="empty-title">这一条还没有关联知识点</p>
          <p>
            先在计划里编辑条目、关联小章节，或到知识页新建。这里不会替你新建节点。
          </p>
        </div>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {nodes.map((node) => (
            <div key={node.id} className="knowledge-quick-row">
              <p className="knowledge-quick-title">{node.title}</p>
              <div className="status-options">
                {STATUS_ORDER.map((status) => (
                  <label
                    key={status}
                    className={`status-option${draft[node.id] === status ? ' is-active' : ''}`}
                  >
                    <input
                      type="radio"
                      name={`quick-${node.id}`}
                      value={status}
                      checked={draft[node.id] === status}
                      onChange={() => setDraft((current) => ({ ...current, [node.id]: status }))}
                    />
                    <span>
                      <strong>{KNOWLEDGE_STATUS_META[status].label}</strong>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ))}
          <p className="field-hint">
            证据不足时，档位只代表你的自评；统计区仍不会把它换算成分数。
          </p>
        </div>
      )}
    </Modal>
  )
}