import { useContext } from 'react'
import { ToastContext, type ShowToast } from '@/components/ui/toast-context'

export function useToast(): ShowToast {
  const show = useContext(ToastContext)
  if (!show) throw new Error('useToast 必须在 ToastProvider 内使用')
  return show
}