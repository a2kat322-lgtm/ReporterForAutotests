import { useState } from 'react'
import { Table, Tag, Typography } from 'antd'
import { formatBoundary, formatDuration } from '../../../utils/format'
import { STATUS_COLORS } from '../constants'
import { pct, TABLE_PREVIEW_ROWS } from '../utils'
import TableMore from '../../../components/TableMore'

const { Text } = Typography

// The API returns reports in chronological order; the table shows the newest first,
// so "the last reports" are the top rows of the reversed list.

// Static column set: rebuilt columns make antd Table re-render every row.
const columns = [
  {
    title: 'ОТЧЁТ',
    key: 'name',
    width: 180,
    fixed: 'left',
    render: (_, row) => (
      <div className="period-report-cell">
        <Text strong>{row.name}</Text>
        <Text type="secondary">{formatBoundary(row.startDate, row.startTime)} — {formatBoundary(row.endDate, row.endTime)}</Text>
      </div>
    ),
  },
  { title: 'ВСЕГО', dataIndex: 'total', key: 'total', width: 60, align: 'right', sorter: (a, b) => a.total - b.total },
  { title: 'PASSED', dataIndex: ['counts', 'passed'], key: 'passed', width: 64, align: 'right', sorter: (a, b) => a.counts.passed - b.counts.passed, render: (value) => <span style={{ color: STATUS_COLORS.passed }}>{value}</span> },
  { title: 'FAILED', dataIndex: ['counts', 'failed'], key: 'failed', width: 62, align: 'right', sorter: (a, b) => a.counts.failed - b.counts.failed, render: (value) => <span style={{ color: STATUS_COLORS.failed }}>{value}</span> },
  { title: 'BROKEN', dataIndex: ['counts', 'broken'], key: 'broken', width: 66, align: 'right', sorter: (a, b) => a.counts.broken - b.counts.broken, render: (value) => <span style={{ color: STATUS_COLORS.broken }}>{value}</span> },
  { title: 'SKIPPED', dataIndex: ['counts', 'skipped'], key: 'skipped', width: 68, align: 'right', sorter: (a, b) => a.counts.skipped - b.counts.skipped },
  { title: 'NO RUN', dataIndex: ['counts', 'no_run'], key: 'no_run', width: 64, align: 'right', sorter: (a, b) => a.counts.no_run - b.counts.no_run },
  { title: 'PASS RATE', dataIndex: 'passRate', key: 'passRate', width: 84, align: 'right', sorter: (a, b) => a.passRate - b.passRate, render: pct },
  { title: 'COVERAGE', dataIndex: 'coverage', key: 'coverage', width: 84, align: 'right', sorter: (a, b) => a.coverage - b.coverage, render: pct },
  { title: 'P90', dataIndex: 'p90', key: 'p90', width: 80, align: 'right', sorter: (a, b) => (a.p90 || 0) - (b.p90 || 0), render: formatDuration },
  { title: 'FLAKY', dataIndex: 'flaky', key: 'flaky', width: 60, align: 'right', sorter: (a, b) => a.flaky - b.flaky, render: (value) => value ? <Tag color="orange" title="Флаки-тесты периода, попавшие в этот отчёт: в одном отчёте проходили, в другом падали">{value}</Tag> : <Text type="secondary">—</Text> },
  { title: 'РЕГРЕССЫ', dataIndex: 'newFailures', key: 'newFailures', width: 88, align: 'right', sorter: (a, b) => a.newFailures - b.newFailures, render: (value) => value ? <Tag color="red">{value}</Tag> : <Text type="secondary">—</Text> },
  { title: 'FIXED', dataIndex: 'fixed', key: 'fixed', width: 72, align: 'right', sorter: (a, b) => a.fixed - b.fixed, render: (value) => value ? <Tag color="green">{value}</Tag> : <Text type="secondary">—</Text> },
  { title: 'АНАЛИЗ', dataIndex: 'analysisRate', key: 'analysisRate', width: 76, align: 'right', sorter: (a, b) => a.analysisRate - b.analysisRate, render: pct },
]

const scroll = { x: 1120 }

export default function ReportComparison({ reports, period, navigate }) {
  const [showAll, setShowAll] = useState(false)
  const collapsible = reports.length > TABLE_PREVIEW_ROWS
  // Самый новый отчёт — сверху, самый ранний — внизу.
  const newestFirst = [...reports].reverse()
  const rows = collapsible && !showAll ? newestFirst.slice(0, TABLE_PREVIEW_ROWS) : newestFirst

  return (
    <>
      <Table
        className="period-comparison-table"
        rowKey="reportId"
        size="small"
        columns={columns}
        dataSource={rows}
        pagination={false}
        scroll={scroll}
        onRow={(row) => ({
          onClick: () => navigate({
            page: 'analytics',
            periodId: period.id,
            reportId: row.reportId,
            period,
            report: {
              id: row.reportId,
              name: row.name,
              startDate: row.startDate,
              startTime: row.startTime,
              endDate: row.endDate,
              endTime: row.endTime,
            },
          }),
        })}
      />
      {collapsible && (
        <TableMore
          expanded={showAll}
          onToggle={() => setShowAll((value) => !value)}
          showLabel={`Показать все отчёты (${reports.length})`}
          hideLabel={`Свернуть до последних ${TABLE_PREVIEW_ROWS}`}
        />
      )}
    </>
  )
}
