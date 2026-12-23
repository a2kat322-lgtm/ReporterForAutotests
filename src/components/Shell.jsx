import { useMemo, useState, useSyncExternalStore } from 'react'
import { App, Button, Dropdown, Input, Layout, Modal, Space, Switch, Tooltip, Typography } from 'antd'
import { BulbOutlined, ClockCircleOutlined, CodeOutlined, DeleteOutlined, DownOutlined, FolderOpenOutlined, LeftOutlined, MoonOutlined, PlusOutlined, RightOutlined, SearchOutlined, SettingOutlined } from '@ant-design/icons'
import { createWorkspace, deleteWorkspace } from '../services/dataService'
import NewYearGarland from './NewYearGarland'
import { formatCount } from '../utils/format'

const { Header, Sider, Content } = Layout
const { Text } = Typography

const pageTitles = { periods: 'Тестовые периоды', runs: 'История запусков', launchAnalytics: 'Аналитика прогона', help: 'Как подключить отчёт', settings: 'Настройки' }

const compactSidebarQuery = '(max-width: 800px)'

function subscribeCompactSidebar(callback) {
  const media = window.matchMedia(compactSidebarQuery)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}

function getCompactSidebarSnapshot() {
  return window.matchMedia(compactSidebarQuery).matches
}

function getCompactSidebarServerSnapshot() {
  return false
}

