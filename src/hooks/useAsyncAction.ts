import { useCallback, useState } from 'react'

/** 统一处理按钮的 busy 状态，避免重复提交。 */
export function useAsyncAction() {
  const [busy, setBusy] = useState(false)

  const run = useCallback(async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    if (busy) return undefined
    setBusy(true)
    try {
      return await action()
    } finally {
      setBusy(false)
    }
  }, [busy])

  return { busy, run }
}
