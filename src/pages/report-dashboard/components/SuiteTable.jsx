import { useState } from 'react'
import { Table, Typography } from 'antd'
import TableMore from '../../../components/TableMore'
import { formatDuration } from '../../../utils/format'
import { showRate } from '../utils'

const { Text } = Typography

// Столько строк примерно помещается в прокрутку 300 px; больше — нужен переключатель.
const SCROLL_ROWS = 7
const SCROLL_HEIGHT = 300

// No horizontal scroll width: the name column has no fixed width, so the table
// stretches to the whole card instead of stopping at the sum of numeric columns.
export default function SuiteTable({ suites, showNoRun = true }) {
  const [expanded, setExpanded] = useState(false)
  const columns = [
    { title: 'НАБОР', dataIndex: 'name', render: (name) => <Text ellipsis={{ tooltip: name }}>{name}</Text> },
    { title: 'ВСЕГО', dataIndex: 'total', width: 72, align: 'right', sorter: (a, b) => a.total - b.total },
    { title: 'PASS RATE', dataIndex: 'passRate', width: 100, align: 'right', sorter: (a, b) => (a.passRate || 0) - (b.passRate || 0), render: showRate },
    { title: 'SUCCESS', dataIndex: 'passed', width: 92, align: 'right', sorter: (a, b) => a.passed - b.passed, render: (value) => <span style={{ color: 'var(--success)' }}>{value ?? 0}</span> },
    { title: 'FAIL+BROKEN', key: 'failed', width: 118, align: 'right', sorter: (a, b) => (a.failed + a.broken) - (b.failed + b.broken), render: (_, row) => <span style={{ color: 'var(--failed)' }}>{row.failed + row.broken}</span> },
    ...(showNoRun ? [{ title: 'NO RUN', dataIndex: 'noRun', width: 80, align: 'right', sorter: (a, b) => a.noRun - b.noRun }] : []),
    { title: 'P90', dataIndex: 'p90', width: 84, align: 'right', sorter: (a, b) => (a.p90 || 0) - (b.p90 || 0), render: formatDuration },
  ]
  return (
    <>
      <Table
        className="suite-analytics-table"
        rowKey="name"
        size="small"
        tableLayout="fixed"
        columns={columns}
        dataSource={suites}
        pagination={false}
        scroll={expanded ? undefined : { y: SCROLL_HEIGHT }}
      />
      {suites.length > SCROLL_ROWS && (
        <TableMore
          expanded={expanded}
          onToggle={() => setExpanded((value) => !value)}
          showLabel={`Показать все (${suites.length})`}
        />
      )}
    </>
  )
}
