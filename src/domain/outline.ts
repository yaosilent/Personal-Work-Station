/**
 * 大纲文本解析：Markdown 标题或纯文本缩进，只产出两层草稿（大章节 / 小章节）。
 *
 * 解析只是准备工作：不写库、不推断掌握度、不自动确认；
 * 用户必须在预览里逐条确认后才调用 `importOutline`。
 */

export type OutlineLevel = 'chapter' | 'section'

export interface OutlineDraftNode {
  /** 本次解析内的临时 key，用于草稿里表达父级关系。 */
  key: string
  title: string
  level: OutlineLevel
  /** 仅小章节有值：所属大章节的临时 key。 */
  chapterKey: string | null
  line: number
}

export interface OutlineParseResult {
  nodes: OutlineDraftNode[]
  warnings: string[]
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/
const BULLET = /^(\s*)(?:[-*•·]|\d+[.)、]|[一二三四五六七八九十]+[、.)])\s+(.*)$/

function normalizeTitle(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/[：:]\s*$/, '')
    .trim()
}

export function normalizeOutlineTitle(title: string): string {
  return normalizeTitle(title).toLowerCase()
}

/** 解析并折叠成两层；无法判断层级的行会降级为大章节并给出提示。 */
export function parseOutline(text: string): OutlineParseResult {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const warnings: string[] = []
  const nodes: OutlineDraftNode[] = []
  const seen = new Set<string>()

  let currentChapterKey: string | null = null
  let inFence = false
  let inComment = false
  let index = 0

  const push = (title: string, level: OutlineLevel, line: number) => {
    const normalized = normalizeTitle(title)
    if (!normalized) return
    const dedupeKey = `${currentChapterKey ?? 'root'}::${level}::${normalized.toLowerCase()}`
    if (seen.has(dedupeKey)) {
      warnings.push(`第 ${line} 行：“${normalized}”与前面重复，已跳过。`)
      return
    }
    seen.add(dedupeKey)
    index += 1
    const key = `o${index}`
    if (level === 'chapter') {
      currentChapterKey = key
      nodes.push({ key, title: normalized, level, chapterKey: null, line })
      return
    }
    nodes.push({ key, title: normalized, level, chapterKey: currentChapterKey, line })
  }

  const isMarkdown = lines.some((line) => HEADING.test(line))

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const lineNo = i + 1
    const trimmed = raw.trim()
    if (inComment) {
      if (trimmed.includes('-->')) inComment = false
      continue
    }
    if (trimmed.startsWith('<!--')) {
      if (!trimmed.includes('-->')) inComment = true
      continue
    }
    if (trimmed.startsWith('```')) {
      inFence = !inFence
      continue
    }
    if (inFence || !trimmed) continue

    if (isMarkdown) {
      const heading = HEADING.exec(raw)
      if (!heading) {
        // 非标题行（说明文字、分隔符）不当作知识点。
        continue
      }
      const depth = heading[1].length
      if (depth === 1) {
        push(heading[2], 'chapter', lineNo)
      } else if (depth === 2) {
        if (!currentChapterKey) {
          warnings.push(`第 ${lineNo} 行：小章节没有上级大章节，已按大章节处理。`)
          push(heading[2], 'chapter', lineNo)
        } else {
          push(heading[2], 'section', lineNo)
        }
      } else {
        if (!currentChapterKey) {
          warnings.push(`第 ${lineNo} 行：没有上级大章节，已按大章节处理。`)
          push(heading[2], 'chapter', lineNo)
        } else {
          warnings.push(`第 ${lineNo} 行：更深的层级已折叠为小章节。`)
          push(heading[2], 'section', lineNo)
        }
      }
      continue
    }

    const bullet = BULLET.exec(raw)
    const indent = bullet
      ? bullet[1].replace(/\t/g, '  ').length
      : (raw.match(/^[ \t]*/)?.[0].replace(/\t/g, '  ').length ?? 0)
    const title = bullet ? bullet[2] : trimmed
    if (indent >= 2) {
      if (!currentChapterKey) {
        warnings.push(`第 ${lineNo} 行：缩进项没有上级大章节，已按大章节处理。`)
        push(title, 'chapter', lineNo)
      } else {
        push(title, 'section', lineNo)
      }
    } else {
      push(title, 'chapter', lineNo)
    }
  }

  return { nodes, warnings }
}