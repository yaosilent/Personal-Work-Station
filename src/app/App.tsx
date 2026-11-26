import { lazy, Suspense, useEffect } from 'react'
import { HashRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AppErrorBoundary } from '@/components/layout/AppErrorBoundary'
import { AppShell } from '@/components/layout/AppShell'
import { ToastProvider } from '@/components/ui/Toast'

const TodayPage = lazy(() =>
  import('@/features/today/TodayPage').then((module) => ({ default: module.TodayPage })),
)
const PlannerPage = lazy(() =>
  import('@/features/planner/PlannerPage').then((module) => ({ default: module.PlannerPage })),
)
const KnowledgePage = lazy(() =>
  import('@/features/knowledge/KnowledgePage').then((module) => ({ default: module.KnowledgePage })),
)
const ReviewPage = lazy(() =>
  import('@/features/review/ReviewPage').then((module) => ({ default: module.ReviewPage })),
)
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((module) => ({ default: module.SettingsPage })),
)
const NotFoundPage = lazy(() =>
  import('@/pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage })),
)

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [pathname])
  return null
}

function RouteFallback() {
  return (
    <div className="route-loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      正在打开页面…
    </div>
  )
}

export function App() {
  return (
    <AppErrorBoundary>
      <ToastProvider>
        <HashRouter>
          <ScrollToTop />
          <AppShell>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route path="/" element={<TodayPage />} />
                <Route path="/plan" element={<PlannerPage />} />
                <Route path="/knowledge" element={<KnowledgePage />} />
                <Route path="/review" element={<ReviewPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </AppShell>
        </HashRouter>
      </ToastProvider>
    </AppErrorBoundary>
  )
}