export default function Shell({ children, route, navigate, colorMode, onToggleTheme, workspaces, workspaceId, onSelectWorkspace, onReloadWorkspaces }) {
  const { message, modal } = App.useApp()
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('reporter-for-autotests-sidebar-collapsed') === 'true' } catch { return false }
  })
  const compactViewport = useSyncExternalStore(subscribeCompactSidebar, getCompactSidebarSnapshot, getCompactSidebarServerSnapshot)

  const toggleSidebar = () => setSidebarCollapsed((collapsed) => {
    const nextCollapsed = !collapsed
    try { localStorage.setItem('reporter-for-autotests-sidebar-collapsed', String(nextCollapsed)) } catch { /* Storage may be unavailable. */ }
    return nextCollapsed
  })

  const current = useMemo(
    () => workspaces.find((workspace) => workspace.id === workspaceId) ?? null,
    [workspaces, workspaceId],
  )

  const confirmRemove = (workspace) => {
    modal.confirm({
      title: `Удалить пространство «${workspace.name}»?`,
      content: 'Все периоды, отчёты, каталог тестов, история загрузок и запуски этого пространства будут удалены вместе с детальными результатами (шаги, вложения, параметры) — безвозвратно.',
      okText: 'Удалить',
      okButtonProps: { danger: true },
      cancelText: 'Отмена',
      onOk: async () => {
        try {
          const result = await deleteWorkspace(workspace.id)
          const deletedRuns = Number(result?.deletedRuns ?? 0)
          const deletedDetails = Number(result?.deletedDetails ?? 0)
          const deletedSummary = deletedRuns || deletedDetails
            ? ` Запусков: ${formatCount(deletedRuns)}, записей детализации: ${formatCount(deletedDetails)}.`
            : ''
          message.success(`Пространство «${workspace.name}» удалено.${deletedSummary}`)
          if (workspace.id === workspaceId) {
            // Switch to the first remaining workspace (or none) and reload.
            const remaining = workspaces.filter((item) => item.id !== workspace.id)
            onSelectWorkspace(remaining[0]?.id ?? null)
          }
          onReloadWorkspaces()
        } catch (error) {
          message.error(error.message || 'Не удалось удалить пространство')
          throw error
        }
      },
    })
  }

  const items = [
    ...workspaces.map((workspace) => ({
      key: `workspace-${workspace.id}`,
      // antd wraps every dropdown item in a tooltip with the item label when the
      // sidebar is collapsed; the row already shows the name, so the tooltip is
      // just a duplicate on hover.
      title: false,
      label: (
        <div className="workspace-menu-item">
          <span className="workspace-menu-name" onClick={() => onSelectWorkspace(workspace.id)}>{workspace.name}</span>
          <Button
            type="text"
            size="small"
            danger
            icon={<DeleteOutlined />}
            aria-label={`Удалить пространство ${workspace.name}`}
            onClick={(event) => { event.stopPropagation(); confirmRemove(workspace) }}
          />
        </div>
      ),
    })),
    { type: 'divider' },
    { key: 'create', title: false, label: <span><PlusOutlined /> Новое пространство</span>, onClick: () => setCreating(true) },
  ]

  const submitCreate = async () => {
    const name = newName.trim()
    if (!name) return
    try {
      const created = await createWorkspace({ name })
      setNewName('')
      setCreating(false)
      message.success(`Пространство «${created.name}» создано`)
      onSelectWorkspace(created.id)
      onReloadWorkspaces()
    } catch (error) {
      message.error(error.message || 'Не удалось создать пространство')
    }
  }

  const compactLogo = sidebarCollapsed || compactViewport
  const logoSrc = colorMode === 'light'
    ? (compactLogo ? '/reporter-favicon-light.svg' : '/reporter-logo-light.svg')
    : (compactLogo ? '/reporter-favicon.svg' : '/reporter-logo.svg')

  return (
    <Layout className="app-shell">
      <Sider id="app-sidebar" width={232} collapsedWidth={72} collapsed={sidebarCollapsed} trigger={null} className={`sidebar${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
        <div className="brand"><img src={logoSrc} alt="Репортер автотестов" /></div>
        <Dropdown menu={{ items, selectedKeys: workspaceId != null ? [`workspace-${workspaceId}`] : [] }} trigger={['click']}>
          <div className="workspace" title={sidebarCollapsed ? (current?.name ?? 'Выберите пространство') : undefined}>
            <div className="workspace-avatar">{current ? current.name.slice(0, 2).toUpperCase() : '—'}</div>
            <div className="workspace-copy">
              <Text strong>{current ? current.name : 'Выберите пространство'}</Text>
              <Text type="secondary" className="workspace-sub">Проект автотестов</Text>
            </div>
            <DownOutlined className="workspace-arrow" />
          </div>
        </Dropdown>
        <div className="nav-section-label">Рабочее пространство</div>
        <nav className="nav-list" aria-label="Навигация по рабочему пространству" title={sidebarCollapsed ? 'Рабочее пространство' : undefined}>
          <button className={route.page === 'periods' ? 'nav-item active' : 'nav-item'} onClick={() => navigate({ page: 'periods' })} title={sidebarCollapsed ? 'Тестовые периоды' : undefined}><FolderOpenOutlined /> <span className="nav-label">Тестовые периоды</span></button>
          <button className="nav-item muted" disabled aria-disabled="true" title={sidebarCollapsed ? 'Тестовые наборы — Скоро' : undefined}><CodeOutlined /> <span className="nav-label">Тестовые наборы</span> <span className="soon">Скоро</span></button>
          <button className={route.page === 'runs' || route.page === 'launch' || route.page === 'launchAnalytics' ? 'nav-item active' : 'nav-item'} onClick={() => navigate({ page: 'runs' })} title={sidebarCollapsed ? 'История запусков' : undefined}><ClockCircleOutlined /> <span className="nav-label">История запусков</span></button>
        </nav>
        <div className="sidebar-bottom"><button className={route.page === 'settings' ? 'nav-item active' : 'nav-item'} onClick={() => navigate({ page: 'settings' })} title={sidebarCollapsed ? 'Настройки' : undefined}><SettingOutlined /> <span className="nav-label">Настройки</span></button></div>
        <Tooltip title={sidebarCollapsed ? 'Развернуть боковую панель' : 'Свернуть боковую панель'} placement="right">
          <button type="button" className="sidebar-toggle" onClick={toggleSidebar} aria-label={sidebarCollapsed ? 'Развернуть боковую панель' : 'Свернуть боковую панель'} aria-expanded={!sidebarCollapsed} aria-controls="app-sidebar">
            {sidebarCollapsed ? <RightOutlined /> : <LeftOutlined />}
          </button>
        </Tooltip>
      </Sider>
      <Layout>
        <Header className="topbar">
          <NewYearGarland />
          <div className="topbar-left">
            <span className="breadcrumb-muted">Рабочее пространство</span>
            <RightOutlined />
            <span>{pageTitles[route.page] ?? route.launch?.fileName ?? route.period?.name ?? route.report?.name ?? (route.page === 'launch' ? 'Прогон' : null)}</span>
          </div>
          <Space>
            <Tooltip title={colorMode === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}><Switch checked={colorMode === 'light'} onChange={onToggleTheme} checkedChildren={<BulbOutlined />} unCheckedChildren={<MoonOutlined />} aria-label="Переключить тему" /></Tooltip>
            <Button type="text" icon={<SearchOutlined />} />
            <Tooltip title="Как подключить отчёт"><Button type="text" icon={<span className="help-icon">?</span>} aria-label="Как подключить отчёт" onClick={() => navigate({ page: 'help' })} /></Tooltip>
          </Space>
        </Header>
        <Content className="page-content">{children}</Content>
      </Layout>
      <Modal title="Новое рабочее пространство" open={creating} onCancel={() => setCreating(false)} onOk={submitCreate} okText="Создать" okButtonProps={{ disabled: !newName.trim() }}>
        <Input autoFocus maxLength={200} value={newName} onChange={(event) => setNewName(event.target.value)} onPressEnter={submitCreate} placeholder="например, MyApp" />
      </Modal>
    </Layout>
  )
}
