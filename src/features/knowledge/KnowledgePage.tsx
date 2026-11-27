import { memo, useCallback, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Brain,
  ChevronRight,
  FileUp,
  FolderPlus,
  Layers,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/Modal'
import { useToast } from '@/hooks/useToast'
import { useAsyncAction } from '@/hooks/useAsyncAction'
import { EmptyState, KnowledgeStatusBadge } from '@/components/ui/StatusBadge'
import { KNOWLEDGE_STATUS_META } from '@/components/ui/meta'
import {
  countDescendants,
  listKnowledgeNodes,
  listTasksLinkedToKnowledge,
  promoteKnowledgeToSection,
  softDeleteKnowledgeSubtree,
} from '@/db/repositories/knowledge'
import { listSubjects, softDeleteSubject } from '@/db/repositories/subjects'
import { KnowledgeDialog, type ParentOption } from '@/features/knowledge/KnowledgeDialog'
import { buildChildrenMap, buildKnowledgeForest } from '@/features/knowledge/tree'
import { SubjectDialog } from '@/features/knowledge/SubjectDialog'
import { AiQuestionDialog } from '@/features/knowledge/AiQuestionDialog'
import { KnowledgeEvidencePanel } from '@/features/knowledge/KnowledgeEvidencePanel'
import { OutlineImportDialog } from '@/features/knowledge/OutlineImportDialog'
import { MasteryAssessDialog } from '@/features/knowledge/MasteryAssessDialog'
import type { KnowledgeNode, Subject } from '@/types/domain'

const EMPTY_SUBJECTS: Subject[] = []
const EMPTY_NODES: KnowledgeNode[] = []
const SEARCH_RESULT_LIMIT = 100

interface NodeDetailProps {
  node: KnowledgeNode
  onEdit: (node: KnowledgeNode) => void
  onDelete: (node: KnowledgeNode) => void
  onAddChild: (node: KnowledgeNode) => void
  onGenerateQuestions: (node: KnowledgeNode) => void
  onAssessMastery: (node: KnowledgeNode) => void
  onPromote: (node: KnowledgeNode) => void
}

function NodeDetail({
  node,
  onEdit,
  onDelete,
  onAddChild,
  onGenerateQuestions,
  onAssessMastery,
  onPromote,
}: NodeDetailProps) {
  const linkedTasks = useLiveQuery(() => listTasksLinkedToKnowledge(node.id), [node.id])

  return (
    <div className="node-detail">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <KnowledgeStatusBadge status={node.status} />
        <span className="chip">
          {node.level === 'chapter' ? '大章节' : node.level === 'section' ? '小章节' : '旧层级'}
        </span>
        {node.level === 'legacy' && (
          <span className="chip" style={{ color: 'var(--warning)' }}>
            旧层级：只读层级，可提升为小章节
          </span>
        )}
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
        {node.level === 'chapter' && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onAddChild(node)}>
            <Plus aria-hidden="true" />
            新建小章节
          </button>
        )}
        {node.level === 'legacy' && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onPromote(node)}>
            <ArrowUpRight aria-hidden="true" />
            提升为小章节
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => onGenerateQuestions(node)}
        >
          <Sparkles aria-hidden="true" />
          生成练习题
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => onAssessMastery(node)}
        >
          <Brain aria-hidden="true" />
          AI 评估掌握度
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

      <KnowledgeEvidencePanel knowledgeId={node.id} />
    </div>
  )
}

interface TreeRowProps {
  node: KnowledgeNode
  depth: number
  childNodes: Map<string | null, KnowledgeNode[]>
  expanded: Set<string>
  selectedId: string | null
  onToggle: (id: string) => void
  onSelect: (id: string) => void
  onEdit: (node: KnowledgeNode) => void
  onDelete: (node: KnowledgeNode) => void
  onAddChild: (node: KnowledgeNode) => void
  onGenerateQuestions: (node: KnowledgeNode) => void
  onAssessMastery: (node: KnowledgeNode) => void
  onPromote: (node: KnowledgeNode) => void
}

