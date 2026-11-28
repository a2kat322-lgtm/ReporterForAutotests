import { useState } from 'react'
import { Table, Typography } from 'antd'
import { formatDuration } from '../../../utils/format'
import { STATUS_COLORS } from '../constants'
import { pct, TABLE_PREVIEW_ROWS } from '../utils'
import TableMore from '../../../components/TableMore'

const { Text } = Typography

// Static column set: rebuilt columns make antd Table re-render every row.
const columns = [
  { title: 'НАБОР', dataIndex: 'suiteName', width: 220, render: (name) => <Text ellipsis={{ tooltip: name }}>{name}</Text> },
  { title: 'ВСЕГО', dataIndex: 'total', width: 74, align: 'right', sorter: (a, b) => a.total - b.total },
  { title: 'SUCCESS', dataIndex: 'passed', width: 92, align: 'right', sorter: (a, b) => a.passed - b.passed, render: (value) => <span style={{ color: STATUS_COLORS.passed }}>{value ?? 0}</span> },
  { title: 'FAIL+BROKEN', key: 'failed', width: 112, align: 'right', sorter: (a, b) => (a.failed + a.broken) - (b.failed + b.broken), render: (_, row) => <span style={{ color: STATUS_COLORS.failed }}>{row.failed + row.broken}</span> },
  { title: 'NO RUN', dataIndex: 'no_run', width: 82, align: 'right', sorter: (a, b) => a.no_run - b.no_run },
  { title: 'PASS RATE', dataIndex: 'passRate', width: 100, align: 'right', sorter: (a, b) => a.passRate - b.passRate, render: pct },
  { title: 'P90', dataIndex: 'p90', width: 100, align: 'right', sorter: (a, b) => (a.p90 || 0) - (b.p90 || 0), render: formatDuration },
]

// `y` — режим прокрутки по умолчанию; «Показать все» снимает ограничение высоты,
// и весь список разворачивается на странице.
const scroll = { x: 810, y: 300 }

export default function SuiteTable({ suites }) {
  const [expanded, setExpanded] = useState(false)
  const collapsible = suites.length > TABLE_PREVIEW_ROWS

  return (
    <>
      <Table
        rowKey="suiteName"
        size="small"
        columns={columns}
        dataSource={suites}
        pagination={false}
        scroll={expanded ? { x: scroll.x } : scroll}
      />
      {collapsible && (
        <TableMore
          expanded={expanded}
          onToggle={() => setExpanded((value) => !value)}
          showLabel={`Показать все (${suites.length})`}
          hideLabel="Свернуть в прокрутку"
        />
      )}
    </>
  )
}
