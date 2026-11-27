export interface InstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt: () => Promise<void>
}

export interface InstallState {
  canInstall: boolean
  installed: boolean
  standalone: boolean
}

type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable' | 'error'

let promptEvent: InstallPromptEvent | null = null
let installed = false
let initialized = false
const listeners = new Set<() => void>()

let state: InstallState = {
  canInstall: false,
  installed: false,
  standalone: false,
}

function isStandalone() {
  if (typeof window === 'undefined') return false
  const displayStandalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return displayStandalone || iosStandalone
}

function refresh() {
  const next: InstallState = {
    canInstall: promptEvent !== null,
    installed,
    standalone: isStandalone(),
  }
  if (
    next.canInstall === state.canInstall &&
    next.installed === state.installed &&
    next.standalone === state.standalone
  ) {
    return
  }
  state = next
  for (const listener of listeners) listener()
}

/**
 * Must be called once from the app entry, before React mounts.
 * `beforeinstallprompt` can fire before the lazy Settings chunk is loaded,
 * so listening inside the settings page would lose the event.
 */
export function initInstallPrompt() {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    promptEvent = event as InstallPromptEvent
    refresh()
  })

  window.addEventListener('appinstalled', () => {
    promptEvent = null
    installed = true
    refresh()
  })

  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', refresh)
  refresh()
}

export function subscribeInstallPrompt(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getInstallState() {
  return state
}

export async function promptInstall(): Promise<InstallOutcome> {
  if (!promptEvent) return 'unavailable'
  try {
    await promptEvent.prompt()
    const choice = await promptEvent.userChoice
    promptEvent = null
    refresh()
    return choice.outcome
  } catch {
    promptEvent = null
    refresh()
    return 'error'
  }
}
