import { Card, Table, Typography } from 'antd'
import { formatDuration } from '../../../utils/format'
import StatusBadge from './StatusBadge'

const { Text } = Typography

// Five rows at a time; the rest of the ranking is reachable by scrolling inside
// the table instead of growing the whole card.
const VISIBLE_ROWS = 5
const ROW_HEIGHT = 79

export default function SlowTests({ tests }) {
  const columns = [
    {
      title: 'ТЕСТ',
      dataIndex: 'name',
      render: (name, test) => (
        <div className="analytics-test-cell">
          <Text strong ellipsis={{ tooltip: test.path }}>{name || test.caseName}</Text>
          <Text type="secondary" ellipsis={{ tooltip: test.path }}>{test.path}</Text>
        </div>
      ),
    },
    { title: 'СТАТУС', dataIndex: 'status', width: 110, render: (status) => <StatusBadge status={status} /> },
    { title: 'ДЛИТЕЛЬНОСТЬ', dataIndex: 'durationMs', width: 130, render: formatDuration },
  ]

  return (
    <Card title="Самые длительные тест-кейсы" className="analytics-card">
      <Table
        className="slow-tests-table"
        rowKey={(test) => test.rowKey || test.path}
        tableLayout="fixed"
        columns={columns}
        dataSource={tests}
        pagination={false}
        size="small"
        locale={{ emptyText: 'Нет данных о времени' }}
        scroll={{ y: VISIBLE_ROWS * ROW_HEIGHT }}
      />
    </Card>
  )
}
