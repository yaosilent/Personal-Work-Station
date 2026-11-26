import { NavLink } from 'react-router-dom'
import {
  BookOpen,
  CalendarDays,
  LayoutDashboard,
  RotateCcw,
  Settings2,
  WifiOff,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { APP_NAME, APP_VERSION } from '@/config'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'
import { formatDateHeading, todayKey } from '@/utils/date'

const NAV_ITEMS = [
  { to: '/', label: '今日', icon: LayoutDashboard, end: true },
  { to: '/plan', label: '计划', icon: CalendarDays, end: false },
  { to: '/knowledge', label: '知识', icon: BookOpen, end: false },
  { to: '/review', label: '复习', icon: RotateCcw, end: false },
  { to: '/settings', label: '我的', icon: Settings2, end: false },
] as const

function Brand() {
  return (
    <NavLink to="/" className="brand" aria-label={`${APP_NAME} 首页`}>
      <span className="brand-mark" aria-hidden="true">
        学
      </span>
      <span>
        <span className="brand-name">{APP_NAME}</span>
        <span className="brand-sub">Study Desk</span>
      </span>
    </NavLink>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const online = useOnlineStatus()

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav className="nav" aria-label="主导航">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <p>本地优先 · 数据只保存在这台设备</p>
          <p className="mono">v{APP_VERSION}</p>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <Brand />
          <span className="push muted" style={{ fontSize: 12 }}>
            {formatDateHeading(todayKey())}
          </span>
        </header>

        <main className="content">
          {!online && (
            <div className="banner" role="status" style={{ marginBottom: 18 }}>
              <WifiOff aria-hidden="true" />
              当前离线。已加载的页面仍可使用，数据会保存在本机。
            </div>
          )}
          {children}
        </main>
      </div>

      <nav className="bottom-nav" aria-label="底部导航">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => `bottom-link${isActive ? ' active' : ''}`}
          >
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