// 知识树默认只渲染根节点，逐层展开；配合 memo 避免整棵树重渲染。
const TreeRow = memo(function TreeRow({
  node,
  depth,
  childNodes,
  expanded,
  selectedId,
  onToggle,
  onSelect,
  onEdit,
  onDelete,
  onAddChild,
  onGenerateQuestions,
  onAssessMastery,
  onPromote,
}: TreeRowProps) {
  const nodeChildren = childNodes.get(node.id) ?? EMPTY_NODES
  const hasChildren = nodeChildren.length > 0
  const isExpanded = expanded.has(node.id)
  const isSelected = selectedId === node.id

  return (
    <div className="tree-node">
      <div className="tree-row" style={{ paddingLeft: depth > 0 ? 4 : 6 }}>
        <button
          type="button"
          className={`tree-toggle${hasChildren ? '' : ' leaf'}${isExpanded && hasChildren ? ' open' : ''}`}
          onClick={() => onToggle(node.id)}
          aria-label={isExpanded ? '收起子知识点' : '展开子知识点'}
          aria-expanded={hasChildren ? isExpanded : undefined}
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
        {node.level === 'legacy' && (
          <span className="badge badge-amber" title="旧版本遗留的深层节点">
            旧层级
          </span>
        )}
        <div className="tree-actions">
          {node.level === 'chapter' && (
            <button
              type="button"
              className="icon-btn"
              aria-label={`为“${node.title}”新建小章节`}
              onClick={() => onAddChild(node)}
            >
              <Plus size={15} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label={`编辑“${node.title}”`}
            onClick={() => onEdit(node)}
          >
            <Pencil size={14} />
          </button>
          <button
            type="button"
            className="icon-btn danger"
            aria-label={`归档“${node.title}”`}
            onClick={() => onDelete(node)}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {isSelected && (
        <NodeDetail
          node={node}
          onEdit={onEdit}
          onDelete={onDelete}
          onAddChild={onAddChild}
          onGenerateQuestions={onGenerateQuestions}
          onAssessMastery={onAssessMastery}
          onPromote={onPromote}
        />
      )}

      {hasChildren && isExpanded && (
        <div className={depth >= 0 ? 'tree-children' : ''}>
          {nodeChildren.map((child) => (
            <TreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              childNodes={childNodes}
              expanded={expanded}
              selectedId={selectedId}
              onToggle={onToggle}
              onSelect={onSelect}
              onEdit={onEdit}
              onDelete={onDelete}
              onAddChild={onAddChild}
              onGenerateQuestions={onGenerateQuestions}
              onAssessMastery={onAssessMastery}
              onPromote={onPromote}
            />
          ))}
        </div>
      )}
    </div>
  )
})

export function KnowledgePage() {
  const toast = useToast()
  const subjectsQuery = useLiveQuery(() => listSubjects(), [])
  const nodesQuery = useLiveQuery(() => listKnowledgeNodes(), [])
  const subjects = subjectsQuery ?? EMPTY_SUBJECTS
  const nodes = nodesQuery ?? EMPTY_NODES
  const loading = subjectsQuery === undefined || nodesQuery === undefined
  const { busy: deletingNode, run: runNodeDelete } = useAsyncAction()
  const { busy: promoting, run: runPromote } = useAsyncAction()

  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [masteryNode, setMasteryNode] = useState<KnowledgeNode | null>(null)
  const [searchParams] = useSearchParams()
  const focusNodeId = searchParams.get('node')
  const focusNode = useMemo(
    () => (focusNodeId ? (nodes.find((node) => node.id === focusNodeId) ?? null) : null),
    [focusNodeId, nodes],
  )

  const [subjectDialogOpen, setSubjectDialogOpen] = useState(false)
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null)
  const [subjectToDelete, setSubjectToDelete] = useState<Subject | null>(null)
  const [deletingSubject, setDeletingSubject] = useState(false)

  const [nodeDialogOpen, setNodeDialogOpen] = useState(false)
  const [editingNode, setEditingNode] = useState<KnowledgeNode | null>(null)
  const [defaultParentId, setDefaultParentId] = useState<string | null>(null)
  const [nodeToDelete, setNodeToDelete] = useState<KnowledgeNode | null>(null)
  const [deleteHint, setDeleteHint] = useState('')
  const [aiQuestionNode, setAiQuestionNode] = useState<KnowledgeNode | null>(null)

  // 科目被归档或首次加载时回退到第一个科目；渲染期派生，避免在 effect 里 setState。
  const currentSubjectId =
    selectedSubjectId && subjects.some((subject) => subject.id === selectedSubjectId)
      ? selectedSubjectId
      : (focusNode?.subjectId ?? subjects[0]?.id ?? null)
  const activeSubject = subjects.find((subject) => subject.id === currentSubjectId) ?? null
  const subjectNodes = useMemo(
    () => nodes.filter((node) => node.subjectId === currentSubjectId),
    [nodes, currentSubjectId],
  )
  const children = useMemo(() => buildChildrenMap(subjectNodes), [subjectNodes])
  const { roots, orphanIds } = useMemo(() => buildKnowledgeForest(subjectNodes), [subjectNodes])
  const parentById = useMemo(
    () => new Map(nodes.map((node) => [node.id, node.parentId])),
    [nodes],
  )

  // 从今日条目或搜索结果带着 ?node= 进来时，直接定位到该知识点并展开祖先。
  const focusedAncestors = useMemo(() => {
    const set = new Set<string>()
    let parent = focusNode?.parentId ?? null
    while (parent) {
      set.add(parent)
      parent = parentById.get(parent) ?? null
    }
    return set
  }, [focusNode, parentById])
  const effectiveSelectedNodeId = selectedNodeId ?? focusNode?.id ?? null
  const effectiveExpanded = selectedNodeId === null && focusNode ? focusedAncestors : expanded

  const parentOptions = useMemo<ParentOption[]>(() => {
    // 只有大章节能作为上级；小章节是学习单元，旧层级节点不允许在此改变层级。
    const options: ParentOption[] = subjectNodes
      .filter((node) => node.level === 'chapter' && node.id !== editingNode?.id)
      .map((node) => ({ id: node.id, label: node.title, depth: 0 }))

    const currentParent = editingNode?.parentId
      ? nodes.find((node) => node.id === editingNode.parentId)
      : undefined
    if (currentParent && !options.some((option) => option.id === currentParent.id)) {
      options.unshift({
        id: currentParent.id,
        label: `${currentParent.title}（当前上级）`,
        depth: 0,
      })
    }
    return options
  }, [subjectNodes, editingNode, nodes])

  const searchResults = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return EMPTY_NODES
    return nodes.filter((node) => {
      const haystack = [node.title, node.summary, node.goal, ...node.tags].join(' ').toLowerCase()
      return haystack.includes(keyword)
    })
  }, [nodes, query])
  const visibleSearchResults = searchResults.slice(0, SEARCH_RESULT_LIMIT)

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const node of subjectNodes) counts[node.status] = (counts[node.status] ?? 0) + 1
    return counts
  }, [subjectNodes])

  const openNewSubject = useCallback(() => {
    setEditingSubject(null)
    setSubjectDialogOpen(true)
  }, [])

  const openEditSubject = useCallback((subject: Subject) => {
    setEditingSubject(subject)
    setSubjectDialogOpen(true)
  }, [])

  const openNewRoot = useCallback(() => {
    setEditingNode(null)
    setDefaultParentId(null)
    setNodeDialogOpen(true)
  }, [])

  const openNewChild = useCallback((parent: KnowledgeNode) => {
    setEditingNode(null)
    setDefaultParentId(parent.id)
    setNodeDialogOpen(true)
  }, [])

  const openEditNode = useCallback((node: KnowledgeNode) => {
    setEditingNode(node)
    setDefaultParentId(node.parentId)
    setNodeDialogOpen(true)
  }, [])

  const openAiQuestions = useCallback((node: KnowledgeNode) => {
    setAiQuestionNode(node)
  }, [])

  const selectSubject = useCallback((id: string) => {
    setSelectedSubjectId(id)
    setSelectedNodeId(null)
    setExpanded(new Set())
    setQuery('')
  }, [])

  const handleSearchSelect = useCallback(
    (node: KnowledgeNode) => {
      setSelectedSubjectId(node.subjectId)
      setSelectedNodeId(node.id)
      setQuery('')
      const ancestors = new Set<string>()
      let parent = node.parentId
      while (parent) {
        ancestors.add(parent)
        parent = parentById.get(parent) ?? null
      }
      setExpanded(ancestors)
    },
    [parentById],
  )

  const handleToggle = useCallback((id: string) => {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const handleSelect = useCallback((id: string) => {
    setSelectedNodeId((current) => (current === id ? null : id))
  }, [])

  const handleNodeDelete = useCallback(
    async (node: KnowledgeNode) => {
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
    },
    [toast],
  )

  const handlePromote = useCallback(
    (node: KnowledgeNode) => {
      if (promoting) return
      void runPromote(async () => {
        try {
          const promoted = await promoteKnowledgeToSection(node.id)
          toast(`“${node.title}”已提升为小章节`)
          setSelectedNodeId(promoted.id)
          if (promoted.parentId) {
            setExpanded((current) => new Set(current).add(promoted.parentId as string))
          }
        } catch (error) {
          toast(error instanceof Error ? error.message : '提升失败，请重试', { tone: 'error' })
        }
      })
    },
    [promoting, runPromote, toast],
  )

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

  const renderSubjectTree = () =>
    roots.length === 0 ? (
      <div className="empty" style={{ padding: '28px 16px' }}>
        <Layers aria-hidden="true" size={26} />
        <p className="empty-title">这个科目还没有知识点</p>
        <p>从一个能讲清楚的小概念开始，比如“栈的定义与操作”。</p>
      </div>
    ) : (
      <div className="tree">
        {roots.map((node) => (
          <TreeRow
            key={node.id}
            node={node}
            depth={0}
            childNodes={children}
            expanded={effectiveExpanded}
            selectedId={effectiveSelectedNodeId}
            onToggle={handleToggle}
            onSelect={handleSelect}
            onEdit={openEditNode}
            onDelete={handleNodeDelete}
            onAddChild={openNewChild}
            onGenerateQuestions={openAiQuestions}
            onAssessMastery={setMasteryNode}
            onPromote={handlePromote}
          />
        ))}
      </div>
    )

  return (
    <>
      <header className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Knowledge</p>
          <h1 className="page-title">知识</h1>
          <p className="page-sub">把科目拆成可检验的知识点，用证据而不是感觉判断掌握。</p>
        </div>
        <div className="page-actions">
          <Link to="/" className="btn btn-sm btn-ghost">
            返回今日
          </Link>
          <button type="button" className="btn btn-ghost" onClick={openNewSubject}>
            <FolderPlus aria-hidden="true" />
            新建科目
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setImportOpen(true)}
            disabled={!activeSubject}
          >
            <FileUp aria-hidden="true" />
            导入大纲
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={openNewRoot}
            disabled={!activeSubject}
          >
            <Plus aria-hidden="true" />
            新建大章节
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
                  aria-selected={currentSubjectId === subject.id}
                  className={`chip${currentSubjectId === subject.id ? ' is-active' : ''}`}
                  onClick={() => selectSubject(subject.id)}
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
                  {visibleSearchResults.map((node) => {
                    const subject = subjects.find((item) => item.id === node.subjectId)
                    return (
                      <button
                        key={node.id}
                        type="button"
                        className="search-result"
                        onClick={() => handleSearchSelect(node)}
                      >
                        <span className="search-result-main">
                          <span className="tree-title">{node.title}</span>
                          <span className="field-hint">{subject?.name ?? '未知科目'}</span>
                        </span>
                        <KnowledgeStatusBadge status={node.status} compact />
                      </button>
                    )
                  })}
                  {searchResults.length > visibleSearchResults.length && (
                    <p className="field-hint" style={{ marginTop: 8 }}>
                      仅显示前 {visibleSearchResults.length} 条，共 {searchResults.length} 条，请补充关键词缩小范围。
                    </p>
                  )}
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

                {orphanIds.size > 0 && (
                  <div className="banner" role="status">
                    <AlertTriangle size={16} aria-hidden="true" />
                    检测到 {orphanIds.size} 个知识点的上级已归档或不在当前科目，已临时显示为顶层；
                    可编辑重新指定上级，或归档它们。
                  </div>
                )}

                {renderSubjectTree()}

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
        key={subjectDialogOpen ? (editingSubject?.id ?? 'new') : 'closed'}
        open={subjectDialogOpen}
        subject={editingSubject}
        onClose={() => setSubjectDialogOpen(false)}
      />

      {activeSubject && (
        <KnowledgeDialog
          key={
            nodeDialogOpen
              ? (editingNode?.id ?? `new-${defaultParentId ?? 'root'}`)
              : 'closed'
          }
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

      <AiQuestionDialog
        key={aiQuestionNode?.id ?? 'closed'}
        open={Boolean(aiQuestionNode)}
        node={aiQuestionNode}
        onClose={() => setAiQuestionNode(null)}
      />

      {activeSubject && (
        <OutlineImportDialog
          key={`outline-${activeSubject.id}-${importOpen ? 'open' : 'closed'}`}
          open={importOpen}
          subjectId={activeSubject.id}
          subjectName={activeSubject.name}
          nodes={subjectNodes}
          onClose={() => setImportOpen(false)}
          onImported={() => setExpanded(new Set())}
        />
      )}

      {masteryNode && (
        <MasteryAssessDialog
          key={masteryNode.id}
          open
          node={masteryNode}
          subjectName={activeSubject?.name ?? '当前科目'}
          chapterTitle={
            masteryNode.parentId
              ? (nodes.find((node) => node.id === masteryNode.parentId)?.title ?? null)
              : null
          }
          onClose={() => setMasteryNode(null)}
        />
      )}
    </>
  )
}
