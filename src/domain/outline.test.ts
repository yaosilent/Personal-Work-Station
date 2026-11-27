import { describe, expect, it } from 'vitest'
import { parseOutline } from '@/domain/outline'

describe('parseOutline', () => {
  it('maps markdown headings into chapters and sections', () => {
    const result = parseOutline(`# 第一章 线性表

说明文字不当作知识点。

## 顺序表
## 链表

# 第二章 树
## 二叉树
`)
    expect(result.nodes.map(({ title, level, chapterKey }) => ({ title, level, chapterKey }))).toEqual([
      { title: '第一章 线性表', level: 'chapter', chapterKey: null },
      { title: '顺序表', level: 'section', chapterKey: 'o1' },
      { title: '链表', level: 'section', chapterKey: 'o1' },
      { title: '第二章 树', level: 'chapter', chapterKey: null },
      { title: '二叉树', level: 'section', chapterKey: 'o4' },
    ])
    expect(result.warnings).toEqual([])
  })

  it('folds deeper markdown levels into sections with a warning', () => {
    const result = parseOutline('# 树\n## 二叉树\n### 中序遍历')
    expect(result.nodes.at(-1)).toMatchObject({ title: '中序遍历', level: 'section' })
    expect(result.warnings.join(' ')).toContain('折叠为小章节')
  })

  it('uses indentation for plain text and promotes orphan sections', () => {
    const result = parseOutline(`  开头就缩进的孤立项
线性表
  顺序表
  链表
树`)
    expect(result.nodes).toMatchObject([
      { title: '开头就缩进的孤立项', level: 'chapter' },
      { title: '线性表', level: 'chapter' },
      { title: '顺序表', level: 'section' },
      { title: '链表', level: 'section' },
      { title: '树', level: 'chapter' },
    ])
    expect(result.warnings.join(' ')).toContain('按大章节处理')
  })

  it('skips duplicates inside the same parent and ignores code fences', () => {
    const result = parseOutline('# 树\n## 二叉树\n## 二叉树\n```\n# 不是标题\n```')
    expect(result.nodes).toHaveLength(2)
    expect(result.warnings.join(' ')).toContain('重复')
  })

  it('returns nothing for blank or comment-only input', () => {
    expect(parseOutline('\n\n<!-- 只有注释 -->\n')).toEqual({ nodes: [], warnings: [] })
  })
})