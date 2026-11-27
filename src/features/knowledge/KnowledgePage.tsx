import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  BookOpen,
  ChevronRight,
  FolderPlus,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import {
  EmptyState,
  KnowledgeStatusBadge,
  KNOWLEDGE_STATUS_META,
} from '@/components/ui/StatusBadge'
import {
  countDescendants,
  listKnowledgeNodes,
  listTasksLinkedToKnowledge,
  softDeleteKnowledgeSubtree,
} from '@/db/repositories/knowledge'
import { listSubjects, softDeleteSubject } from '@/db/repositories/subjects'
import { KnowledgeDialog, type ParentOption } from '@/features/knowledge/KnowledgeDialog'
import { SubjectDialog } from '@/features/knowledge/SubjectDialog'
import type { KnowledgeNode, Subject } from '@/types/domain'

function buildChildrenMap(nodes: KnowledgeNode[]) {
  const map = new Map<string | null, KnowledgeNode[]>()
  for (const node of nodes) {
    const siblings = map.get(node.parentId) ?? []
    siblings.push(node)
    map.set(node.parentId, siblings)
  }
  for (const siblings of map.values()) {
    siblings.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
  }
  return map
}

function collectDescendantIds(nodeId: string, children: Map<string | null, KnowledgeNode[]>) {
  const ids = new Set<string>()
  const queue = [nodeId]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const child of children.get(current) ?? []) {
      ids.add(child.id)
      queue.push(child.id)
    }
  }
  return ids
}

interface NodeDetailProps {
  node: KnowledgeNode
  onEdit: (node: KnowledgeNode) => void
  onDelete: (node: KnowledgeNode) => void
  onAddChild: (node: KnowledgeNode) => void
  open: boolean
}

function NodeDetail({ node, onEdit, onDelete, onAddChild, open }: NodeDetailProps) {
  const linkedTasks = useLiveQuery(() => listTasksLinkedToKnowledge(node.id), [node.id])

  if (!open) return null

  return (
    <div className="node-detail">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <KnowledgeStatusBadge status={node.status} />
        {linkedTasks !== undefined && (
          <span className="chip">{linkedTasks.length} 个关联任务</span>
        )}
        {node.tags.map((tag) => (
          <span key={tag} className="chip">
            #{tag}
          </span>
        ))}
      </div>

      {node.summary ? (
        <div>
          <p className="detail-label">说明</p>
          <p>{node.summary}</p>
        </div>
      ) : null}

      {node.goal ? (
        <div>
          <p className="detail-label">学会的标志</p>
          <p>{node.goal}</p>
        </div>
      ) : null}

      {node.notes ? (
        <div>
          <p className="detail-label">笔记</p>
          <p style={{ whiteSpace: 'pre-wrap' }}>{node.notes}</p>
        </div>
      ) : null}

      {!node.summary && !node.goal && !node.notes ? (
        <p className="muted">还没有更多内容，可以先写下一个可检验的学习目标。</p>
      ) : null}

      <div className="node-detail-actions">
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => onAddChild(node)}>
          <Plus aria-hidden="true" />
          子知识点
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => onEdit(node)}>
          <Pencil aria-hidden="true" />
          编辑
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => onDelete(node)}
          style={{ color: 'var(--danger)' }}
        >
          <Trash2 aria-hidden="true" />
          归档
        </button>
      </div>
    </div>
  )
}

interface TreeRowProps {
  node: KnowledgeNode
  depth: number
  children: Map<string | null, KnowledgeNode[]>
  collapsed: Set<string>
  selectedId: string | null
  onToggle: (id: string) => void
  onSelect: (id: string) => void
  onEdit: (node: KnowledgeNode) => void
  onDelete: (node: KnowledgeNode) => void
  onAddChild: (node: KnowledgeNode) => void
}

