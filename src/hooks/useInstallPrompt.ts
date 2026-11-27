import { useSyncExternalStore } from 'react'
import { getInstallState, promptInstall, subscribeInstallPrompt } from '@/services/install-prompt'

export function useInstallPrompt() {
  const state = useSyncExternalStore(subscribeInstallPrompt, getInstallState, getInstallState)
  return { ...state, promptInstall }
}
