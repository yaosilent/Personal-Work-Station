import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { initInstallPrompt } from '@/services/install-prompt'
import { initPwaUpdate } from '@/services/pwa-update'
import '@/styles/index.css'

initInstallPrompt()
initPwaUpdate()

const container = document.getElementById('root')
if (!container) throw new Error('找不到 #root 挂载点')

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
