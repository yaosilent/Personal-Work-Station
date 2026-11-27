import { useEffect, useRef } from 'react'
import { useToast } from '@/components/ui/Toast'
import { usePwaUpdate } from '@/hooks/usePwaUpdate'
import { applyPwaUpdate } from '@/services/pwa-update'

/**
 * 全局更新提示：只负责展示，状态来自 services/pwa-update。
 * 提示 15 秒后自动收起；设置页仍会保留「有新版本」状态，可再次刷新。
 */
export function PwaUpdatePrompt() {
  const toast = useToast()
  const { needRefresh, offlineReady } = usePwaUpdate()
  const showedRefresh = useRef(false)
  const showedOffline = useRef(false)

  useEffect(() => {
    if (needRefresh && !showedRefresh.current) {
      showedRefresh.current = true
      toast('有新版本可用', {
        duration: 15000,
        action: {
          label: '立即刷新',
          onClick: () => {
            void applyPwaUpdate()
          },
        },
      })
    }
    if (!needRefresh) showedRefresh.current = false
  }, [needRefresh, toast])

  useEffect(() => {
    if (offlineReady && !showedOffline.current) {
      showedOffline.current = true
      toast('已缓存应用，可离线使用')
    }
  }, [offlineReady, toast])

  return null
}