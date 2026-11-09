import { useCallback, useMemo, useState } from 'react'
import { App, Button, Card, Empty, Popconfirm, Switch, Table, Tag, Typography } from 'antd'
import { DeleteOutlined, EditOutlined, FolderOpenOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import PhaseModal from '../components/PhaseModal'
import PageHeading from '../components/PageHeading'
import { APP_TIME_ZONE, envColors } from '../constants'
import { dateOnly, formatDateOnly, todayInZone } from '../utils/format'
import { createPhase, deletePhase, updatePhase } from '../services/dataService'

const { Text } = Typography

const cardBody = { padding: 0 }
const emptyText = <Empty description="Пока нет тестовых фаз" />

export default function PhasesPage({ data, navigate, reload, workspaceId }) {
  const [modalOpen, setModalOpen] = useState(false)
  const [editingPhase, setEditingPhase] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const [onlyCurrentPhases, setOnlyCurrentPhases] = useState(true)
  const { message } = App.useApp()

  const visiblePhases = useMemo(() => {
    if (!onlyCurrentPhases) return data.phases
    const today = todayInZone(APP_TIME_ZONE)
    return data.phases.filter((phase) => {
      const startedAt = dateOnly(phase.startedAt)
      const endedAt = dateOnly(phase.endedAt)
      return today >= startedAt && today <= endedAt
    })
  }, [data.phases, onlyCurrentPhases])

  // `editingPhase` is kept until the next open, so the modal title does not flip
  // during the closing animation.
  const openCreate = useCallback(() => {
    setEditingPhase(null)
    setModalOpen(true)
  }, [])

  const openEdit = useCallback((phase) => {
    setEditingPhase(phase)
    setModalOpen(true)
  }, [])

  const save = async (values) => {
    const editing = editingPhase != null
    try {
      if (editing) await updatePhase(editingPhase.id, values)
      else await createPhase({ ...values, workspaceId })
      setModalOpen(false)
      message.success(editing ? `Фаза «${values.name}» обновлена` : 'Фаза создана')
      reload()
      return true
    } catch (error) {
      message.error(error.message || (editing ? 'Не удалось обновить фазу' : 'Не удалось создать фазу'))
      return false
    }
  }

  const remove = useCallback(async (phase) => {
    setDeletingId(phase.id)
    try {
      await deletePhase(phase.id)
      message.success(`Фаза «${phase.name}» удалена`)
      reload()
    } catch (error) {
      message.error(error.message || 'Не удалось удалить фазу')
    } finally {
      setDeletingId(null)
    }
  }, [message, reload])

  // Action column closes over remove(), so columns are built per component instance.
  const columns = useMemo(() => [
    {
      title: (
        <div className="phase-table-heading">
          <span>ФАЗА</span>
          <label className="phase-current-filter">
            <Text type="secondary">Активна сегодня</Text>
            <Switch
              size="small"
              checked={onlyCurrentPhases}
              onChange={setOnlyCurrentPhases}
              aria-label="Показывать только фазы, активные сегодня"
            />
          </label>
        </div>
      ),
      dataIndex: 'name',
      key: 'name',
      render: (name, phase) => (
        <div className="phase-cell">
          <div className="phase-icon"><FolderOpenOutlined /></div>
          <div><Text strong>{name}</Text><Text type="secondary" className="phase-id">#{phase.id}</Text></div>
        </div>
      ),
    },
    { title: 'ОКРУЖЕНИЕ', dataIndex: 'environment', render: (value) => <Tag color={envColors[value]}>{value}</Tag> },
    {
      title: 'ПЕРИОД ТЕСТИРОВАНИЯ',
      render: (_, phase) => <Text>{formatDateOnly(phase.startedAt)} <span className="period-arrow">→</span> {formatDateOnly(phase.endedAt)}</Text>,
    },
    { title: 'РЕЗУЛЬТАТЫ', render: () => <Text type="secondary">Откройте фазу для просмотра отчётов</Text> },
    {
      title: (
        <div className="phase-actions-heading">
          <Button
            type="primary"
            size="small"
            icon={<PlusOutlined />}
            onClick={(event) => { event.stopPropagation(); openCreate() }}
          >
            Добавить фазу
          </Button>
        </div>
      ),
      width: 164,
      render: (_, phase) => (
        <span onClick={(event) => event.stopPropagation()}>
          <Button type="text" icon={<EditOutlined />} onClick={() => openEdit(phase)} aria-label={`Изменить фазу ${phase.name}`} />
          <Popconfirm
            title="Удалить эту фазу?"
            description="Все отчёты в этой фазе также будут удалены. Сохранённые запуски автоматизации останутся."
            okText="Удалить"
            okButtonProps={{ danger: true, loading: deletingId === phase.id }}
            cancelText="Отмена"
            onConfirm={() => remove(phase)}
          >
            <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Удалить фазу ${phase.name}`} />
          </Popconfirm>
          <Button type="text" icon={<RightOutlined />} aria-label={`Открыть фазу ${phase.name}`} />
        </span>
      ),
    },
  ], [deletingId, onlyCurrentPhases, openCreate, openEdit, remove])

  return (
    <>
      <PageHeading
        eyebrow="УПРАВЛЕНИЕ ТЕСТИРОВАНИЕМ"
        title="Тестовые фазы"
        description="Организуйте запуски тестов по релизу, окружению или любому циклу тестирования."
      />
      <div className="toolbar">
        <Text type="secondary"><strong className="toolbar-count">{visiblePhases.length}</strong> из {data.phases.length} фаз · дни считаются в {APP_TIME_ZONE}</Text>
      </div>
      <Card className="table-card" styles={{ body: cardBody }}>
        <Table
          rowKey="id"
          columns={columns}
          dataSource={visiblePhases}
          pagination={false}
          onRow={(phase) => ({ onClick: () => navigate({ page: 'reports', phaseId: phase.id, phase }) })}
          locale={{ emptyText }}
        />
      </Card>
      <PhaseModal open={modalOpen} onCancel={() => setModalOpen(false)} onSubmit={save} phase={editingPhase} />
    </>
  )
}
