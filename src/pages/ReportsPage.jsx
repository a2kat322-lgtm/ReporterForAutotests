import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { App, Button, Card, Empty, Popconfirm, Space, Table, Typography } from 'antd'
import { ArrowLeftOutlined, BarChartOutlined, DeleteOutlined, EditOutlined, ExperimentOutlined, FileTextOutlined, PlusOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons'
import ReportModal from '../components/ReportModal'
import ReportsSummaryChart from '../components/ReportsSummaryChart'
import PageHeading from '../components/PageHeading'
import { APP_TIME_ZONE } from '../constants'
import { formatDate, formatDateOnly } from '../utils/format'
import { createReport, deleteReport, updateReport } from '../services/dataService'

// The catalog modal (plus its table, upload and file parser) is only reachable
// from the "Каталог тестов" button, so it must not sit in the entry chunk.
const TestCatalogModal = lazy(() => import('../components/TestCatalogModal'))

const { Text } = Typography

const cardBody = { padding: 0 }
const emptyText = <Empty description="Пока нет отчётов" />

export default function ReportsPage({ data, period, navigate, reload }) {
  const [modalOpen, setModalOpen] = useState(false)
  const [editingReport, setEditingReport] = useState(null)
  // Mount the lazy catalog chunk on first open, then keep it mounted: the close
  // animation still runs, and reopening does not re-download the module.
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [catalogMounted, setCatalogMounted] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const { message } = App.useApp()
  const reports = useMemo(() => data.reports.filter((item) => item.periodId === period.id), [data.reports, period.id])

  // `editingReport` is kept until the next open, so the modal title does not flip
  // during the closing animation.
  const openCreate = useCallback(() => {
    setEditingReport(null)
    setModalOpen(true)
  }, [])

  const openEdit = useCallback((report) => {
    setEditingReport(report)
    setModalOpen(true)
  }, [])

  const save = async (values) => {
    const editing = editingReport != null
    try {
      if (editing) await updateReport(editingReport.id, values)
      else await createReport({ ...values, periodId: period.id })
      setModalOpen(false)
      message.success(editing ? `Отчёт «${values.name}» обновлён` : 'Отчёт создан')
      reload()
      return true
    } catch (error) {
      message.error(error.message || (editing ? 'Не удалось обновить отчёт' : 'Не удалось создать отчёт'))
      return false
    }
  }

  const remove = useCallback(async (report) => {
    setDeletingId(report.id)
    try {
      await deleteReport(report.id)
      message.success(`Отчёт «${report.name}» удалён`)
      reload()
    } catch (error) {
      message.error(error.message || 'Не удалось удалить отчёт')
    } finally {
      setDeletingId(null)
    }
  }, [message, reload])

  // Action column closes over remove(), so columns are built per component instance.
  const columns = useMemo(() => [
    {
      title: 'ОТЧЁТ',
      dataIndex: 'name',
      render: (name, report) => (
        <div className="report-cell">
          <div className="report-icon"><FileTextOutlined /></div>
          <div><Text strong>{name}</Text><Text type="secondary" className="period-id">{formatDateOnly(report.startDate)} — {formatDateOnly(report.endDate)}</Text><Text type="secondary" className="period-id">{report.id}</Text></div>
        </div>
      ),
    },
    { title: 'СОЗДАН', dataIndex: 'createdAt', render: (value) => formatDate(value, true) },
    {
      title: '',
      width: 128,
      render: (_, report) => (
        <span onClick={(event) => event.stopPropagation()}>
          <Button type="text" icon={<EditOutlined />} onClick={() => openEdit(report)} aria-label={`Изменить отчёт ${report.name}`} />
          <Popconfirm
            title="Удалить этот отчёт?"
            description="Сохранённые запуски автоматизации остаются; удаляется только сам отчёт."
            okText="Удалить"
            okButtonProps={{ danger: true, loading: deletingId === report.id }}
            cancelText="Отмена"
            onConfirm={() => remove(report)}
          >
            <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Удалить отчёт ${report.name}`} />
          </Popconfirm>
          <Button type="text" icon={<RightOutlined />} aria-label={`Открыть отчёт ${report.name}`} />
        </span>
      ),
    },
  ], [deletingId, openEdit, remove])

  return (
    <>
      <div className="back-link" onClick={() => navigate({ page: 'periods' })}><ArrowLeftOutlined /> Назад к периодам</div>
      <PageHeading
        eyebrow={`${period.environment.toUpperCase()} · ${formatDateOnly(period.startedAt)} — ${formatDateOnly(period.endedAt)} · дни в ${APP_TIME_ZONE}`}
        title={period.name}
        description="Отчёты и автоматические запуски тестов для этого тестового периода."
        action={
          <Space>
            <Button size="large" icon={<BarChartOutlined />} onClick={() => navigate({ page: 'periodAnalytics', periodId: period.id, period })}>Аналитика периода</Button>
            <Button size="large" icon={<ExperimentOutlined />} onClick={() => { setCatalogMounted(true); setCatalogOpen(true) }}>Каталог тестов</Button>
            <Button type="primary" size="large" icon={<PlusOutlined />} onClick={openCreate}>Новый отчёт</Button>
          </Space>
        }
      />
      <div className="toolbar">
        <Text type="secondary"><strong className="toolbar-count">{reports.length}</strong> отчётов</Text>
        <Button icon={<ReloadOutlined />} onClick={reload}>Обновить</Button>
      </div>
      <ReportsSummaryChart reports={reports} summaries={data.reportSummaries || []} cumulative={data.cumulative} />
      <Card className="table-card" styles={{ body: cardBody }}>
        <Table
          rowKey="id"
          columns={columns}
          dataSource={reports}
          pagination={false}
          onRow={(report) => ({ onClick: () => navigate({ page: 'report', periodId: period.id, reportId: report.id, period, report }) })}
          locale={{ emptyText }}
        />
      </Card>
      <ReportModal open={modalOpen} onCancel={() => setModalOpen(false)} onSubmit={save} report={editingReport} />
      {catalogMounted && (
        <Suspense fallback={null}>
          <TestCatalogModal open={catalogOpen} onClose={() => setCatalogOpen(false)} environment={period.environment} workspaceId={period.workspaceId} />
        </Suspense>
      )}
    </>
  )
}
