import { appendChange, CHANGE_LOG_TABLES } from '@/db/change-log'
import { db } from '@/db/db'
import { createId } from '@/db/id'
import { createTask } from '@/db/repositories/tasks'
import { AppError } from '@/utils/errors'
import { formatDateHeading, toDateKey, todayKey } from '@/utils/date'
import type { ISODate, Plan, TaskPriority } from '@/types/domain'

/**
 * 确定性 Markdown 计划解析（不依赖任何模型）。
 *
 * 约定语法：
 *   # 2026-11-27              ← 日期标题，可省略（默认今天）
 *   ## 数据结构                ← 科目标题，作用于后续任务
 *   - [ ] 二叉树遍历 | 25m | high | 09:00 | 遍历; 递归
 *   - [x] 已完成的任务
 *
 * 管道参数依次为：预计分钟、优先级、开始时间、知识点标题。
 * 无法识别的行只产生 warning，不阻断导入。
 */

export interface ParsedTask {
  tempId: string
  title: string
  date: ISODate
  subjectName: string | null
  estimatedMinutes: number | null
  priority: TaskPriority
  startTime: string | null
  knowledgeTitles: string[]
  completed: boolean
  line: number
}

export interface ParseIssue {
  line: number
  message: string
  severity: 'warning' | 'error'
}

export interface ParsedPlan {
  tasks: ParsedTask[]
  issues: ParseIssue[]
  rawText: string
  sourceName: string
}

export interface ParseOptions {
  today?: ISODate
  sourceName?: string
}

const DATE_HEADING = /^#\s*(.+)$/
const SUBJECT_HEADING = /^#{2,6}\s*(.+)$/
const TASK_LINE = /^\s*[-*+]\s+(?:\[([ xX])\]\s+)?(.+)$/
const FULL_DATE = /(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})/
const MONTH_DAY = /(\d{1,2})\s*月\s*(\d{1,2})\s*日?/
const CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)$/

const PRIORITY_ALIASES: Record<string, TaskPriority> = {
  high: 'high',
  medium: 'medium',
  low: 'low',
  高: 'high',
  中: 'medium',
  低: 'low',
  高优先级: 'high',
  中优先级: 'medium',
  低优先级: 'low',
}

function toISODate(year: number, month: number, day: number): ISODate | null {
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null
  }
  return toDateKey(date)
}

function parseDateHeading(text: string, fallbackYear: number): ISODate | null {
  const full = FULL_DATE.exec(text)
  if (full) return toISODate(Number(full[1]), Number(full[2]), Number(full[3]))
  const monthDay = MONTH_DAY.exec(text)
  if (monthDay) return toISODate(fallbackYear, Number(monthDay[1]), Number(monthDay[2]))
  return null
}

function parsePipeMetadata(raw: string): {
  title: string
  estimatedMinutes: number | null
  priority: TaskPriority
  startTime: string | null
  knowledgeTitles: string[]
  problems: string[]
} {
  const [titlePart, ...params] = raw.split('|').map((part) => part.trim())
  const problems: string[] = []
  let estimatedMinutes: number | null = null
  let priority: TaskPriority = 'medium'
  let startTime: string | null = null
  let knowledgeTitles: string[] = []

  if (params[0]) {
    const match = /^(\d{1,4})\s*(?:m|min|分钟)?$/i.exec(params[0])
    if (match) {
      const minutes = Number(match[1])
      if (minutes >= 1 && minutes <= 1440) estimatedMinutes = minutes
      else problems.push(`预计时长 ${minutes} 分钟超出 1–1440 范围，已忽略`)
    } else {
      problems.push(`无法识别预计时长“${params[0]}”，已忽略`)
    }
  }

  if (params[1]) {
    const normalized = params[1].toLowerCase()
    const mapped = PRIORITY_ALIASES[normalized]
    if (mapped) priority = mapped
    else problems.push(`无法识别优先级“${params[1]}”，按中优先级处理`)
  }

  if (params[2]) {
    if (CLOCK.test(params[2])) startTime = params[2].padStart(5, '0')
    else problems.push(`无法识别开始时间“${params[2]}”，已忽略`)
  }

  if (params[3]) {
    knowledgeTitles = params[3]
      .split(/[;；,，、]/)
      .map((item) => item.trim())
      .filter(Boolean)
  }

  return {
    title: titlePart,
    estimatedMinutes,
    priority,
    startTime,
    knowledgeTitles,
    problems,
  }
}

