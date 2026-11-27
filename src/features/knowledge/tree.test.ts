import { describe, expect, it } from 'vitest'
import { buildKnowledgeForest } from '@/features/knowledge/tree'
import type { KnowledgeNode } from '@/types/domain'

function node(id: string, parentId: string | null, order = 0): KnowledgeNode {
  return {
    id,
    subjectId: 'sub',
    parentId,
    title: id,
    summary: '',
    goal: '',
    status: 'learning',
    tags: [],
    notes: '',
    order,
    level: parentId ? 'section' : 'chapter',
    source: 'manual',
    createdAt: order,
    updatedAt: order,
    deletedAt: null,
  }
}

describe('buildKnowledgeForest', () => {
  it('正常父子关系只从根节点开始', () => {
    const forest = buildKnowledgeForest([node('root', null), node('child', 'root')])
    expect(forest.roots.map((item) => item.id)).toEqual(['root'])
    expect(forest.orphanIds.size).toBe(0)
  })

  it('父级已删除的活节点临时提升为顶层并标记，不再静默消失', () => {
    const forest = buildKnowledgeForest([node('other', null), node('orphan', 'deleted-parent')])
    expect(forest.roots.map((item) => item.id).sort()).toEqual(['orphan', 'other'])
    expect(forest.orphanIds.has('orphan')).toBe(true)
    expect(forest.orphanIds.size).toBe(1)
  })
})