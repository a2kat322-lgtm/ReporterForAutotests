import { useCallback, useEffect, useMemo, useState } from 'react'
import { App, Button, Modal, Space, Typography } from 'antd'
import { createAutomatedTest, deleteAutomatedTest, getAutomatedTests, harvestAutomatedTests, updateAutomatedTestsVisibility } from '../services/dataService'
import { boundaryApiValue, formatBoundary } from '../utils/format'
import { getCaseColumns, getSuiteColumns, toDtoPayload } from './CatalogTableParts'
import CatalogTable from './catalog/CatalogTable'
import { groupCatalog } from './catalog/catalogUtils'

const { Text, Paragraph } = Typography

export default function TestCatalogModal({ open, onClose, period }) {
  const environment = period?.environment
  const workspaceId = period?.workspaceId
  // Harvest takes the same period window the reports use, including its
  // optional time of day, so the catalog cannot drift from the period dates.
  const startBoundary = boundaryApiValue(period?.startedAt, period?.startedAtTime)
  const endBoundary = boundaryApiValue(period?.endedAt, period?.endedAtTime)
  const [catalog, setCatalog] = useState([])
  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [syncResult, setSyncResult] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const [togglingId, setTogglingId] = useState(null)
  const [bulkUpdating, setBulkUpdating] = useState(false)
  const [selectedRowKeys, setSelectedRowKeys] = useState([])
  const { message } = App.useApp()

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      setCatalog(await getAutomatedTests(environment, workspaceId, startBoundary, endBoundary))
    } catch (error) {
      message.error(error.message || 'Не удалось загрузить каталог тестов')
    } finally {
      setLoading(false)
    }
  }, [endBoundary, environment, message, startBoundary, workspaceId])

  /**
   * Automatic Harvest: register every path whose run overlaps the period window,
   * so the catalog fills itself on open instead of waiting for a manual date range.
   * A failed sync is not fatal — the already registered catalog still loads.
   */
  const sync = useCallback(async () => {
    if (!startBoundary || !endBoundary) {
      await refresh()
      return
    }
    setSyncing(true)
    setSyncResult(null)
    try {
      setSyncResult(await harvestAutomatedTests(startBoundary, endBoundary, environment, workspaceId))
    } catch (error) {
      // Reopening the modal within the throttle window is expected; the catalog
      // below is still valid, so only real failures are reported.
      if (!/too many requests/i.test(error.message || '')) {
        message.warning(`Автосбор каталога не удался: ${error.message || 'неизвестная ошибка'}`)
      }
    } finally {
      setSyncing(false)
      await refresh()
    }
  }, [endBoundary, environment, message, refresh, startBoundary, workspaceId])

  useEffect(() => {
    if (open) sync()
  }, [open, sync])

  useEffect(() => {
    const catalogIds = new Set(catalog.map((test) => test.id))
    setSelectedRowKeys((keys) => keys.filter((key) => catalogIds.has(key)))
  }, [catalog])

  const remove = useCallback(async (test) => {
    setDeletingId(test.id)
    try {
      await deleteAutomatedTest(test.id)
      message.success(`Тест «${(test.defaultCaseName || test.resultPath)}» удалён из каталога`)
      refresh()
    } catch (error) {
      message.error(error.message || 'Не удалось удалить тест')
    } finally {
      setDeletingId(null)
    }
  }, [message, refresh])

  const toggleVisible = useCallback(async (test, visible) => {
    setTogglingId(test.id)
    try {
      await createAutomatedTest({ ...toDtoPayload(test), visible, workspaceId })
      message.success(visible ? `«${(test.defaultCaseName || test.resultPath)}» отображается в отчётах` : `«${(test.defaultCaseName || test.resultPath)}» скрыт из отчётов`)
      await refresh()
    } catch (error) {
      message.error(error.message || 'Не удалось обновить видимость')
    } finally {
      setTogglingId(null)
    }
  }, [message, refresh, workspaceId])

  const toggleSelectedVisibility = async (visible) => {
    const selectedKeys = new Set(selectedRowKeys)
    const selectedTests = catalog.filter((test) => selectedKeys.has(test.id))
    if (!selectedTests.length) return
    setBulkUpdating(true)
    try {
      await updateAutomatedTestsVisibility(selectedTests.map((test) => test.resultPath), visible, workspaceId)
      message.success(`${selectedTests.length} тестов ${visible ? 'включено' : 'скрыто'} в отчётах`)
      setSelectedRowKeys([])
      await refresh()
    } catch (error) {
      message.error(error.message || 'Не удалось обновить видимость')
    } finally {
      setBulkUpdating(false)
    }
  }

  const groupedCatalog = useMemo(() => groupCatalog(catalog), [catalog])

  const toggleSuiteVisibility = useCallback(async (suite, visible) => {
    setBulkUpdating(true)
    try {
      await updateAutomatedTestsVisibility(suite.tests.map((test) => test.resultPath), visible, workspaceId)
      message.success(`${suite.tests.length} тестов в наборе ${suite.suiteName} ${visible ? 'включено' : 'скрыто'} в отчётах`)
      setSelectedRowKeys((keys) => {
        const suiteTestIds = new Set(suite.tests.map((test) => test.id))
        return keys.filter((key) => !suiteTestIds.has(key))
      })
      await refresh()
    } catch (error) {
      message.error(error.message || 'Failed to update visibility')
    } finally {
      setBulkUpdating(false)
    }
  }, [message, refresh, workspaceId])

  const suiteIsVisible = useCallback((suite) => suite.tests.some((test) => test.visible !== false), [])

  const caseColumns = useMemo(
    () => getCaseColumns({ togglingId, deletingId, onToggleVisible: toggleVisible, onRemove: remove }),
    [togglingId, deletingId, toggleVisible, remove],
  )
  const suiteColumns = useMemo(
    () => getSuiteColumns({ bulkUpdating, suiteIsVisible, onToggleSuiteVisibility: toggleSuiteVisibility }),
    [bulkUpdating, suiteIsVisible, toggleSuiteVisibility],
  )

  const syncNote = syncing
    ? 'Собираем каталог из запусков периода…'
    : !syncResult
      ? ''
      : syncResult.paths
        ? `Автосбор из запусков: добавлено ${syncResult.created}, уже в каталоге ${syncResult.skipped}.`
        : 'В окне периода запусков не найдено.'

  return (
    <Modal
      className="test-catalog-modal"
      title="Каталог автоматических тестов"
      open={open}
      onCancel={onClose}
      footer={<Button onClick={onClose}>Закрыть</Button>}
      width="min(1100px, calc(100vw - 32px))"
      destroyOnHidden
    >
      <Paragraph type="secondary">
        Каталог собирается автоматически из запусков, чей интервал пересекает окно периода{' '}
        <Text code>{formatBoundary(period?.startedAt, period?.startedAtTime)} — {formatBoundary(period?.endedAt, period?.endedAtTime)}</Text>,
        и чей <Text code>Circuit</Text> совпадает с окружением периода (<Text code>{environment}</Text>).
        Показываются только тесты, у которых в этом окне есть запуск; в отчёт попадают только тесты,
        запускавшиеся в окне отчёта.
      </Paragraph>

      {syncNote ? <div className="form-hint" style={{ marginBottom: 12 }}>{syncNote}</div> : null}

      <Space style={{ marginBottom: 12 }} wrap>
        <Text type="secondary">Выбрано: <strong>{selectedRowKeys.length}</strong></Text>
        <Button size="small" danger disabled={!selectedRowKeys.length} loading={bulkUpdating} onClick={() => toggleSelectedVisibility(false)}>Скрыть выбранные</Button>
        <Button size="small" disabled={!selectedRowKeys.length} loading={bulkUpdating} onClick={() => toggleSelectedVisibility(true)}>Показать выбранные</Button>
        {selectedRowKeys.length ? <Button size="small" type="link" onClick={() => setSelectedRowKeys([])}>Снять выбор</Button> : null}
      </Space>

      <CatalogTable
        loading={loading || syncing}
        groupedCatalog={groupedCatalog}
        suiteColumns={suiteColumns}
        caseColumns={caseColumns}
        selectedRowKeys={selectedRowKeys}
        onSelectionChange={setSelectedRowKeys}
      />
    </Modal>
  )
}