export function parseMarkdownPlan(rawText: string, options: ParseOptions = {}): ParsedPlan {
  const today = options.today ?? todayKey()
  const fallbackYear = Number(today.slice(0, 4))
  const issues: ParseIssue[] = []
  const tasks: ParsedTask[] = []

  let currentDate = today
  let currentSubject: string | null = null
  let sawDateHeading = false
  const seenKeys = new Set<string>()

  const lines = rawText.replace(/\r\n?/g, '\n').split('\n')

  lines.forEach((line, index) => {
    const lineNumber = index + 1
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('>') || trimmed.startsWith('<!--')) return

    const topHeading = DATE_HEADING.exec(trimmed)
    if (topHeading) {
      const parsedDate = parseDateHeading(topHeading[1], fallbackYear)
      if (parsedDate) {
        currentDate = parsedDate
        sawDateHeading = true
        currentSubject = null
        return
      }
      // 一级标题不是日期：当作普通说明，继续尝试二级标题规则。
    }

    const subjectHeading = SUBJECT_HEADING.exec(trimmed)
    if (subjectHeading) {
      currentSubject = subjectHeading[1].trim()
      return
    }

    const taskMatch = TASK_LINE.exec(trimmed)
    if (taskMatch) {
      const completed = taskMatch[1] !== undefined && taskMatch[1].toLowerCase() === 'x'
      const { title, estimatedMinutes, priority, startTime, knowledgeTitles, problems } =
        parsePipeMetadata(taskMatch[2])

      if (!title) {
        issues.push({ line: lineNumber, message: '任务标题为空，已跳过', severity: 'warning' })
        return
      }
      if (title.length > 120) {
        issues.push({
          line: lineNumber,
          message: `标题超过 120 字，已截断：“${title.slice(0, 20)}…”`,
          severity: 'warning',
        })
      }
      for (const problem of problems) {
        issues.push({ line: lineNumber, message: problem, severity: 'warning' })
      }

      const key = `${currentDate}|${currentSubject ?? ''}|${title}`
      if (seenKeys.has(key)) {
        issues.push({
          line: lineNumber,
          message: `文件内重复任务“${title}”，已跳过`,
          severity: 'warning',
        })
        return
      }
      seenKeys.add(key)

      tasks.push({
        tempId: `line-${lineNumber}`,
        title: title.slice(0, 120),
        date: currentDate,
        subjectName: currentSubject,
        estimatedMinutes,
        priority,
        startTime,
        knowledgeTitles,
        completed,
        line: lineNumber,
      })
      return
    }

    if (trimmed.startsWith('#')) {
      issues.push({
        line: lineNumber,
        message: `无法识别标题“${trimmed}”，已忽略`,
        severity: 'warning',
      })
      return
    }

    issues.push({
      line: lineNumber,
      message: `无法识别的行，已忽略：“${trimmed.slice(0, 40)}”`,
      severity: 'warning',
    })
  })

  if (!sawDateHeading && tasks.length > 0) {
    issues.push({
      line: 1,
      message: `未找到日期标题，全部任务按今天（${formatDateHeading(today)}）导入`,
      severity: 'warning',
    })
  }
  if (tasks.length === 0) {
    issues.push({
      line: 1,
      message: '没有解析到任何任务。请使用“- [ ] 任务标题”的列表格式。',
      severity: 'error',
    })
  }

  return {
    tasks,
    issues,
    rawText,
    sourceName: options.sourceName ?? '粘贴的 Markdown',
  }
}

export interface ImportOptions {
  planTitle?: string
  createMissingSubjects?: boolean
}

export interface ImportResult {
  planId: string
  createdTaskIds: string[]
  created: number
  skipped: number
  createdSubjects: string[]
  issues: string[]
}

export interface ImportPreviewContext {
  existingTasks: Array<{ title: string; date: ISODate | null; subjectId: string | null }>
  subjects: Array<{ id: string; name: string }>
  knowledgeNodes: Array<{ id: string; subjectId: string; title: string }>
}

export interface ResolvedTask {
  task: ParsedTask
  subjectId: string | null
  subjectName: string | null
  missingSubject: boolean
  knowledgeIds: string[]
  knowledgeProblems: string[]
  duplicate: boolean
}

function duplicateKey(title: string, date: ISODate | null, subjectId: string | null): string {
  return `${date ?? ''}|${subjectId ?? ''}|${title.trim()}`
}

