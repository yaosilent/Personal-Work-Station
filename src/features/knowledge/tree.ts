import type { KnowledgeNode } from '@/types/domain'

const byOrder = (a: KnowledgeNode, b: KnowledgeNode) =>
  a.order - b.order || a.createdAt - b.createdAt

export function buildChildrenMap(nodes: KnowledgeNode[]) {
  const map = new Map<string | null, KnowledgeNode[]>()
  for (const node of nodes) {
    const siblings = map.get(node.parentId) ?? []
    siblings.push(node)
    map.set(node.parentId, siblings)
  }
  for (const siblings of map.values()) siblings.sort(byOrder)
  return map
}

export function collectDescendantIds(
  nodeId: string,
  children: Map<string | null, KnowledgeNode[]>,
) {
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

export interface KnowledgeForest {
  /** 树的顶层节点；孤立节点也临时放在这里，避免页面静默丢数据。 */
  roots: KnowledgeNode[]
  /** 上级已删除/不在当前科目内的活节点。 */
  orphanIds: Set<string>
}

/**
 * 只传入当前科目的活节点。父级已归档或跨科目时，节点无法从根到达，
 * 之前的实现会把它静默藏在树外；这里改为临时当作顶层展示并标记出来。
 */
export function buildKnowledgeForest(nodes: KnowledgeNode[]): KnowledgeForest {
  const children = buildChildrenMap(nodes)
  const activeIds = new Set(nodes.map((node) => node.id))
  const orphans = nodes.filter((node) => node.parentId && !activeIds.has(node.parentId))
  const roots = [...(children.get(null) ?? []), ...orphans].sort(byOrder)
  return { roots, orphanIds: new Set(orphans.map((node) => node.id)) }
}