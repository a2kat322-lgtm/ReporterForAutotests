import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, App, Button, Card, DatePicker, Empty, Input, Modal, Radio, Select, Space, Spin, Switch, Tag, Typography } from 'antd'
import { CompressOutlined, DeleteOutlined, ReloadOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import ruRU from 'antd/locale/ru_RU'
import { getStorageCompaction, getStorageUsage, purgeStorage, startStorageCompaction } from '../services/dataService'
import { formatBytes, formatCount, formatDate } from '../utils/format'

const { Paragraph, Text } = Typography

const SCOPE_HINTS = {
  details: 'Шаги, вложения, параметры, ссылки и стектрейсы. Строки запусков и причины падений останутся — отчёты продолжат работать.',
  runs: 'Запуски целиком вместе с детализацией и историей загрузок. Каталог тестов, периоды и отчёты останутся.',
}

/** «1 запуск», «2 запуска», «11 запусков». */
function plural(count, one, few, many) {
  const value = Math.abs(Number(count) || 0)
  const mod10 = value % 10
  const mod100 = value % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

function countLabel(count, one, few, many) {
  return `${formatCount(count)} ${plural(count, one, few, many)}`
}

function runsLabel(count) {
  return countLabel(count, 'запуск', 'запуска', 'запусков')
}

function breakdownText(breakdown) {
  const parts = [
    ['шаги', breakdown.stepsBytes],
    ['вложения', breakdown.attachmentsBytes],
    ['параметры', breakdown.parametersBytes],
    ['ссылки', breakdown.linksBytes],
    ['стектрейсы', breakdown.statusDetailsBytes],
  ].filter(([, bytes]) => bytes >= 1024)
  return parts.length
    ? parts.map(([label, bytes]) => `${label} — ${formatBytes(bytes)}`).join(' · ')
    : null
}

/** Sizes of one workspace: the run rows versus the Allure detail payload. */
function UsageSummary({ usage, dbAction }) {
  const runsBytes = usage.runs.bytes + usage.details.messageBytes
  const detailsBytes = usage.details.payloadBytes
  const totalBytes = runsBytes + detailsBytes
  const runsShare = totalBytes ? Math.round((runsBytes / totalBytes) * 1000) / 10 : 0
  const breakdown = breakdownText(usage.details.breakdown)
  const range = usage.runs.oldestStart
    ? `${formatDate(usage.runs.oldestStart)} — ${formatDate(usage.runs.newestStart)}`
    : null
  const attachments = usage.attachments
  const database = usage.database

  return (
    <div className="storage-summary">
      <div
        className="storage-bar"
        role="img"
        aria-label={`Результаты: ${formatBytes(runsBytes)}; детализация: ${formatBytes(detailsBytes)}`}
      >
        <span className="storage-bar-runs" style={{ width: `${runsShare}%` }} />
        <span className="storage-bar-details" style={{ width: `${100 - runsShare}%` }} />
      </div>
      <div className="storage-legend">
        <span><i className="storage-legend-dot storage-legend-runs" />Результаты — {formatBytes(runsBytes)}</span>
        <span><i className="storage-legend-dot storage-legend-details" />Детализация — {formatBytes(detailsBytes)}</span>
      </div>

      <div className="storage-rows">
        <div className="storage-row">
          <div className="storage-row-copy">
            <Text strong>Результаты</Text>
            <Text type="secondary" className="storage-row-hint">
              Строки запусков и причины падений, которые читают отчёты.
            </Text>
          </div>
          <div className="storage-row-value">
            <Text strong>{formatBytes(runsBytes)}</Text>
            <Text type="secondary">{runsLabel(usage.runs.count)}</Text>
          </div>
        </div>

        <div className="storage-row">
          <div className="storage-row-copy">
            <Text strong>Детализация</Text>
            <Text type="secondary" className="storage-row-hint">
              Шаги, вложения, параметры и стектрейсы из allure-results.
              {usage.details.payloadCount === 0 ? ' Импортированной детализации пока нет.' : ''}
            </Text>
          </div>
          <div className="storage-row-value">
            <Text strong>{formatBytes(detailsBytes)}</Text>
            <Text type="secondary">
              {countLabel(usage.details.payloadCount, 'запуск', 'запуска', 'запусков')} с деталями
            </Text>
          </div>
        </div>

        <div className="storage-row storage-row-total">
          <div className="storage-row-copy">
            <Text strong>Итого по запускам</Text>
            <Text type="secondary" className="storage-row-hint">
              {range ? `Период запусков: ${range}. ` : ''}
              Оценка по строкам, без индексов и служебных страниц.
            </Text>
          </div>
          <div className="storage-row-value">
            <Text strong>{formatBytes(totalBytes)}</Text>
          </div>
        </div>

        <div className="storage-row storage-row-external">
          <div className="storage-row-copy">
            <Text strong>Вложения на диске</Text>
            <Text type="secondary" className="storage-row-hint">
              {attachments.retentionEnabled
                ? `Не входят в БД; файлы старше ${attachments.ttlHours} ч удаляются автоматически.`
                : 'Не входят в БД; автоматическое удаление файлов отключено.'}
            </Text>
          </div>
          <div className="storage-row-value">
            <Text strong>{formatBytes(attachments.bytes)}</Text>
            <Text type="secondary">
              {countLabel(attachments.files, 'файл', 'файла', 'файлов')} · все проекты
            </Text>
          </div>
        </div>

        {database ? (
          <div className="storage-row storage-row-external">
            <div className="storage-row-copy">
              <Text strong>База целиком на диске</Text>
              <Text type="secondary" className="storage-row-hint">
                Все проекты, с индексами и TOAST. Очистка это место переиспользует, но файлы
                не уменьшает — сжатие переписывает таблицы и возвращает место диску.
              </Text>
            </div>
            <div className="storage-row-value">
              <Text strong>{formatBytes(database.bytes)}</Text>
              <Text type="secondary">
                таблицы результатов — {formatBytes(database.runsTableBytes + database.detailsTableBytes)}
              </Text>
              {dbAction ? <div className="storage-row-action">{dbAction}</div> : null}
            </div>
          </div>
        ) : null}
      </div>

      {breakdown ? <Text type="secondary" className="storage-breakdown">В детализации: {breakdown}</Text> : null}
    </div>
  )
}

/** Background `VACUUM FULL` state: running, last result, or the error with a retry. */
function CompactionAlert({ compaction, onRetry }) {
  if (!compaction || compaction.state === 'idle') return null

  if (compaction.state === 'running') {
    return (
      <Alert
        className="storage-compaction"
        type="info"
        showIcon
        message="Сжимаем таблицы результатов…"
        description="VACUUM FULL может занять несколько минут. Интерфейс и приём результатов на это время могут не отвечать; страницу можно закрыть — процесс идёт на сервере."
      />
    )
  }

  if (compaction.state === 'error') {
    return (
      <Alert
        className="storage-compaction"
        type="error"
        showIcon
        message="Не удалось сжать таблицы"
        description={compaction.error || 'Неизвестная ошибка'}
        action={<Button size="small" onClick={onRetry}>Повторить</Button>}
      />
    )
  }

  const freed = compaction.freedBytes ?? 0
  const description = compaction.beforeBytes != null && compaction.afterBytes != null
    ? `База: ${formatBytes(compaction.beforeBytes)} → ${formatBytes(compaction.afterBytes)}. `
      + (freed > 0 ? `Освобождено ${formatBytes(freed)}.` : 'Файлы уже были компактны.')
    : 'Таблицы переписаны.'

  return (
    <Alert
      className="storage-compaction"
      type="success"
      showIcon
      closable
      message="Сжатие завершено"
      description={description}
    />
  )
}

/**
 * Storage management for one workspace: how much the run rows and the imported
 * Allure detail take, and an irreversible cleanup (all history or older than a
 * date). The size is a `pg_column_size` estimate, not `pg_total_relation_size`:
 * PostgreSQL cannot attribute table files to a workspace.
 */
export default function StorageCard({ workspaces = [], workspaceId: currentWorkspaceId }) {
  const { message, modal } = App.useApp()
  const [selectedId, setSelectedId] = useState(null)
  const [usage, setUsage] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [scope, setScope] = useState('details')
  const [mode, setMode] = useState('all')
  const [beforeDate, setBeforeDate] = useState(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [purging, setPurging] = useState(false)
  const [compaction, setCompaction] = useState(null)
  const [compactAfter, setCompactAfter] = useState(false)
  const requestSeq = useRef(0)
  const compactionState = compaction?.state ?? 'idle'
  const compactionRunning = compactionState === 'running'
  const previousCompactionState = useRef('idle')

  // Follow the globally selected workspace on first render, but let the user
  // inspect another one without switching the whole sidebar.
  useEffect(() => {
    if (!workspaces.length) return
    if (selectedId != null && workspaces.some((workspace) => workspace.id === selectedId)) return
    const fallback = workspaces.find((workspace) => workspace.id === currentWorkspaceId) ?? workspaces[0]
    setSelectedId(fallback.id)
  }, [workspaces, currentWorkspaceId, selectedId])

  const beforeParam = mode === 'before' && beforeDate ? beforeDate.format('YYYY-MM-DD') : undefined

  const loadUsage = useCallback(async () => {
    if (selectedId == null) {
      setUsage(null)
      setError(null)
      return
    }
    const seq = ++requestSeq.current
    setLoading(true)
    setError(null)
    try {
      const next = await getStorageUsage(selectedId, beforeParam)
      if (seq === requestSeq.current) setUsage(next)
    } catch (loadError) {
      if (seq === requestSeq.current) setError(loadError.message || 'Не удалось измерить хранилище')
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [selectedId, beforeParam])

  useEffect(() => { loadUsage() }, [loadUsage])

  // The compaction job lives in the API process and is polled, not awaited.
  const loadCompaction = useCallback(async () => {
    try {
      setCompaction(await getStorageCompaction())
    } catch {
      // An older API without the endpoint: the rest of the card still works.
    }
  }, [])

  useEffect(() => { loadCompaction() }, [loadCompaction])

  useEffect(() => {
    if (!compactionRunning) return undefined
    const timer = setInterval(loadCompaction, 3000)
    return () => clearInterval(timer)
  }, [compactionRunning, loadCompaction])

  // When the rewrite ends (successfully or not), the physical size may have
  // changed: re-read usage. The running state itself is polled above.
  useEffect(() => {
    if (previousCompactionState.current === 'running' && (compactionState === 'done' || compactionState === 'error')) {
      loadUsage()
    }
    previousCompactionState.current = compactionState
  }, [compactionState, loadUsage])

  const visibleUsage = usage && selectedId != null && Number(usage.workspace.id) === selectedId ? usage : null
  const cutoffReady = !beforeParam || visibleUsage?.beforeDate === beforeParam
  const selectedWorkspace = useMemo(
    () => workspaces.find((workspace) => workspace.id === selectedId) ?? null,
    [workspaces, selectedId],
  )

  // The confirmation speaks about the same slice the cleanup will touch.
  const preview = useMemo(() => {
    if (!visibleUsage || !cutoffReady) return null
    const older = Boolean(beforeParam)

    if (scope === 'details') {
      const source = older ? visibleUsage.details.older : visibleUsage.details
      const payloadCount = older ? source?.payloadCount : visibleUsage.details.payloadCount
      const payloadBytes = older ? source?.payloadBytes : visibleUsage.details.payloadBytes
      if (payloadCount == null) return null
      return { count: payloadCount, bytes: payloadBytes ?? 0 }
    }

    const runsSource = older ? visibleUsage.runs.older : visibleUsage.runs
    const detailsSource = older ? visibleUsage.details.older : visibleUsage.details
    if (!runsSource || !detailsSource) return null
    return { count: runsSource.count, bytes: runsSource.bytes + detailsSource.bytes }
  }, [visibleUsage, cutoffReady, beforeParam, scope])

  const affectedText = useMemo(() => {
    if (mode === 'before' && !beforeDate) return 'Выберите дату — покажем, сколько данных попадёт под очистку.'
    if (!visibleUsage || !cutoffReady) return 'Считаем объём…'
    if (!preview || preview.count === 0) return 'Под выбранные условия ничего не попадает.'
    return scope === 'details'
      ? `${runsLabel(preview.count)} с детализацией · ≈ ${formatBytes(preview.bytes)}`
      : `${runsLabel(preview.count)} · ≈ ${formatBytes(preview.bytes)}`
  }, [mode, beforeDate, visibleUsage, cutoffReady, preview, scope])

  const canPurge = Boolean(
    visibleUsage
    && preview
    && preview.count > 0
    && !loading
    && !compactionRunning
    && (mode !== 'before' || beforeDate),
  )

  const openConfirm = () => {
    setConfirmText('')
    setConfirmOpen(true)
  }

  const closeConfirm = () => {
    if (purging) return
    setConfirmOpen(false)
    setConfirmText('')
  }

  /** Starts the background `VACUUM FULL`; resolves `true` when the job was accepted. */
  const compactNow = useCallback(async () => {
    try {
      const status = await startStorageCompaction()
      setCompaction(status)
      setCompactAfter(false)
      message.info('Сжатие таблиц запущено — это может занять несколько минут')
      return true
    } catch (compactError) {
      message.error(compactError.message || 'Не удалось запустить сжатие таблиц')
      loadCompaction()
      return false
    }
  }, [loadCompaction, message])

  const openCompactConfirm = () => {
    modal.confirm({
      title: 'Сжать таблицы результатов?',
      okText: 'Сжать',
      cancelText: 'Отмена',
      content: (
        <div>
          <Paragraph>
            VACUUM FULL перепишет <Text code>TestResultDetail</Text> и <Text code>TestResult</Text>:
            вернёт диску место, которое очистка освободила внутри файлов.
          </Paragraph>
          <Paragraph>
            На время сжатия таблицы будут заблокированы. Интерфейс и приём результатов могут
            не отвечать, импорты — упасть по таймауту блокировки. Нужно свободное место на диске
            ≈ размеру таблиц; на больших базах операция занимает минуты.
          </Paragraph>
          <Paragraph type="secondary">
            Страницу можно закрыть — процесс продолжится на сервере, но остановка API прервёт сжатие.
          </Paragraph>
        </div>
      ),
      onOk: compactNow,
    })
  }

  const confirmed = Boolean(
    selectedWorkspace
    && confirmText.trim().toLowerCase() === selectedWorkspace.name.toLowerCase(),
  )

  const confirmPurge = async () => {
    if (!confirmed || !preview || selectedId == null) return
    const shouldCompact = compactAfter
    const payload = {
      workspaceId: selectedId,
      scope,
      ...(mode === 'before' && beforeDate ? { beforeDate: beforeDate.format('YYYY-MM-DD') } : {}),
    }
    setPurging(true)
    try {
      const result = await purgeStorage(payload)
      const freed = formatBytes(preview.bytes)
      if (scope === 'details') {
        message.success(`Детализация очищена: ${runsLabel(result.clearedDetails)} (≈ ${freed})`)
      } else {
        message.success(`Удалено: ${runsLabel(result.deletedRuns)} (≈ ${freed})`)
      }
      setConfirmOpen(false)
      setConfirmText('')
      setUsage(null)
      if (shouldCompact) {
        const started = await compactNow()
        // The compaction refreshes usage when it finishes; otherwise read the purge result now.
        if (!started) loadUsage()
      } else {
        loadUsage()
      }
    } catch (purgeError) {
      message.error(purgeError.message || 'Не удалось очистить данные')
    } finally {
      setPurging(false)
    }
  }

  const workspaceName = selectedWorkspace?.name ?? ''

  return (
    <Card
      className="settings-card storage-card"
      title={<Space size={8}>Хранилище <Tag color="gold">Данные</Tag></Space>}
      extra={(
        <Button
          type="text"
          icon={<ReloadOutlined />}
          onClick={loadUsage}
          loading={loading}
          disabled={selectedId == null || compactionRunning}
        >
          Обновить
        </Button>
      )}
    >
      <div className="storage-toolbar">
        <div className="storage-toolbar-copy">
          <Text strong>Рабочее пространство</Text>
          <Text type="secondary" className="storage-row-hint">
            Показатели и очистка относятся только к выбранному пространству.
          </Text>
        </div>
        <Select
          className="storage-workspace-select"
          value={selectedId ?? undefined}
          onChange={setSelectedId}
          placeholder="Выберите пространство"
          options={workspaces.map((workspace) => ({
            value: workspace.id,
            label: workspace.name,
            // rc-select copies the label into a native `title`, so hovering the
            // field or an option pops up the name that is already visible.
            title: '',
          }))}
          aria-label="Рабочее пространство для управления хранилищем"
          disabled={!workspaces.length || compactionRunning}
        />
      </div>

      {!workspaces.length ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Пока нет рабочих пространств" />
      ) : null}

      {error ? (
        <Alert
          type="error"
          showIcon
          message="Не удалось измерить хранилище"
          description={error}
          action={<Button size="small" onClick={loadUsage}>Повторить</Button>}
        />
      ) : null}

      {!error && selectedId != null && !visibleUsage ? (
        <div className="storage-loading">
          <Spin size="small" />
          <Text type="secondary">Считаем размеры…</Text>
        </div>
      ) : null}

      {compaction ? <CompactionAlert compaction={compaction} onRetry={openCompactConfirm} /> : null}

      {visibleUsage ? (
        <UsageSummary
          usage={visibleUsage}
          dbAction={(
            <Button
              className="storage-compact-button"
              size="small"
              icon={<CompressOutlined />}
              onClick={openCompactConfirm}
              disabled={compactionRunning || loading}
            >
              Сжать
            </Button>
          )}
        />
      ) : null}

      {visibleUsage ? (
        <div className="storage-cleanup">
          <div className="storage-cleanup-head">
            <Text strong>Очистка</Text>
            <Text type="secondary" className="storage-row-hint">
              Действие необратимо: удалённые строки нельзя вернуть из интерфейса.
              PostgreSQL переиспользует освободившееся место, но файл БД сам не уменьшается.
            </Text>
          </div>

          <div className="storage-field">
            <Text className="storage-field-label">Что удалить</Text>
            <Radio.Group value={scope} onChange={(event) => setScope(event.target.value)} disabled={compactionRunning}>
              <Space direction="vertical" size={10}>
                <Radio value="details">
                  <span className="storage-radio-title">Только детализацию</span>
                  <span className="storage-radio-hint">{SCOPE_HINTS.details}</span>
                </Radio>
                <Radio value="runs">
                  <span className="storage-radio-title">Все результаты</span>
                  <span className="storage-radio-hint">{SCOPE_HINTS.runs}</span>
                </Radio>
              </Space>
            </Radio.Group>
          </div>

          <div className="storage-field">
            <Text className="storage-field-label">За какой период</Text>
            <Space wrap size={12} align="center">
              <Radio.Group value={mode} onChange={(event) => setMode(event.target.value)} disabled={compactionRunning}>
                <Radio value="all">Всё время</Radio>
                <Radio value="before">Старше даты</Radio>
              </Radio.Group>
              {mode === 'before' ? (
                <DatePicker
                  value={beforeDate}
                  onChange={setBeforeDate}
                  format="DD.MM.YYYY"
                  placeholder="Выберите дату"
                  locale={ruRU.DatePicker}
                  disabled={compactionRunning}
                  disabledDate={(current) => Boolean(current) && current > dayjs().endOf('day')}
                  aria-label="Очистить данные старше выбранной даты"
                />
              ) : null}
            </Space>
            {mode === 'before' && beforeDate ? (
              <Text type="secondary" className="storage-row-hint">
                Попадут запуски с началом раньше {beforeDate.format('DD.MM.YYYY')} 00:00 UTC.
              </Text>
            ) : null}
          </div>

          <div className="storage-field">
            <div className="storage-toggle-row">
              <div className="storage-row-copy">
                <Text strong>Сжать таблицы после очистки</Text>
                <Text type="secondary" className="storage-row-hint">
                  VACUUM FULL перепишет таблицы и вернёт место диску. На время сжатия интерфейс и
                  приём результатов могут не отвечать; нужно свободное место ≈ размеру таблиц.
                </Text>
              </div>
              <Switch
                checked={compactAfter}
                onChange={setCompactAfter}
                disabled={compactionRunning}
                aria-label="Сжать таблицы после очистки"
              />
            </div>
          </div>

          <div className="storage-actions">
            <div className="storage-actions-copy">
              <Text strong>Будет затронуто</Text>
              <Text type="secondary" className="storage-row-hint">{affectedText}</Text>
            </div>
            <Button type="primary" danger icon={<DeleteOutlined />} onClick={openConfirm} disabled={!canPurge}>
              Очистить…
            </Button>
          </div>
        </div>
      ) : null}

      <Modal
        title={`Очистить хранилище «${workspaceName}»?`}
        open={confirmOpen}
        onCancel={closeConfirm}
        onOk={confirmPurge}
        okText={compactAfter ? 'Очистить и сжать' : 'Очистить'}
        cancelText="Отмена"
        okButtonProps={{ danger: true, disabled: !confirmed, loading: purging }}
        cancelButtonProps={{ disabled: purging }}
        maskClosable={!purging}
        closable={!purging}
        keyboard={!purging}
        destroyOnHidden
      >
        <Paragraph>{SCOPE_HINTS[scope]}</Paragraph>
        <Paragraph>
          Период:{' '}
          {mode === 'before' && beforeDate
            ? <>запуски с началом раньше <Text strong>{beforeDate.format('DD.MM.YYYY')}</Text> 00:00 UTC</>
            : <>всё время</>}.
        </Paragraph>
        <Paragraph>
          Будет затронуто:{' '}
          <Text strong>{preview ? `${runsLabel(preview.count)} · ≈ ${formatBytes(preview.bytes)}` : '—'}</Text>.
        </Paragraph>
        <Alert
          className="storage-confirm-alert"
          type="warning"
          showIcon
          message="Действие необратимо"
          description="Восстановить данные можно только из резервной копии БД. Файлы вложений на диске удалит их собственный срок хранения."
        />
        {compactAfter ? (
          <Alert
            className="storage-confirm-alert"
            type="info"
            showIcon
            message="После очистки будет запущено сжатие таблиц"
            description="VACUUM FULL заблокирует таблицы на время перезаписи: интерфейс и приём результатов могут не отвечать."
          />
        ) : null}
        <div className="storage-confirm">
          <Text type="secondary">
            Введите имя пространства <Text code>{workspaceName}</Text>, чтобы подтвердить:
          </Text>
          <Input
            value={confirmText}
            onChange={(event) => setConfirmText(event.target.value)}
            placeholder={workspaceName}
            aria-label="Подтверждение имени рабочего пространства"
            autoComplete="off"
            autoFocus
          />
        </div>
      </Modal>
    </Card>
  )
}
