import { registerSW } from 'virtual:pwa-register'

/**
 * PWA 更新事件的唯一事实来源。
 *
 * 为什么需要单独的事件通道：
 * - Service Worker 的 `waiting` 事件可能在懒加载页面之前触发，页面内监听会丢事件；
 * - 设置页与全局 Toast 都要订阅同一份状态，不能各自注册 SW。
 *
 * 约束：
 * - 只在生产构建调用 `registerSW`（devOptions.enabled=false）；
 * - 使用 prompt 模式，绝不自动 skipWaiting，避免旧页面混用新旧 chunk；
 * - 用户确认后才通过 `applyPwaUpdate()` 发送 skipWaiting 并刷新。
 */

export interface PwaUpdateState {
  needRefresh: boolean
  offlineReady: boolean
}

type Listener = () => void

const CHECK_INTERVAL = 5 * 60 * 1000

let state: PwaUpdateState = { needRefresh: false, offlineReady: false }
let updateServiceWorker: ((reloadPage?: boolean) => Promise<void>) | null = null
let initialized = false
const listeners = new Set<Listener>()

function emit(patch: Partial<PwaUpdateState>): void {
  const next = { ...state, ...patch }
  if (next.needRefresh === state.needRefresh && next.offlineReady === state.offlineReady) return
  state = next
  for (const listener of listeners) listener()
}

/** 必须在应用入口调用一次，早于 React 挂载。 */
export function initPwaUpdate(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true
  if (!import.meta.env.PROD) return

  updateServiceWorker = registerSW({
    immediate: true,
    onNeedRefresh() {
      emit({ needRefresh: true })
    },
    onOfflineReady() {
      emit({ offlineReady: true })
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return
      const check = () => {
        if (navigator.onLine) void registration.update()
      }
      // 长时间停留的标签页也能发现新版本；可见时立即补一次检查。
      window.setInterval(check, CHECK_INTERVAL)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
    },
  })
}

export function subscribePwaUpdate(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getPwaUpdateState(): PwaUpdateState {
  return state
}

/** 用户确认更新：发送 skipWaiting，SW 接管后由 workbox-window 触发刷新。 */
export async function applyPwaUpdate(): Promise<void> {
  await updateServiceWorker?.(true)
}

/** 只隐藏本次提示，不改变已安装的 SW。 */
export function dismissPwaUpdate(): void {
  emit({ needRefresh: false })
}