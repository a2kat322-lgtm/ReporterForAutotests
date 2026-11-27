import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Alert, Button, Typography } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import Shell from '../components/Shell'
import ErrorBoundary from '../components/ErrorBoundary'
import { getData, getWorkspaces } from '../services/dataService'
import PeriodsPage from './PeriodsPage'
import ReportPage from './ReportPage'
import ReportsPage from './ReportsPage'

const PeriodAnalytics = lazy(() => import('./PeriodAnalytics'))
const ReportDashboard = lazy(() => import('./ReportDashboard'))
const HelpPage = lazy(() => import('./HelpPage'))
const SettingsPage = lazy(() => import('./SettingsPage'))
const RunsHistoryPage = lazy(() => import('./RunsHistoryPage'))
const LaunchReportPage = lazy(() => import('./LaunchReportPage'))
const LaunchAnalytics = lazy(() => import('./LaunchAnalytics'))

const { Text } = Typography

export default function Dashboard({ route, navigate, colorMode, onToggleTheme, workspaceId, onSelectWorkspace }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [workspaces, setWorkspaces] = useState([])
  // Bump on every explicit refresh; route changes refetch via the primitive deps below.
  const [loadToken, setLoadToken] = useState(0)
  // Bump to reload the workspace list after create/delete.
  const [workspacesToken, setWorkspacesToken] = useState(0)
  const { page, periodId, reportId, launchId } = route

  // Load the workspace list once, and whenever the selection changes (so a
  // freshly created workspace from an ingress run appears after refresh).
  useEffect(() => {
    let cancelled = false
    getWorkspaces()
      .then((list) => { if (!cancelled) setWorkspaces(list) })
      .catch(() => { if (!cancelled) setWorkspaces([]) })
    return () => { cancelled = true }
  }, [workspaceId, workspacesToken])

  const reloadWorkspaces = useCallback(() => setWorkspacesToken((token) => token + 1), [])

  // Reset to the loading state only when the route actually changes;
  // a manual refresh keeps the stale data visible until the new data arrives.
  useEffect(() => {
    setError(null)
    setData(null)
  }, [page, periodId, reportId, launchId, workspaceId])

  useEffect(() => {
    let cancelled = false
    getData({ page, periodId, reportId, launchId, workspaceId })
      .then((loaded) => { if (!cancelled) setData(loaded) })
      .catch((loadError) => { if (!cancelled) setError(loadError.message || 'Не удалось загрузить данные тестирования. Попробуйте ещё раз.') })
    return () => { cancelled = true }
  }, [page, periodId, reportId, launchId, workspaceId, loadToken])

  const reload = useCallback(() => setLoadToken((token) => token + 1), [])

  const period = data ? data.periods.find((item) => item.id === periodId) || route.period : null
  const report = data ? data.reports.find((item) => item.id === reportId) || route.report : null

  let content = null
  if (error) {
    content = <Alert type="error" showIcon message={error} action={<Button onClick={() => { setError(null); reload() }}>Повторить</Button>} />
  } else if (data) {
    if (page === 'settings') content = <Suspense fallback={<div className="loading-state"><ReloadOutlined spin /><Text type="secondary">Загрузка настроек…</Text></div>}><SettingsPage workspaces={workspaces} workspaceId={workspaceId} /></Suspense>
    else if (page === 'periodAnalytics' && period) content = <Suspense fallback={<div className="loading-state"><ReloadOutlined spin /><Text type="secondary">Загрузка аналитики периода…</Text></div>}><PeriodAnalytics data={data} period={period} navigate={navigate} reload={reload} /></Suspense>
    else if (page === 'reports' && period) content = <ReportsPage data={data} period={period} navigate={navigate} reload={reload} workspaceId={workspaceId} />
    else if (page === 'report' && period && report) content = <ReportPage data={data} period={period} report={report} navigate={navigate} reload={reload} />
    else if (page === 'analytics' && period && report) content = <Suspense fallback={<div className="loading-state"><ReloadOutlined spin /><Text type="secondary">Загрузка аналитики отчёта…</Text></div>}><ReportDashboard data={data} period={period} report={report} navigate={navigate} /></Suspense>
    else if (page === 'runs') content = <Suspense fallback={<div className="loading-state"><ReloadOutlined spin /><Text type="secondary">Загрузка истории запусков…</Text></div>}><RunsHistoryPage data={data} navigate={navigate} reload={reload} workspaceId={workspaceId} /></Suspense>
    else if (page === 'launch' && data.launch) content = <Suspense fallback={<div className="loading-state"><ReloadOutlined spin /><Text type="secondary">Загрузка прогона…</Text></div>}><LaunchReportPage launch={data.launch} results={data.results} navigate={navigate} reload={reload} /></Suspense>
    else if (page === 'launchAnalytics' && data.launch) content = <Suspense fallback={<div className="loading-state"><ReloadOutlined spin /><Text type="secondary">Загрузка аналитики прогона…</Text></div>}><LaunchAnalytics launch={data.launch} results={data.results} navigate={navigate} reload={reload} /></Suspense>
    else if (page === 'launch' || page === 'launchAnalytics') content = <Alert type="warning" showIcon message="Прогон не найден" description="Возможно, он был удалён вместе с рабочим пространством." action={<Button onClick={() => navigate({ page: 'runs' })}>К истории запусков</Button>} />
    else if (page === 'help') content = <Suspense fallback={<div className="loading-state"><ReloadOutlined spin /><Text type="secondary">Загрузка инструкции…</Text></div>}><HelpPage navigate={navigate} /></Suspense>
    else if (page !== 'periods' && !period) content = <Alert type="warning" showIcon message="Период не найден" description="Возможно, запрошенный период был удалён." action={<Button onClick={() => navigate({ page: 'periods' })}>Назад к периодам</Button>} />
    else content = <PeriodsPage data={data} navigate={navigate} reload={reload} workspaceId={workspaceId} />
  } else {
    content = <div className="loading-state"><ReloadOutlined spin /><Text type="secondary">Загрузка рабочего пространства…</Text></div>
  }

  const shellRoute = { ...route, period: period ?? route.period, report: report ?? route.report, launch: data?.launch ?? route.launch }
  // Remounting the boundary per route clears a previous error on navigation.
  const boundaryKey = `${page}-${periodId ?? ''}-${reportId ?? ''}-${launchId ?? ''}`
  return <Shell route={shellRoute} navigate={navigate} colorMode={colorMode} onToggleTheme={onToggleTheme} workspaces={workspaces} workspaceId={workspaceId} onSelectWorkspace={onSelectWorkspace} onReloadWorkspaces={reloadWorkspaces}><ErrorBoundary key={boundaryKey} onReset={reload}>{content}</ErrorBoundary></Shell>
}
