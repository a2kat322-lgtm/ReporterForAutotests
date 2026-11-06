import { Card, Empty, Table, Tag, Typography } from 'antd'
import StatusBadge from '../report-dashboard/components/StatusBadge'
import { formatDuration } from '../../utils/format'

const { Text } = Typography

export default function RetriesTable({ rows, retryFixed, regressed }) {
  const columns = [
    {
      title: 'ТЕСТ',
      dataIndex: 'name',
      render: (name, row) => (
        <div className="analytics-test-cell">
          <Text strong ellipsis={{ tooltip: row.path }}>{name}</Text>
          <Text type="secondary" ellipsis={{ tooltip: row.path }}>{row.path}</Text>
        </div>
      ),
    },
    { title: 'ЗАПУСКОВ', dataIndex: 'attempts', width: 96, align: 'right', sorter: (a, b) => a.attempts - b.attempts },
    {
      title: 'ХОД ЗАПУСКОВ',
      dataIndex: 'statuses',
      width: 220,
      render: (statuses) => (
        <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}>
          {statuses.map((status, index) => <StatusBadge key={`${status}-${index}`} status={status} />)}
        </span>
      ),
    },
    { title: 'ПЕРВЫЙ', dataIndex: 'firstStatus', width: 108, render: (status) => <StatusBadge status={status} /> },
    { title: 'ПОСЛЕДНИЙ', dataIndex: 'lastStatus', width: 108, render: (status) => <StatusBadge status={status} /> },
    {
      title: 'ИТОГ',
      key: 'outcome',
      width: 124,
      render: (_, row) => row.retryFixed
        ? <Tag color="green">исправлен</Tag>
        : row.regressed ? <Tag color="red">регресс</Tag> : <Text type="secondary">—</Text>,
    },
    { title: 'ДЛИТЕЛЬНОСТЬ', dataIndex: 'durationMs', width: 130, align: 'right', sorter: (a, b) => a.durationMs - b.durationMs, render: formatDuration },
  ]

  return (
    <Card
      title="Повторы внутри прогона"
      className="analytics-card"
      extra={<Text type="secondary">исправлено повтором: {retryFixed} · регресс: {regressed}</Text>}
    >
      {rows.length
        ? <Table rowKey="path" size="small" tableLayout="fixed" columns={columns} dataSource={rows} pagination={false} scroll={{ x: 1000, y: 320 }} />
        : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Повторов не было — каждый тест запущен один раз" />}
    </Card>
  )
}
