import { Card } from 'antd'
import { formatPercent } from '../utils/format'

const resultSegments = [
  { key: 'passed', label: 'Passed', color: 'var(--chart-passed)' },
  { key: 'failed', label: 'Failed', color: 'var(--chart-failed)' },
  { key: 'broken', label: 'Broken', color: 'var(--chart-broken)' },
  { key: 'skipped', label: 'Skipped', color: 'var(--chart-skipped)' },
]

function reasonLabel(reason) {
  return reason === '(null)' ? 'Не указана' : reason
}

/**
 * Ring chart of the report results with the legend and the failure reasons
 * breakdown to the right of it. Counts come from the whole report, not from the
 * filtered table below: the filters narrow the list of cases, not the summary.
 */
export default function ResultsChart({ counts, total, reasons = [] }) {
  let offset = 0
  const segments = resultSegments.map((segment) => {
    const value = counts[segment.key]
    const dash = total ? `${(value / total) * 100} ${100 - (value / total) * 100}` : '0 100'
    const currentOffset = offset
    offset += total ? (value / total) * 100 : 0
    return { ...segment, value, dash, offset: -currentOffset }
  })
  // Hundredths, not whole percents: a handful of failures in a large run must
  // stay visible instead of rounding up to a misleading `100%`.
  const passedRate = total ? formatPercent(counts.passed, total) : '0%'
  const failureTotal = (counts.failed || 0) + (counts.broken || 0)

  return (
    <Card className="results-chart-card">
      <div className="results-chart">
        <div className="results-donut" role="img" aria-label={`Результаты тестов: ${resultSegments.map(({ label, key }) => `${label} ${counts[key]}`).join(', ')}`}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle className="results-donut-track" cx="60" cy="60" r="48" />
            {segments.map(({ key, color, dash, offset: dashOffset }) => (
              <circle key={key} cx="60" cy="60" r="48" fill="none" stroke={color} strokeWidth="12" strokeDasharray={dash} strokeDashoffset={dashOffset} pathLength="100" />
            ))}
          </svg>
          <div className="results-donut-center">
            <strong className={passedRate.length > 5 ? 'results-donut-rate-long' : undefined}>{passedRate}</strong>
            <span>пройдено</span>
          </div>
        </div>
        <div className="results-legend">
          <div className="results-legend-title">Результаты тестов <span>всего {total}</span></div>
          {segments.map(({ key, label, color, value }) => (
            <div className="results-legend-row" key={key}>
              <span className="results-legend-label"><i style={{ backgroundColor: color }} />{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
        <div className="results-reasons">
          <div className="results-legend-title">Причины падения <span>всего {failureTotal}</span></div>
          {reasons.length ? reasons.map(({ reason, count }) => (
            <div className="results-reasons-row" key={reason}>
              <span className="results-reasons-label" title={reasonLabel(reason)}>{reasonLabel(reason)}</span>
              <strong>{count}</strong>
            </div>
          )) : <div className="results-reasons-empty">Падений нет</div>}
        </div>
      </div>
    </Card>
  )
}
