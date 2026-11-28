import { useCallback, useMemo, useState } from 'react'
import { App, Button, Card, Empty, Popconfirm, Switch, Table, Tag, Typography } from 'antd'
import { DeleteOutlined, EditOutlined, FolderOpenOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import PeriodModal from '../components/PeriodModal'
import PageHeading from '../components/PageHeading'
import { APP_TIME_ZONE, envColors } from '../constants'
import { dateOnly, formatBoundary, todayInZone } from '../utils/format'
import { createPeriod, deletePeriod, updatePeriod } from '../services/dataService'

const { Text } = Typography

const cardBody = { padding: 0 }
const emptyText = <Empty description="Пока нет тестовых периодов" />

export default function PeriodsPage({ data, navigate, reload, workspaceId }) {
  const [modalOpen, setModalOpen] = useState(false)
  const [editingPeriod, setEditingPeriod] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const [onlyCurrentPeriods, setOnlyCurrentPeriods] = useState(true)
  const { message } = App.useApp()

  const visiblePeriods = useMemo(() => {
    if (!onlyCurrentPeriods) return data.periods
    const today = todayInZone(APP_TIME_ZONE)
    return data.periods.filter((period) => {
      const startedAt = dateOnly(period.startedAt)
      const endedAt = dateOnly(period.endedAt)
      return today >= startedAt && today <= endedAt
    })
  }, [data.periods, onlyCurrentPeriods])

  // `editingPeriod` is kept until the next open, so the modal title does not flip
  // during the closing animation.
  const openCreate = useCallback(() => {
    setEditingPeriod(null)
    setModalOpen(true)
  }, [])

  const openEdit = useCallback((period) => {
    setEditingPeriod(period)
    setModalOpen(true)
  }, [])

  const save = async (values) => {
    const editing = editingPeriod != null
    try {
      if (editing) await updatePeriod(editingPeriod.id, values)
      else await createPeriod({ ...values, workspaceId })
      setModalOpen(false)
      message.success(editing ? `Период «${values.name}» обновлён` : 'Период создан')
      reload()
      return true
    } catch (error) {
      message.error(error.message || (editing ? 'Не удалось обновить период' : 'Не удалось создать период'))
      return false
    }
  }

  const remove = useCallback(async (period) => {
    setDeletingId(period.id)
    try {
      await deletePeriod(period.id)
      message.success(`Период «${period.name}» удалён`)
      reload()
    } catch (error) {
      message.error(error.message || 'Не удалось удалить период')
    } finally {
      setDeletingId(null)
    }
  }, [message, reload])

  // Action column closes over remove(), so columns are built per component instance.
  const columns = useMemo(() => [
    {
      title: (
        <div className="period-table-heading">
          <span>ПЕРИОД</span>
          <label className="period-current-filter">
            <Text type="secondary">Активен сегодня</Text>
            <Switch
              size="small"
              checked={onlyCurrentPeriods}
              onChange={setOnlyCurrentPeriods}
              aria-label="Показывать только периоды, активные сегодня"
            />
          </label>
        </div>
      ),
      dataIndex: 'name',
      key: 'name',
      render: (name, period) => (
        <div className="period-cell">
          <div className="period-icon"><FolderOpenOutlined /></div>
          <div><Text strong>{name}</Text><Text type="secondary" className="period-id">#{period.id}</Text></div>
        </div>
      ),
    },
    { title: 'ОКРУЖЕНИЕ', dataIndex: 'environment', render: (value) => <Tag color={envColors[value]}>{value}</Tag> },
    {
      title: 'ПЕРИОД ТЕСТИРОВАНИЯ',
      render: (_, period) => <Text>{formatBoundary(period.startedAt, period.startedAtTime)} <span className="period-arrow">→</span> {formatBoundary(period.endedAt, period.endedAtTime)}</Text>,
    },
    { title: 'РЕЗУЛЬТАТЫ', render: () => <Text type="secondary">Откройте период для просмотра отчётов</Text> },
    {
      title: (
        <div className="period-actions-heading">
          <Button
            type="primary"
            size="small"
            icon={<PlusOutlined />}
            onClick={(event) => { event.stopPropagation(); openCreate() }}
          >
            Добавить
          </Button>
        </div>
      ),
      width: 164,
      render: (_, period) => (
        <span onClick={(event) => event.stopPropagation()}>
          <Button type="text" icon={<EditOutlined />} onClick={() => openEdit(period)} aria-label={`Изменить период ${period.name}`} />
          <Popconfirm
            title="Удалить этот период?"
            description="Все отчёты в этом периоде также будут удалены. Сохранённые запуски автоматизации останутся."
            okText="Удалить"
            okButtonProps={{ danger: true, loading: deletingId === period.id }}
            cancelText="Отмена"
            onConfirm={() => remove(period)}
          >
            <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Удалить период ${period.name}`} />
          </Popconfirm>
        </span>
      ),
    },
  ], [deletingId, onlyCurrentPeriods, openCreate, openEdit, remove])

  return (
    <>
      <PageHeading

        title="Тестовые периоды"
        description="Организуйте запуски тестов по релизу, окружению или любому циклу тестирования."
      />
      <div className="toolbar">
        <Text type="secondary"><strong className="toolbar-count">{visiblePeriods.length}</strong> из {data.periods.length} периодов · время считается в {APP_TIME_ZONE}</Text>
      </div>
      <Card className="table-card" styles={{ body: cardBody }}>
        <Table
          rowKey="id"
          columns={columns}
          dataSource={visiblePeriods}
          pagination={false}
          onRow={(period) => ({ onClick: () => navigate({ page: 'reports', periodId: period.id, period }) })}
          locale={{ emptyText }}
        />
      </Card>
      <PeriodModal open={modalOpen} onCancel={() => setModalOpen(false)} onSubmit={save} period={editingPeriod} />
    </>
  )
}
