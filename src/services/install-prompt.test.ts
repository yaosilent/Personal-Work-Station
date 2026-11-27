import { describe, expect, it, vi } from 'vitest'
import {
  getInstallState,
  initInstallPrompt,
  promptInstall,
  type InstallPromptEvent,
} from './install-prompt'

describe('install prompt bridge', () => {
  it('captures beforeinstallprompt even when settings is opened later', async () => {
    initInstallPrompt()
    expect(getInstallState().canInstall).toBe(false)

    const event = new Event('beforeinstallprompt') as InstallPromptEvent
    const prompt = vi.fn(async () => {})
    Object.defineProperty(event, 'prompt', { value: prompt })
    Object.defineProperty(event, 'userChoice', {
      value: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
    })

    window.dispatchEvent(event)

    expect(getInstallState().canInstall).toBe(true)
    await expect(promptInstall()).resolves.toBe('accepted')
    expect(prompt).toHaveBeenCalledOnce()
    expect(getInstallState().canInstall).toBe(false)
  })
})
