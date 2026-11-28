import { useMemo, useState } from 'react'
import { Empty, Table, Typography } from 'antd'
import { STATUS_COLORS } from '../constants'
import { TABLE_PREVIEW_ROWS } from '../utils'
import TableMore from '../../../components/TableMore'

const { Text } = Typography

const countOf = (cells, code) => cells.filter((value) => value === code).length

const failedCell = (value, color) => (value
  ? <span style={{ color }}>{value}</span>
  : <Text type="secondary">—</Text>)

// Static column set: rebuilt columns make antd Table re-render every row.
const columns = [
  {
    title: 'ТЕСТ',
    key: 'name',
    render: (_, row) => (
      <div className="period-report-cell">
        <Text strong>{row.name}</Text>
        <Text type="secondary">{row.path}</Text>
      </div>
    ),
  },
  { title: 'НАБОР', dataIndex: 'suiteName', width: 200, render: (name) => <Text ellipsis={{ tooltip: name }}>{name}</Text> },
  { title: 'ВЛАДЕЛЕЦ', dataIndex: 'owner', width: 140, render: (owner) => <Text type="secondary">{owner || '—'}</Text> },
  {
    title: 'FAILED',
    dataIndex: 'failed',
    width: 84,
    align: 'right',
    sorter: (a, b) => a.failed - b.failed,
    render: (value) => failedCell(value, STATUS_COLORS.failed),
  },
  {
    title: 'BROKEN',
    dataIndex: 'broken',
    width: 86,
    align: 'right',
    sorter: (a, b) => a.broken - b.broken,
    render: (value) => failedCell(value, STATUS_COLORS.broken),
  },
  { title: 'NO RUN', dataIndex: 'noRun', width: 84, align: 'right', sorter: (a, b) => a.noRun - b.noRun, render: (value) => failedCell(value, STATUS_COLORS.no_run) },
]

const scroll = { x: 780, y: 320 }
/**
 * Tests the catalog never showed as passed in any report of the period: the
 * same rule as the KPI `neverPassed`, so the counts always agree. A test that
 * only ever ran with `no_run`/`skipped` is listed too.
 */
export default function NeverPassedTable({ matrix }) {
  const [expanded, setExpanded] = useState(false)
  const rows = useMemo(() => matrix.rows
    .filter((row) => !row.cells.includes('p'))
    .map((row) => ({
      ...row,
      failed: countOf(row.cells, 'f'),
      broken: countOf(row.cells, 'b'),
      noRun: countOf(row.cells, 'n'),
    }))
    .sort((left, right) => (right.failed + right.broken) - (left.failed + left.broken)
      || right.noRun - left.noRun
      || left.name.localeCompare(right.name, 'ru', { sensitivity: 'base' })),
  [matrix.rows])

  if (!rows.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Все тесты каталога проходили хотя бы раз" />
  }

  const collapsible = rows.length > TABLE_PREVIEW_ROWS

  return (
    <>
      <Table
        className="period-never-passed-table"
        rowKey="path"
        size="small"
        columns={columns}
        dataSource={rows}
        pagination={false}
        scroll={expanded ? { x: scroll.x } : scroll}
      />
      {collapsible && (
        <TableMore
          expanded={expanded}
          onToggle={() => setExpanded((value) => !value)}
          showLabel={`Показать все (${rows.length})`}
          hideLabel="Свернуть в прокрутку"
        />
      )}
    </>
  )
}
