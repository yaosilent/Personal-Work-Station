import { getSetting, setSetting, SETTING_KEYS } from '@/db/repositories/settings'
import { AppError } from '@/utils/errors'

/** 存储上限：够写清楚偏好，又不至于把 prompt 撑爆。 */
export const AI_MEMORY_MAX_CHARS = 4000
/** 注入 prompt 时只取前面一段，避免记忆挤占题目/知识点内容。 */
export const AI_MEMORY_PROMPT_LIMIT = 1200

export const AI_MEMORY_TONES = ['concise', 'warm', 'strict'] as const
export type AiMemoryTone = (typeof AI_MEMORY_TONES)[number]

export const AI_MEMORY_TONE_LABELS: Record<AiMemoryTone, string> = {
  concise: '简洁直接',
  warm: '温和鼓励',
  strict: '严格督促',
}

export interface AiMemorySubjectWeight {
  subjectId: string
  name: string
  /** 0–10；只影响 AI 建议的侧重，不参与任何统计口径。 */
  weight: number
}

export interface AiMemory {
  /** 每天可用学习分钟数；null 表示未填写。 */
  dailyMinutes: number | null
  /** 不学的日子，例如「周六、周日」。 */
  restDays: string
  examName: string
  /** YYYY-MM-DD；null 表示未填写。 */
  examDate: string | null
  tone: AiMemoryTone
  subjectWeights: AiMemorySubjectWeight[]
  notes: string
}

export function emptyAiMemory(): AiMemory {
  return {
    dailyMinutes: null,
    restDays: '',
    examName: '',
    examDate: null,
    tone: 'concise',
    subjectWeights: [],
    notes: '',
  }
}

/** 序列化成可读 Markdown：导出 memory.md 与设置页预览共用同一份文本。 */
export function serializeAiMemory(memory: AiMemory): string {
  const lines: string[] = ['# AI 记忆', '', '> 只供 AI 参考的长期偏好，不参与完成率/掌握度统计。', '']
  lines.push(`- 每天可用时长：${memory.dailyMinutes ? `${memory.dailyMinutes} 分钟` : '未填写'}`)
  lines.push(`- 不学的日子：${memory.restDays.trim() || '未填写'}`)
  lines.push(
    `- 目标考试：${
      memory.examName.trim()
        ? `${memory.examName.trim()}${memory.examDate ? `（${memory.examDate}）` : ''}`
        : '未填写'
    }`,
  )
  lines.push(`- 语气偏好：${AI_MEMORY_TONE_LABELS[memory.tone]}`)

  const weights = memory.subjectWeights.filter((item) => item.weight > 0)
  lines.push('', '## 科目权重')
  if (weights.length === 0) {
    lines.push('（未设置）')
  } else {
    for (const item of weights) {
      lines.push(`- ${item.name}：${item.weight}`)
    }
  }

  if (memory.notes.trim()) {
    lines.push('', '## 备注', memory.notes.trim())
  }

  return `${lines.join('\n')}\n`
}

/**
 * 宽容解析：用户可能手工改过 Markdown，认不出的行放进备注，不丢内容。
 * 无法解析的字段按未填写处理，绝不因为格式问题报错。
 */
export function parseAiMemory(raw: string): AiMemory {
  const memory = emptyAiMemory()
  const notes: string[] = []
  let inNotes = false

  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const trimmed = line.trim()
    if (/^##\s*备注/.test(trimmed)) {
      inNotes = true
      continue
    }
    if (/^##\s*科目权重/.test(trimmed)) {
      inNotes = false
      continue
    }
    if (trimmed.startsWith('#')) continue
    if (!trimmed || trimmed.startsWith('>')) continue

    if (inNotes) {
      notes.push(line)
      continue
    }

    const minutes = /^[-*]\s*每天可用时长[:：]\s*(\d{1,3})\s*分钟/.exec(trimmed)
    if (minutes) {
      memory.dailyMinutes = Number(minutes[1])
      continue
    }
    const restDays = /^[-*]\s*不学的日子[:：]\s*(.+)$/.exec(trimmed)
    if (restDays) {
      const value = restDays[1].trim()
      memory.restDays = value === '未填写' ? '' : value
      continue
    }
    const exam = /^[-*]\s*目标考试[:：]\s*(.+)$/.exec(trimmed)
    if (exam) {
      const value = exam[1].trim()
      const dated = /^(.*?)[（(](\d{4}-\d{2}-\d{2})[）)]$/.exec(value)
      if (dated) {
        memory.examName = dated[1].trim()
        memory.examDate = dated[2]
      } else if (value !== '未填写') {
        memory.examName = value
      }
      continue
    }
    const tone = /^[-*]\s*语气偏好[:：]\s*(.+)$/.exec(trimmed)
    if (tone) {
      const value = tone[1].trim()
      const hit = AI_MEMORY_TONES.find((item) => AI_MEMORY_TONE_LABELS[item] === value)
      if (hit) memory.tone = hit
      continue
    }
    const weight = /^[-*]\s*(.+?)[:：]\s*(\d{1,2})\s*$/.exec(trimmed)
    if (weight) {
      memory.subjectWeights.push({
        subjectId: `legacy-${memory.subjectWeights.length}`,
        name: weight[1].trim(),
        weight: Math.min(10, Number(weight[2])),
      })
      continue
    }
    // 认不出的内容保留到备注，避免用户手写的东西被悄悄丢掉。
    notes.push(line)
  }

  memory.notes = notes.join('\n').trim()
  return memory
}

export async function getAiMemoryText(): Promise<string> {
  const raw = await getSetting<string>(SETTING_KEYS.aiMemory, '')
  return typeof raw === 'string' ? raw : ''
}

export async function saveAiMemoryText(text: string): Promise<void> {
  if (text.length > AI_MEMORY_MAX_CHARS) {
    throw new AppError(`AI 记忆最多 ${AI_MEMORY_MAX_CHARS} 字，请精简后再保存`)
  }
  await setSetting(SETTING_KEYS.aiMemory, text)
}

export async function getAiMemory(): Promise<AiMemory> {
  return parseAiMemory(await getAiMemoryText())
}

export async function saveAiMemory(memory: AiMemory): Promise<void> {
  await saveAiMemoryText(serializeAiMemory(memory))
}

/**
 * 供 AI 请求使用的只读片段；空记忆返回空串，避免向模型注入无关内容。
 * AI 永远不会写回这个设置——所有写操作都来自设置页的人工确认。
 */
export async function buildAiMemoryBlock(): Promise<string> {
  const text = (await getAiMemoryText()).trim()
  if (!text) return ''
  return [
    '',
    '## 我的学习记忆（只读，不得修改或假定更多信息）',
    text.slice(0, AI_MEMORY_PROMPT_LIMIT),
  ].join('\n')
}