/** 为预览面板解析科目/知识点，并标出重复任务。纯函数，方便测试。 */
export function resolveParsedTasks(
  parsed: ParsedPlan,
  context: ImportPreviewContext,
): ResolvedTask[] {
  const subjectByName = new Map(context.subjects.map((subject) => [subject.name, subject]))
  const existing = new Set(
    context.existingTasks.map((task) => duplicateKey(task.title, task.date, task.subjectId)),
  )
  const used = new Set<string>()

  return parsed.tasks.map((task) => {
    const subject = task.subjectName ? subjectByName.get(task.subjectName) : undefined
    const subjectId = subject?.id ?? null
    const key = duplicateKey(task.title, task.date, subjectId)
    const duplicate = existing.has(key) || used.has(key)
    used.add(key)

    const bank = subjectId
      ? context.knowledgeNodes.filter((node) => node.subjectId === subjectId)
      : context.knowledgeNodes
    const knowledgeIds: string[] = []
    const knowledgeProblems: string[] = []
    for (const title of task.knowledgeTitles) {
      const matches = bank.filter((node) => node.title === title)
      if (matches.length === 1) knowledgeIds.push(matches[0].id)
      else if (matches.length === 0) knowledgeProblems.push(`没有找到知识点“${title}”`)
      else knowledgeProblems.push(`知识点“${title}”重名，未自动关联`)
    }

    return {
      task,
      subjectId,
      subjectName: task.subjectName,
      missingSubject: Boolean(task.subjectName && !subject),
      knowledgeIds,
      knowledgeProblems,
      duplicate,
    }
  })
}

export async function importParsedPlan(
  parsed: ParsedPlan,
  resolved: ResolvedTask[],
  options: ImportOptions = {},
): Promise<ImportResult> {
  if (parsed.tasks.length === 0) throw new AppError('没有可导入的任务')
  if (!resolved.some((item) => !item.duplicate)) {
    throw new AppError('这些任务已经存在，没有需要新增的内容')
  }

  return db.transaction('rw', db.plans, db.subjects, db.tasks, ...CHANGE_LOG_TABLES, async (tx) => {
    const subjects = await db.subjects.filter((subject) => subject.deletedAt === null).toArray()
    const subjectByName = new Map(subjects.map((subject) => [subject.name, subject]))
    const createdSubjects: string[] = []
    const issues: string[] = []
    const createdTaskIds: string[] = []
    let skipped = 0

    const subjectIdFor = (name: string | null): string | null => {
      if (!name) return null
      const existing = subjectByName.get(name)
      if (existing) return existing.id
      if (options.createMissingSubjects === false) return null
      const now = Date.now()
      const subject = {
        id: createId('sub'),
        name,
        color: '#2f5d50',
        description: '',
        order: subjectByName.size,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      }
      subjectByName.set(name, subject)
      createdSubjects.push(name)
      return subject.id
    }

    for (const item of resolved) {
      if (item.duplicate) {
        skipped += 1
        continue
      }
      const subjectId = subjectIdFor(item.task.subjectName)
      if (item.task.subjectName && !subjectId) {
        skipped += 1
        issues.push(`跳过“${item.task.title}”：科目“${item.task.subjectName}”不存在且未允许新建`)
        continue
      }
      const task = await createTask(
        {
          title: item.task.title,
          description: '',
          subjectId,
          date: item.task.date,
          startTime: item.task.startTime,
          estimatedMinutes: item.task.estimatedMinutes,
          priority: item.task.priority,
          knowledgeIds: item.knowledgeIds,
        },
        { source: 'markdown' },
      )
      if (item.task.completed) {
        await db.tasks.put({
          ...task,
          status: 'done',
          completedAt: Date.now(),
          updatedAt: Date.now(),
        })
        await appendChange(tx, 'tasks', task.id, 'update')
      }
      createdTaskIds.push(task.id)
    }

    if (createdSubjects.length > 0) {
      const all = Array.from(subjectByName.values())
      const newSubjects = all.filter((subject) => createdSubjects.includes(subject.name))
      await db.subjects.bulkPut(newSubjects)
      for (const subject of newSubjects) {
        await appendChange(tx, 'subjects', subject.id, 'create')
      }
    }

    const now = Date.now()
    const plan: Plan = {
      id: createId('plan'),
      title:
        options.planTitle?.trim() ||
        `Markdown 导入 · ${formatDateHeading(parsed.tasks[0]?.date ?? todayKey())}`,
      sourceName: parsed.sourceName,
      rawText: parsed.rawText,
      importedAt: now,
      taskIds: createdTaskIds,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    await db.plans.add(plan)
    await appendChange(tx, 'plans', plan.id, 'create')

    return {
      planId: plan.id,
      createdTaskIds,
      created: createdTaskIds.length,
      skipped,
      createdSubjects,
      issues,
    }
  })
}

export const MARKDOWN_TEMPLATE = `# ${todayKey()}
## 数据结构
- [ ] 复习二叉树遍历 | 25m | high | 09:00 | 二叉树遍历
- [ ] 做 10 道遍历题 | 45m | medium | 10:00

## 数学一
- [ ] 极限计算练习 | 40m | high | 20:00`

export const MARKDOWN_SYNTAX_HELP = [
  '用 # 日期 设置后续任务的日期，可省略（默认今天）',
  '用 ## 科目 设置后续任务的科目，不存在时会提示新建',
  '任务写成 - [ ] 标题，已完成写 - [x] 标题',
  '可选参数：| 分钟 | high/medium/low | HH:mm | 知识点1; 知识点2',
]
