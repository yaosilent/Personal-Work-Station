import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastOptions {
  tone?: 'default' | 'error'
  action?: ToastAction
  duration?: number
}

interface ToastItem {
  id: number
  message: string
  tone: 'default' | 'error'
  action?: ToastAction
}

type ShowToast = (message: string, options?: ToastOptions) => void

const ToastContext = createContext<ShowToast | null>(null)

export function useToast(): ShowToast {
  const show = useContext(ToastContext)
  if (!show) throw new Error('useToast 必须在 ToastProvider 内使用')
  return show
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const counter = useRef(0)
  const timers = useRef(new Map<number, number>())

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
    const timer = timers.current.get(id)
    if (timer !== undefined) {
      window.clearTimeout(timer)
      timers.current.delete(id)
    }
  }, [])

  const show = useCallback<ShowToast>(
    (message, options = {}) => {
      const id = ++counter.current
      const item: ToastItem = {
        id,
        message,
        tone: options.tone ?? 'default',
        action: options.action,
      }
      // 最多同时展示 3 条，避免移动端遮挡操作区。
      setItems((prev) => [...prev.slice(-2), item])
      const ttl = options.duration ?? (options.action ? 5200 : 2800)
      const timer = window.setTimeout(() => dismiss(id), ttl)
      timers.current.set(id, timer)
    },
    [dismiss],
  )

  useEffect(() => {
    const activeTimers = timers.current
    return () => {
      activeTimers.forEach((timer) => window.clearTimeout(timer))
      activeTimers.clear()
    }
  }, [])

  const value = useMemo(() => show, [show])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`toast${item.tone === 'error' ? ' toast-error' : ''}`}>
            <span>{item.message}</span>
            {item.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  item.action?.onClick()
                  dismiss(item.id)
                }}
              >
                {item.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
