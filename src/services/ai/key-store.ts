/**
 * BYOK 密钥只保存在当前标签页的 sessionStorage：
 * - 不进入 IndexedDB / .studybox / 日志；
 * - 关闭标签页即失效，用户可随时清除；
 * - 这不是“安全存储”，只是降低长期留存风险。
 */
const AI_KEY_STORAGE = 'study-desk.ai.byok'
let memoryKey = ''

export function readAiKey(): string {
  try {
    return sessionStorage.getItem(AI_KEY_STORAGE) ?? memoryKey
  } catch {
    return memoryKey
  }
}

export function saveAiKey(key: string): void {
  const trimmed = key.trim()
  memoryKey = trimmed
  try {
    if (trimmed) sessionStorage.setItem(AI_KEY_STORAGE, trimmed)
    else sessionStorage.removeItem(AI_KEY_STORAGE)
  } catch {
    // 隐私模式可能禁用 sessionStorage；memoryKey 仍在本次页面会话内有效。
  }
}

export function clearAiKey(): void {
  memoryKey = ''
  try {
    sessionStorage.removeItem(AI_KEY_STORAGE)
  } catch {
    // 同上，忽略。
  }
}
