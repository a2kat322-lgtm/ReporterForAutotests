import { ConfigProvider, theme } from 'antd'
import { App as AntApp } from 'antd'
import ruRU from 'antd/locale/ru_RU'
import { useCallback, useEffect, useMemo, useState } from 'react'
import 'dayjs/locale/ru'
import dayjs from 'dayjs'

dayjs.locale('ru')
import Dashboard from './pages/Dashboard'
import { SettingsProvider } from './settings/SettingsContext'
import './styles.css'

function getRoute() {
  const { pathname } = window.location
  if (pathname === '/help' || pathname === '/help/') return { page: 'help' }
  if (pathname === '/settings' || pathname === '/settings/') return { page: 'settings' }
  if (pathname === '/runs' || pathname === '/runs/') return { page: 'runs' }
  const launchAnalyticsMatch = pathname.match(/^\/runs\/([^/]+)\/analytics\/?$/)
  if (launchAnalyticsMatch) {
    // A malformed escape sequence must not white-screen the app; the raw
    // segment then simply resolves to a 404 from the API.
    let launchId = launchAnalyticsMatch[1]
    try { launchId = decodeURIComponent(launchId) } catch { /* keep the raw segment */ }
    return { page: 'launchAnalytics', launchId }
  }
  const launchMatch = pathname.match(/^\/runs\/([^/]+)\/?$/)
  if (launchMatch) {
    let launchId = launchMatch[1]
    try { launchId = decodeURIComponent(launchId) } catch { /* keep the raw segment */ }
    return { page: 'launch', launchId }
  }
  const match = pathname.match(/^\/period\/(\d+)(?:\/analytics|\/report\/(\d+)(?:\/analytics)?)?\/?$/)
  if (!match) return { page: 'periods' }
  const isAnalytics = pathname.includes('/analytics')
  if (match[2]) return { page: isAnalytics ? 'analytics' : 'report', periodId: Number(match[1]), reportId: Number(match[2]) }
  if (isAnalytics) return { page: 'periodAnalytics', periodId: Number(match[1]) }
  return { page: 'reports', periodId: Number(match[1]) }
}

function getPath(route) {
  if (route.page === 'help') return '/help'
  if (route.page === 'settings') return '/settings'
  if (route.page === 'runs') return '/runs'
  if (route.page === 'launchAnalytics') return `/runs/${encodeURIComponent(route.launchId || route.launch.id)}/analytics`
  if (route.page === 'launch') return `/runs/${encodeURIComponent(route.launchId)}`
  if (route.page === 'periodAnalytics') return `/period/${encodeURIComponent(route.periodId || route.period.id)}/analytics`
  if (route.page === 'reports') return `/period/${encodeURIComponent(route.periodId || route.period.id)}`
  if (route.page === 'report' || route.page === 'analytics') return `/period/${encodeURIComponent(route.periodId || route.period.id)}/report/${encodeURIComponent(route.reportId || route.report.id)}${route.page === 'analytics' ? '/analytics' : ''}`
  return '/'
}

// Hoisted so the object identity only changes when the theme actually flips;
// ConfigProvider compares its theme prop by reference.
const lightTokens = { colorPrimary: '#7c3aed', colorBgBase: '#f5f6fa', colorBgContainer: '#ffffff', colorBorder: '#e5e7eb', colorText: '#20212a', colorTextSecondary: '#737684', borderRadius: 10, fontSize: 16, fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif' }
const darkTokens = { colorPrimary: '#8b5cf6', colorBgBase: '#0f1015', colorBgContainer: '#171820', colorBorder: '#292b38', borderRadius: 10, fontSize: 16, fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif' }

function getInitialTheme() {
  try { return localStorage.getItem('reporter-for-autotests-theme') === 'light' ? 'light' : 'dark' } catch { return 'dark' }
}

function getInitialWorkspaceId() {
  try {
    const raw = localStorage.getItem('reporter-for-autotests-workspace')
    return raw ? Number(raw) : null
  } catch { return null }
}

export default function App() {
  const [route, setRoute] = useState(getRoute)
  const [colorMode, setColorMode] = useState(getInitialTheme)
  const [workspaceId, setWorkspaceId] = useState(getInitialWorkspaceId)
  const navigate = useCallback((nextRoute) => {
    window.history.pushState({}, '', getPath(nextRoute))
    setRoute(nextRoute)
  }, [])

  useEffect(() => {
    const onPopState = () => setRoute(getRoute())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const selectWorkspace = useCallback((id) => {
    setWorkspaceId(id == null ? null : Number(id))
    try { localStorage.setItem('reporter-for-autotests-workspace', id == null ? '' : String(id)) } catch { /* Storage may be unavailable. */ }
    navigate({ page: 'periods' })
  }, [navigate])

  const isLight = colorMode === 'light'
  useEffect(() => {
    document.documentElement.dataset.theme = colorMode
    try { localStorage.setItem('reporter-for-autotests-theme', colorMode) } catch { /* Storage may be unavailable. */ }
  }, [colorMode])

  const themeConfig = useMemo(() => ({
    algorithm: isLight ? theme.defaultAlgorithm : theme.darkAlgorithm,
    token: isLight ? lightTokens : darkTokens,
  }), [isLight])

  return (
    <ConfigProvider locale={ruRU} theme={themeConfig}>
      <SettingsProvider>
        <AntApp>
          <Dashboard route={route} navigate={navigate} colorMode={colorMode} onToggleTheme={() => setColorMode((mode) => mode === 'dark' ? 'light' : 'dark')} workspaceId={workspaceId} onSelectWorkspace={selectWorkspace} />
        </AntApp>
      </SettingsProvider>
    </ConfigProvider>
  )
}
