import type { KnowledgeLevel, KnowledgeNode } from '@/types/domain'

/**
 * 按 parentId 链计算旧节点的层级，供 v3→v4 迁移与旧备份包导入复用。
 * - 深度 0 → chapter；1 → section；≥2 → legacy；
 * - 只处理缺少 level 的节点，已有层级一律保留（包含已手动提升的 legacy → section）；
 * - 纯函数：不修改入参，不写库。
 */
export function assignMissingKnowledgeLevels(nodes: KnowledgeNode[]): KnowledgeNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const depthOf = (node: KnowledgeNode): number => {
    let depth = 0
    let parentId = node.parentId
    const seen = new Set<string>([node.id])
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId)
      const parent = byId.get(parentId)
      if (!parent) break
      depth += 1
      parentId = parent.parentId
    }
    return depth
  }

  const updates: KnowledgeNode[] = []
  for (const node of nodes) {
    if (node.level) continue
    const depth = depthOf(node)
    const level: KnowledgeLevel = depth === 0 ? 'chapter' : depth === 1 ? 'section' : 'legacy'
    updates.push({ ...node, level, source: node.source ?? 'manual' })
  }
  return updates
}