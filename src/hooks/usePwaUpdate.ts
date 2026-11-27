import { useSyncExternalStore } from 'react'
import { getPwaUpdateState, subscribePwaUpdate } from '@/services/pwa-update'

export function usePwaUpdate() {
  return useSyncExternalStore(subscribePwaUpdate, getPwaUpdateState, getPwaUpdateState)
}