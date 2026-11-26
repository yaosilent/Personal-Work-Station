import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db/db'
import { clearAllTables } from '@/db/db'
import {
  importParsedPlan,
  parseMarkdownPlan,
  resolveParsedTasks,
} from '@/services/markdown-import'

const sample = `# 2026-12-01
## 数据结构
- [ ] 复习二叉树遍历 | 25m | high | 09:00 | 二叉树遍历; 递归
- [x] 做 10 道遍历题 | 45 | 中
> 这行是备注，会被忽略

## 数学一
- [ ] 极限计算练习 | 40m | low | 20:00
`

describe('parseMarkdownPlan', () => {
  it('parses date, subjects, checkboxes and pipe metadata deterministically', () => {
    const parsed = parseMarkdownPlan(sample, { today: '2026-11-26' })
    expect(parsed.tasks).toHaveLength(3)
    expect(parsed.tasks[0]).toMatchObject({
      title: '复习二叉树遍历',
      date: '2026-12-01',
      subjectName: '数据结构',
      estimatedMinutes: 25,
      priority: 'high',
      startTime: '09:00',
      knowledgeTitles: ['二叉树遍历', '递归'],
      completed: false,
    })
    expect(parsed.tasks[1]).toMatchObject({ completed: true, priority: 'medium' })
    expect(parsed.tasks[2].subjectName).toBe('数学一')
    expect(parsed.issues.filter((issue) => issue.severity === 'error')).toHaveLength(0)
  })

  it('defaults to today and warns when no date heading exists', () => {
    const parsed = parseMarkdownPlan('- [ ] 只有任务', { today: '2026-11-26' })
    expect(parsed.tasks[0].date).toBe('2026-11-26')
    expect(parsed.issues.some((issue) => issue.message.includes('未找到日期标题'))).toBe(true)
  })

  it('skips duplicated tasks within the same file', () => {
    const parsed = parseMarkdownPlan(
      `# 2026-12-01
- [ ] 同一件事
- [ ] 同一件事
`,
      { today: '2026-11-26' },
    )
    expect(parsed.tasks).toHaveLength(1)
    expect(parsed.issues.some((issue) => issue.message.includes('文件内重复'))).toBe(true)
  })

  it('reports unknown lines but keeps good tasks', () => {
    const parsed = parseMarkdownPlan(
      `# 2026-12-01
随便写点什么
- [ ] 正经任务
`,
      { today: '2026-11-26' },
    )
    expect(parsed.tasks).toHaveLength(1)
    expect(parsed.issues.some((issue) => issue.line === 2)).toBe(true)
  })

  it('returns an error issue when there are no tasks', () => {
    const parsed = parseMarkdownPlan('# 2026-12-01\n## 数据结构\n', { today: '2026-11-26' })
    expect(parsed.tasks).toHaveLength(0)
    expect(parsed.issues.some((issue) => issue.severity === 'error')).toBe(true)
  })
})

describe('resolveParsedTasks', () => {
  it('marks duplicates against existing tasks and resolves knowledge by title', () => {
    const parsed = parseMarkdownPlan(sample, { today: '2026-11-26' })
    const resolved = resolveParsedTasks(parsed, {
      existingTasks: [{ title: '极限计算练习', date: '2026-12-01', subjectId: 'sub-math' }],
      subjects: [
        { id: 'sub-ds', name: '数据结构' },
        { id: 'sub-math', name: '数学一' },
      ],
      knowledgeNodes: [{ id: 'kn-1', subjectId: 'sub-ds', title: '二叉树遍历' }],
    })

    expect(resolved[0].knowledgeIds).toEqual(['kn-1'])
    expect(resolved[0].knowledgeProblems).toHaveLength(1)
    expect(resolved[0].duplicate).toBe(false)
    expect(resolved[2].duplicate).toBe(true)
  })
})

describe('importParsedPlan', () => {
  beforeEach(async () => {
    await clearAllTables()
  })

  it('creates tasks, missing subjects and a source plan in one import', async () => {
    const parsed = parseMarkdownPlan(sample, { today: '2026-11-26' })
    const resolved = resolveParsedTasks(parsed, {
      existingTasks: [],
      subjects: [],
      knowledgeNodes: [],
    })

    const result = await importParsedPlan(parsed, resolved, { createMissingSubjects: true })

    expect(result.created).toBe(3)
    expect(result.createdSubjects.sort()).toEqual(['数学一', '数据结构'].sort())
    expect(await db.tasks.count()).toBe(3)
    expect(await db.subjects.count()).toBe(2)
    expect(await db.plans.count()).toBe(1)

    const tasks = await db.tasks.toArray()
    expect(tasks.every((task) => task.source === 'markdown')).toBe(true)
    const done = tasks.find((task) => task.title === '做 10 道遍历题')
    expect(done?.status).toBe('done')

    const plan = await db.plans.toArray()
    expect(plan[0].rawText).toContain('# 2026-12-01')
    expect(plan[0].taskIds).toHaveLength(3)
  })

  it('refuses to import when every task is a duplicate', async () => {
    const parsed = parseMarkdownPlan('## 数据结构\n- [ ] 重复任务', { today: '2026-11-26' })
    const first = resolveParsedTasks(parsed, {
      existingTasks: [],
      subjects: [],
      knowledgeNodes: [],
    })
    await importParsedPlan(parsed, first)

    const second = resolveParsedTasks(parsed, {
      existingTasks: await db.tasks.toArray(),
      subjects: await db.subjects.toArray(),
      knowledgeNodes: [],
    })
    await expect(importParsedPlan(parsed, second)).rejects.toThrow('已经存在')
    expect(await db.tasks.count()).toBe(1)
  })
})
