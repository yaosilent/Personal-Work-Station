import { describe, expect, it } from 'vitest'
import { assignMissingKnowledgeLevels } from '@/domain/knowledge'
import type { KnowledgeNode } from '@/types/domain'

function node(id: string, parentId: string | null): KnowledgeNode {
  return {
    id,
    subjectId: 'sub',
    parentId,
    title: id,
    summary: '',
    goal: '',
    tags: [],
    status: 'learning',
    notes: '',
    order: 0,
    // 模拟 v3 旧数据：字段存在但缺失，运行时为 undefined。
    level: undefined as never,
    source: undefined as never,
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
  }
}

describe('assignMissingKnowledgeLevels', () => {
  it('maps depth 0/1/2+ to chapter/section/legacy without touching parents', () => {
    const updates = assignMissingKnowledgeLevels([
      node('root', null),
      node('mid', 'root'),
      node('deep', 'mid'),
    ])
    const byId = new Map(updates.map((item) => [item.id, item]))

    expect(byId.get('root')).toMatchObject({ level: 'chapter', source: 'manual' })
    expect(byId.get('mid')).toMatchObject({ level: 'section', parentId: 'root' })
    expect(byId.get('deep')).toMatchObject({ level: 'legacy', parentId: 'mid' })
  })

  it('keeps existing levels, including a manually promoted section', () => {
    const promoted: KnowledgeNode = { ...node('deep', 'root'), level: 'section', source: 'manual' }
    expect(assignMissingKnowledgeLevels([node('root', null), promoted])).toHaveLength(1)
  })

  it('handles a deleted parent without looping forever', () => {
    const updates = assignMissingKnowledgeLevels([node('orphan', 'missing')])
    expect(updates[0]).toMatchObject({ id: 'orphan', level: 'chapter' })
  })
})