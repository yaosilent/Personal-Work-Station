#!/usr/bin/env node
/**
 * 追加一条变更记录到 CHANGELOG.md。
 * 用法：npm run log -- "这次改了什么，为什么"
 * 说明：只追加、不修改历史；最新条目排在标记下方。
 */
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const file = join(root, 'CHANGELOG.md')
const marker = '<!-- changelog:entries -->'

const message = process.argv.slice(2).join(' ').trim()
if (!message) {
  console.error('用法：npm run log -- "一句话说明本次迭代"')
  process.exit(1)
}

const now = new Date()
const date = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(now)
const time = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
}).format(now)

let branch = ''
try {
  branch = execSync('git rev-parse --abbrev-ref HEAD', {
    cwd: root,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
    .toString()
    .trim()
} catch {
  // 尚未 git init 时静默跳过
}

const heading = `## ${date.replaceAll('/', '-')}`
const entry =
  [
    `### ${time} · ${message}`,
    branch && branch !== 'HEAD' ? `- 分支：\`${branch}\`` : '',
  ]
    .filter(Boolean)
    .join('\n') + '\n'

const current = readFileSync(file, 'utf8')
if (!current.includes(marker)) {
  console.error(`CHANGELOG.md 缺少标记 ${marker}`)
  process.exit(1)
}

const [before, after = ''] = current.split(marker)
const rest = after.replace(/^\s*\n/, '')
const hasSameDay = rest.startsWith(heading)

let next
if (hasSameDay) {
  // 当天已有条目：把新条目插到当天标题下方，保持最新在上
  const lines = rest.split('\n')
  const insertAt = lines.findIndex((line) => line.startsWith('### '))
  if (insertAt === -1) {
    next = `${before}${marker}\n\n${heading}\n\n${entry}\n${rest}`
  } else {
    lines.splice(insertAt, 0, `${entry}\n`)
    next = `${before}${marker}\n\n${lines.join('\n')}`
  }
} else {
  next = `${before}${marker}\n\n${heading}\n\n${entry}\n${rest}`
}

writeFileSync(file, next.replace(/\n{3,}/g, '\n\n'))
console.log(`已追加：${date.replaceAll('/', '-')} ${time} · ${message}`)
