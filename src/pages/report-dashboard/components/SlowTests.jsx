import { useState } from 'react'
import { Card, Table, Typography } from 'antd'
import TableMore from '../../../components/TableMore'
import { formatDuration } from '../../../utils/format'
import { testDisplayName } from '../../../utils/reportView'
import StatusBadge from './StatusBadge'

const { Text } = Typography

// Пять строк помещается в область прокрутки; «Показать все» снимает высоту
// и разворачивает рейтинг на странице.
const VISIBLE_ROWS = 5
const ROW_HEIGHT = 79

export default function SlowTests({ tests }) {
  const [expanded, setExpanded] = useState(false)
  const columns = [
    {
      title: 'ТЕСТ',
      dataIndex: 'name',
      render: (name, test) => (
        <div className="analytics-test-cell">
          <Text strong ellipsis={{ tooltip: test.path }}>{testDisplayName(test)}</Text>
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
        scroll={expanded ? undefined : { y: VISIBLE_ROWS * ROW_HEIGHT }}
      />
      {tests.length > VISIBLE_ROWS && (
        <TableMore
          expanded={expanded}
          onToggle={() => setExpanded((value) => !value)}
          showLabel={`Показать все (${tests.length})`}
        />
      )}
    </Card>
  )
}
