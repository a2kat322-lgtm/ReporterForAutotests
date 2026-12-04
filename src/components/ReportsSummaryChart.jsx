import { Card, Empty, Progress, Typography } from 'antd'
import { dateOnly, timeOfDay } from '../utils/format'

const segments = [
  { key: 'passed', label: 'Passed', color: 'var(--chart-passed)' },
  { key: 'failed', label: 'Failed', color: 'var(--chart-failed)' },
  { key: 'broken', label: 'Broken', color: 'var(--chart-broken)' },
  { key: 'skipped', label: 'Skipped', color: 'var(--chart-skipped)' },
]

const { Text } = Typography

export default function ReportsSummaryChart({ reports, summaries, cumulative }) {
  if (!reports.length) return null

  const summaryById = new Map(summaries.map((item) => [String(item.reportId), item]))
  // Newest on top, oldest at the bottom — the same order as the report table below.
  const orderedReports = [...reports].sort((a, b) => {
    const startOrder = `${dateOnly(b.startDate)}T${timeOfDay(b.startTime)}`.localeCompare(
      `${dateOnly(a.startDate)}T${timeOfDay(a.startTime)}`,
    )
    if (startOrder !== 0) return startOrder
    const createdOrder = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    if (createdOrder !== 0) return createdOrder
    return Number(b.id) - Number(a.id)
  })
  const maxTotal = Math.max(...orderedReports.map((report) => summaryById.get(String(report.id))?.total || 0), 1)

  return (
    <Card title="Результаты по отчётам" className="reports-summary-card">
      {cumulative && (
        <div className="reports-summary-cumulative" aria-label="Накопительный результат по всем отчётам">
          <div className="reports-summary-cumulative-heading">
            <Text strong>Накопительный результат</Text>
            <Text type="secondary">{cumulative.passed} из {cumulative.total} пройдено</Text>
          </div>
          <Progress
            percent={cumulative.total ? Math.round(cumulative.passed / cumulative.total * 100) : 0}
            strokeColor="var(--chart-passed)"
            trailColor="var(--track)"
            showInfo
          />
        </div>
      )}
      {summaries.length ? (
        <div className="reports-summary-chart" role="img" aria-label="Количество результатов тестов по каждому отчёту">
          {orderedReports.map((report) => {
            const summary = summaryById.get(String(report.id)) || { counts: {}, total: 0 }
            return (
              <div className="reports-summary-row" key={report.id}>
                <div className="reports-summary-label" title={report.name}>{report.name}</div>
                <div className="reports-summary-bar" title={`${summary.total} тестов всего`}>
                  {segments.map(({ key, color, label }) => {
                    const value = summary.counts[key] || 0
                    if (!value) return null
                    const percentage = summary.total ? Math.round((value / summary.total) * 100) : 0
                    return (
                      <span
                        key={key}
                        className="reports-summary-segment"
                        style={{ width: `${(value / maxTotal) * 100}%`, backgroundColor: color }}
                        title={`${label}: ${value} (${percentage}%)`}
                      >
                        <span>{value} · {percentage}%</span>
                      </span>
                    )
                  })}
                </div>
                <Text type="secondary" className="reports-summary-total">{summary.total}</Text>
              </div>
            )
          })}
        </div>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Пока нет данных о результатах" />}
      <div className="reports-summary-legend">
        {segments.map(({ label, color }) => <span key={label}><i style={{ backgroundColor: color }} />{label}</span>)}
      </div>
    </Card>
  )
}
