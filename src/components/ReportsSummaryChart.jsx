import { Card, Empty, Progress, Typography } from 'antd'
import { dateOnly, formatCount, timeOfDay } from '../utils/format'

const segments = [
  { key: 'passed', label: 'Passed', color: 'var(--chart-passed)' },
  { key: 'failed', label: 'Failed', color: 'var(--chart-failed)' },
  { key: 'broken', label: 'Broken', color: 'var(--chart-broken)' },
  { key: 'skipped', label: 'Skipped', color: 'var(--chart-skipped)' },
]

// A failed test in a report of thousands is a fraction of a pixel on the bar,
// so the numbers live under the bar instead of inside the segments.
const percentFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

function formatPercent(value, total) {
  if (!total || !value) return '0%'
  const percent = value / total * 100
  if (percent < 0.1) return '<0,1%'
  if (percent < 10) return `${percentFormat.format(percent)}%`
  return `${Math.round(percent)}%`
}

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
        <div className="reports-summary-chart" role="list" aria-label="Количество результатов тестов по каждому отчёту">
          {orderedReports.map((report) => {
            const summary = summaryById.get(String(report.id)) || { counts: {}, total: 0 }
            const total = summary.total || 0
            const parts = segments
              .map((segment) => ({ ...segment, value: summary.counts[segment.key] || 0 }))
              .filter((segment) => segment.value > 0)
            return (
              <div className="reports-summary-row" role="listitem" key={report.id}>
                <div className="reports-summary-label" title={report.name}>{report.name}</div>
                <div className="reports-summary-content">
                  <div className="reports-summary-bar" title={`${formatCount(total)} тестов всего`} aria-hidden="true">
                    {parts.map(({ key, color, value, label }) => (
                      <span
                        key={key}
                        className="reports-summary-segment"
                        style={{ width: `${(value / maxTotal) * 100}%`, backgroundColor: color }}
                        title={`${label}: ${formatCount(value)} (${formatPercent(value, total)})`}
                      />
                    ))}
                  </div>
                  {parts.length > 0 && (
                    <div className="reports-summary-breakdown">
                      {parts.map(({ key, color, label, value }) => (
                        <span className="reports-summary-stat" key={key}>
                          <i style={{ backgroundColor: color }} aria-hidden="true" />
                          {label}
                          <strong>{formatCount(value)}</strong>
                          <span className="reports-summary-percent">{formatPercent(value, total)}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <Text type="secondary" className="reports-summary-total">{formatCount(total)}</Text>
              </div>
            )
          })}
        </div>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Пока нет данных о результатах" />}
    </Card>
  )
}
