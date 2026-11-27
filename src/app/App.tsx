import { lazy, Suspense, useEffect } from 'react'
import { HashRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AppErrorBoundary } from '@/components/layout/AppErrorBoundary'
import { AppShell } from '@/components/layout/AppShell'
import { PageErrorBoundary } from '@/components/layout/PageErrorBoundary'
import { PwaUpdatePrompt } from '@/components/layout/PwaUpdatePrompt'
import { ToastProvider } from '@/components/ui/Toast'

const loadTodayPage = () =>
  import('@/features/today/TodayPage').then((module) => ({ default: module.TodayPage }))
const loadPlannerPage = () =>
  import('@/features/planner/PlannerPage').then((module) => ({ default: module.PlannerPage }))
const loadKnowledgePage = () =>
  import('@/features/knowledge/KnowledgePage').then((module) => ({ default: module.KnowledgePage }))
const loadReviewPage = () =>
  import('@/features/review/ReviewPage').then((module) => ({ default: module.ReviewPage }))
const loadSettingsPage = () =>
  import('@/features/settings/SettingsPage').then((module) => ({ default: module.SettingsPage }))
const loadNotFoundPage = () =>
  import('@/pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage }))

const TodayPage = lazy(loadTodayPage)
const PlannerPage = lazy(loadPlannerPage)
const KnowledgePage = lazy(loadKnowledgePage)
const ReviewPage = lazy(loadReviewPage)
const SettingsPage = lazy(loadSettingsPage)
const NotFoundPage = lazy(loadNotFoundPage)

const ROUTE_LOADERS = [
  loadTodayPage,
  loadPlannerPage,
  loadKnowledgePage,
  loadReviewPage,
  loadSettingsPage,
  loadNotFoundPage,
]

function RoutePreloader() {
  useEffect(() => {
    const preload = () => {
      void Promise.all(ROUTE_LOADERS.map((load) => load()))
    }
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(preload, { timeout: 2500 })
      return () => window.cancelIdleCallback(id)
    }
    const id = window.setTimeout(preload, 1200)
    return () => window.clearTimeout(id)
  }, [])
  return null
}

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
        <PwaUpdatePrompt />
        <HashRouter>
          <ScrollToTop />
          <RoutePreloader />
          <AppShell>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route
                  path="/"
                  element={
                    <PageErrorBoundary title="今日页没能读到本地数据">
                      <TodayPage />
                    </PageErrorBoundary>
                  }
                />
                <Route
                  path="/plan"
                  element={
                    <PageErrorBoundary title="计划页没能读到本地数据">
                      <PlannerPage />
                    </PageErrorBoundary>
                  }
                />
                <Route
                  path="/knowledge"
                  element={
                    <PageErrorBoundary title="知识页没能读到本地数据">
                      <KnowledgePage />
                    </PageErrorBoundary>
                  }
                />
                <Route
                  path="/review"
                  element={
                    <PageErrorBoundary title="复习页没能读到本地数据">
                      <ReviewPage />
                    </PageErrorBoundary>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <PageErrorBoundary title="设置页没能读到本地数据">
                      <SettingsPage />
                    </PageErrorBoundary>
                  }
                />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </AppShell>
        </HashRouter>
      </ToastProvider>
    </AppErrorBoundary>
  )
}