function TreeRow({
  node,
  depth,
  children,
  collapsed,
  selectedId,
  onToggle,
  onSelect,
  onEdit,
  onDelete,
  onAddChild,
}: TreeRowProps) {
  const nodeChildren = children.get(node.id) ?? []
  const hasChildren = nodeChildren.length > 0
  const isCollapsed = collapsed.has(node.id)
  const isSelected = selectedId === node.id

  return (
    <div className="tree-node">
      <div className="tree-row" style={{ paddingLeft: depth > 0 ? 4 : 6 }}>
        <button
          type="button"
          className={`tree-toggle${hasChildren ? '' : ' leaf'}${!isCollapsed && hasChildren ? ' open' : ''}`}
          onClick={() => onToggle(node.id)}
          aria-label={isCollapsed ? '展开子知识点' : '收起子知识点'}
          tabIndex={hasChildren ? 0 : -1}
        >
          <ChevronRight />
        </button>
        <button
          type="button"
          className="tree-title"
          onClick={() => onSelect(node.id)}
          aria-expanded={isSelected}
          style={{ color: isSelected ? 'var(--brand)' : undefined }}
        >
          {node.title}
        </button>
        {node.status !== 'not_started' && (
          <KnowledgeStatusBadge status={node.status} compact />
        )}
        <div className="tree-actions">
          <button
            type="button"
            className="icon-btn"
            aria-label={`为“${node.title}”添加子知识点`}
            onClick={() => onAddChild(node)}
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={`编辑“${node.title}”`}
            onClick={() => onEdit(node)}
          >
            <Pencil size={14} />
          </button>
        </div>
      </div>

      <NodeDetail
        node={node}
        open={isSelected}
        onEdit={onEdit}
        onDelete={onDelete}
        onAddChild={onAddChild}
      />

      {hasChildren && !isCollapsed && (
        <div className={depth >= 0 ? 'tree-children' : ''}>
          {nodeChildren.map((child) => (
            <TreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              children={children}
              collapsed={collapsed}
              selectedId={selectedId}
              onToggle={onToggle}
              onSelect={onSelect}
              onEdit={onEdit}
              onDelete={onDelete}
              onAddChild={onAddChild}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function KnowledgePage() {
  const toast = useToast()
  const subjectsQuery = useLiveQuery(() => listSubjects(), [])
  const nodesQuery = useLiveQuery(() => listKnowledgeNodes(), [])
  const subjects = subjectsQuery ?? []
  const nodes = nodesQuery ?? []
  const loading = subjectsQuery === undefined || nodesQuery === undefined
  const { busy: deletingNode, run: runNodeDelete } = useAsyncAction()

  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')

  const [subjectDialogOpen, setSubjectDialogOpen] = useState(false)
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null)
  const [subjectToDelete, setSubjectToDelete] = useState<Subject | null>(null)
  const [deletingSubject, setDeletingSubject] = useState(false)

  const [nodeDialogOpen, setNodeDialogOpen] = useState(false)
  const [editingNode, setEditingNode] = useState<KnowledgeNode | null>(null)
  const [defaultParentId, setDefaultParentId] = useState<string | null>(null)
  const [nodeToDelete, setNodeToDelete] = useState<KnowledgeNode | null>(null)
  const [deleteHint, setDeleteHint] = useState('')

  useEffect(() => {
    if (subjects.length === 0) {
      setSelectedSubjectId(null)
      return
    }
    setSelectedSubjectId((current) =>
      current && subjects.some((subject) => subject.id === current) ? current : subjects[0].id,
    )
  }, [subjects])

  useEffect(() => {
    setSelectedNodeId(null)
    setCollapsed(new Set())
    setQuery('')
  }, [selectedSubjectId])

  const activeSubject = subjects.find((subject) => subject.id === selectedSubjectId) ?? null
  const subjectNodes = useMemo(
    () => nodes.filter((node) => node.subjectId === selectedSubjectId),
    [nodes, selectedSubjectId],
  )
  const children = useMemo(() => buildChildrenMap(subjectNodes), [subjectNodes])
  const roots = children.get(null) ?? []

  const parentOptions = useMemo<ParentOption[]>(() => {
    const options: ParentOption[] = []
    const excluded = editingNode ? collectDescendantIds(editingNode.id, children) : new Set<string>()
    const walk = (node: KnowledgeNode, depth: number) => {
      if (node.id === editingNode?.id || excluded.has(node.id)) return
      options.push({ id: node.id, label: node.title, depth })
      for (const child of children.get(node.id) ?? []) walk(child, depth + 1)
    }
    for (const root of roots) walk(root, 0)
    return options
  }, [children, editingNode, roots])

  const searchResults = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return []
    return nodes.filter((node) => {
      const haystack = [node.title, node.summary, node.goal, ...node.tags].join(' ').toLowerCase()
      return haystack.includes(keyword)
    })
  }, [nodes, query])

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const node of subjectNodes) counts[node.status] = (counts[node.status] ?? 0) + 1
    return counts
  }, [subjectNodes])

  const openNewSubject = () => {
    setEditingSubject(null)
    setSubjectDialogOpen(true)
  }

  const openEditSubject = (subject: Subject) => {
    setEditingSubject(subject)
    setSubjectDialogOpen(true)
  }

  const openNewRoot = () => {
    setEditingNode(null)
    setDefaultParentId(null)
    setNodeDialogOpen(true)
  }

  const openNewChild = (parent: KnowledgeNode) => {
    setEditingNode(null)
    setDefaultParentId(parent.id)
    setNodeDialogOpen(true)
  }

  const openEditNode = (node: KnowledgeNode) => {
    setEditingNode(node)
    setDefaultParentId(node.parentId)
    setNodeDialogOpen(true)
  }

  const handleToggle = (id: string) => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleNodeDelete = async (node: KnowledgeNode) => {
    try {
      const descendants = await countDescendants(node.id)
      setDeleteHint(
        descendants > 0
          ? `“${node.title}”及其 ${descendants} 个子知识点会一起归档，相关任务会保留但解除关联。`
          : `“${node.title}”会被归档，相关任务会保留但解除关联。`,
      )
      setNodeToDelete(node)
    } catch {
      toast('读取知识点信息失败', { tone: 'error' })
    }
  }

  const confirmNodeDelete = () => {
    if (!nodeToDelete) return
    void runNodeDelete(async () => {
      try {
        await softDeleteKnowledgeSubtree(nodeToDelete.id)
        toast('知识点已归档')
        setSelectedNodeId(null)
        setNodeToDelete(null)
      } catch {
        toast('归档失败，请重试', { tone: 'error' })
      }
    })
  }

  const confirmSubjectDelete = async () => {
    if (!subjectToDelete) return
    setDeletingSubject(true)
    try {
      await softDeleteSubject(subjectToDelete.id)
      toast('科目已归档')
      setSubjectToDelete(null)
    } catch {
      toast('归档失败，请重试', { tone: 'error' })
    } finally {
      setDeletingSubject(false)
    }
  }

  const renderSubjectTree = (subject: Subject) => {
    const nodesOfSubject = nodes.filter((node) => node.subjectId === subject.id)
    const map = buildChildrenMap(nodesOfSubject)
    const subjectRoots = map.get(null) ?? []
    return subjectRoots.length === 0 ? (
      <div className="empty" style={{ padding: '28px 16px' }}>
        <Layers aria-hidden="true" size={26} />
        <p className="empty-title">这个科目还没有知识点</p>
        <p>从一个能讲清楚的小概念开始，比如“栈的定义与操作”。</p>
      </div>
    ) : (
      <div className="tree">
        {subjectRoots.map((node) => (
          <TreeRow
            key={node.id}
            node={node}
            depth={0}
            children={map}
            collapsed={collapsed}
            selectedId={selectedNodeId}
            onToggle={handleToggle}
            onSelect={(id) => setSelectedNodeId((current) => (current === id ? null : id))}
            onEdit={openEditNode}
            onDelete={handleNodeDelete}
            onAddChild={openNewChild}
          />
        ))}
      </div>
    )
  }

  return (
    <>
      <header className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Knowledge</p>
          <h1 className="page-title">知识</h1>
          <p className="page-sub">把科目拆成可检验的知识点，用证据而不是感觉判断掌握。</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-ghost" onClick={openNewSubject}>
            <FolderPlus aria-hidden="true" />
            新建科目
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={openNewRoot}
            disabled={!activeSubject}
          >
            <Plus aria-hidden="true" />
            新建知识点
          </button>
        </div>
      </header>

      {loading ? (
        <section className="card card-pad">
          <p className="muted">正在读取本地数据…</p>
        </section>
      ) : subjects.length === 0 ? (
        <section className="card card-pad">
          <EmptyState
            icon={BookOpen}
            title="先建立一个科目"
            text="科目是知识树的根，例如“数据结构”“数学一”。之后所有任务和复习都会归到科目下。"
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={openNewSubject}>
                <FolderPlus aria-hidden="true" />
                新建科目
              </button>
            }
          />
        </section>
      ) : (
        <>
          <div className="knowledge-toolbar">
            <div className="search-wrap">
              <Search aria-hidden="true" />
              <input
                className="input"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索知识点、说明或标签"
                aria-label="搜索知识点"
              />
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }} role="tablist" aria-label="科目">
              {subjects.map((subject) => (
                <button
                  key={subject.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedSubjectId === subject.id}
                  className={`chip${selectedSubjectId === subject.id ? ' is-active' : ''}`}
                  onClick={() => setSelectedSubjectId(subject.id)}
                >
                  <span className="subject-swatch" style={{ background: subject.color }} />
                  {subject.name}
                </button>
              ))}
            </div>
          </div>

          {query.trim() ? (
            <section className="card card-pad" aria-label="搜索结果">
              <div className="card-head">
                <div>
                  <h2 className="card-title">搜索结果</h2>
                  <p className="card-sub">
                    “{query.trim()}” · {searchResults.length} 个知识点
                  </p>
                </div>
              </div>
              {searchResults.length === 0 ? (
                <p className="muted">没有匹配的知识点，换个关键词试试。</p>
              ) : (
                <div className="stack" style={{ gap: 4 }}>
                  {searchResults.map((node) => {
                    const subject = subjects.find((item) => item.id === node.subjectId)
                    return (
                      <button
                        key={node.id}
                        type="button"
                        className="search-result"
                        onClick={() => {
                          setSelectedSubjectId(node.subjectId)
                          setSelectedNodeId(node.id)
                          setQuery('')
                        }}
                      >
                        <span className="search-result-main">
                          <span className="tree-title">{node.title}</span>
                          <span className="field-hint">{subject?.name ?? '未知科目'}</span>
                        </span>
                        <KnowledgeStatusBadge status={node.status} compact />
                      </button>
                    )
                  })}
                </div>
              )}
            </section>
          ) : (
            activeSubject && (
              <section className="card card-pad" aria-label={`${activeSubject.name}知识树`}>
                <div className="subject-head">
                  <span className="subject-name">
                    <span className="subject-swatch" style={{ background: activeSubject.color }} />
                    {activeSubject.name}
                  </span>
                  <span className="field-hint">
                    {subjectNodes.length} 个知识点
                    {statusCounts.learning ? ` · 学习中 ${statusCounts.learning}` : ''}
                    {statusCounts.consolidating ? ` · 待巩固 ${statusCounts.consolidating}` : ''}
                    {statusCounts.mastered ? ` · 掌握较好 ${statusCounts.mastered}` : ''}
                  </span>
                  <div className="row push" style={{ gap: 2 }}>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="编辑科目"
                      onClick={() => openEditSubject(activeSubject)}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger"
                      aria-label="归档科目"
                      onClick={() => setSubjectToDelete(activeSubject)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {activeSubject.description && (
                  <p className="field-hint" style={{ marginBottom: 12 }}>
                    {activeSubject.description}
                  </p>
                )}

                {renderSubjectTree(activeSubject)}

                <div className="row" style={{ gap: 8, marginTop: 12 }}>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={openNewRoot}>
                    <Plus aria-hidden="true" />
                    顶层知识点
                  </button>
                </div>

                <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
                  {(Object.keys(KNOWLEDGE_STATUS_META) as Array<keyof typeof KNOWLEDGE_STATUS_META>).map(
                    (status) => (
                      <span key={status} className="field-hint">
                        {KNOWLEDGE_STATUS_META[status].label} {statusCounts[status] ?? 0}
                      </span>
                    ),
                  )}
                </div>
              </section>
            )
          )}
        </>
      )}

      <SubjectDialog
        open={subjectDialogOpen}
        subject={editingSubject}
        onClose={() => setSubjectDialogOpen(false)}
      />

      {activeSubject && (
        <KnowledgeDialog
          open={nodeDialogOpen}
          subjectId={activeSubject.id}
          node={editingNode}
          defaultParentId={defaultParentId}
          parentOptions={parentOptions}
          onClose={() => setNodeDialogOpen(false)}
        />
      )}

      <ConfirmDialog
        open={Boolean(subjectToDelete)}
        title="归档这个科目？"
        description={
          subjectToDelete
            ? `“${subjectToDelete.name}”及其知识点会归档，相关任务保留但会解除科目归属。历史学习记录不受影响。`
            : ''
        }
        confirmLabel="归档科目"
        danger
        busy={deletingSubject}
        onCancel={() => setSubjectToDelete(null)}
        onConfirm={confirmSubjectDelete}
      />

      <ConfirmDialog
        open={Boolean(nodeToDelete)}
        title="归档这个知识点？"
        description={deleteHint}
        confirmLabel="归档"
        danger
        busy={deletingNode}
        onCancel={() => setNodeToDelete(null)}
        onConfirm={confirmNodeDelete}
      />
    </>
  )
}
