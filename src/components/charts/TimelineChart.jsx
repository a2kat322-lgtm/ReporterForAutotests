import { EmptyChart } from './ChartPrimitives'
import { WIDTH, formatSeconds, truncate } from './chartUtils'
import { formatDuration } from '../../utils/format'

const MARGIN = { top: 14, right: 18, bottom: 38, left: 150 }
const ROW_HEIGHT = 22
const BAR_HEIGHT = 14
const MIN_BAR_WIDTH = 2
const RETRY_PATTERN_ID = 'timeline-retry-hatch'

/** Candidate tick steps in ms; the first one that keeps ~6 labels wins. */
const TIME_STEPS = [
  1, 2, 5,
  10, 20, 50, 100, 200, 500,
  1000, 2000, 5000, 10000, 15000, 30000,
  60000, 120000, 300000, 600000, 900000, 1800000,
  3600000, 7200000, 14400000, 21600000, 43200000,
]

function niceTicks(start, end) {
  const target = Math.max(end - start, 1) / 6
  const step = TIME_STEPS.find((candidate) => candidate >= target) ?? Math.ceil(target / 3600000) * 3600000
  const ticks = []
  for (let tick = Math.ceil(start / step) * step; tick <= end + 1e-6; tick += step) ticks.push(tick)
  return ticks
}

function barTitle(item, meta) {
  const attempt = item.attemptTotal > 1 ? ` · попытка ${item.attemptIndex + 1} из ${item.attemptTotal}` : ''
  const retry = item.attemptIndex < item.attemptTotal - 1 ? ' · ретрай' : ''
  const worker = [item.host, item.thread].filter(Boolean).join(' / ')
  return [
    item.name,
    `${meta?.label ?? item.status} · ${formatDuration(item.duration)}${attempt}${retry}`,
    `старт +${formatSeconds(item.offsetStart / 1000)}, финиш +${formatSeconds(item.offsetEnd / 1000)}`,
    worker ? `поток: ${worker}` : '',
    item.path,
  ].filter(Boolean).join('\n')
}

/** Milliseconds for sub-second windows, seconds/minutes/hours above. */
function axisLabel(offset, span) {
  return span < 1000 ? `${Math.round(offset)}ms` : formatSeconds(offset / 1000)
}

/**
 * Worker rows of a launch timeline. `lanes` comes from `buildTimeline`: each
 * lane is either a real Allure worker (`host` + `thread`) or a synthetic lane
 * packed from intervals. Offsets are milliseconds since the launch start;
 * `zoomStart`/`zoomEnd` restrict the visible time window. `series` maps a
 * status to its label and color.
 */
export function TimelineChart({ lanes, zoomStart, zoomEnd, series, onSelect }) {
  if (!lanes.length) return <EmptyChart label="Нет запусков для отображения" />

  const windowStart = Math.max(0, Math.min(zoomStart, zoomEnd))
  const windowEnd = Math.max(windowStart + 1, Math.max(zoomStart, zoomEnd))
  const plotWidth = WIDTH - MARGIN.left - MARGIN.right
  const plotHeight = lanes.length * ROW_HEIGHT
  const height = MARGIN.top + plotHeight + MARGIN.bottom
  const x = (offset) => MARGIN.left + ((offset - windowStart) / (windowEnd - windowStart)) * plotWidth
  const metaByStatus = new Map((series || []).map((item) => [item.key, item]))
  const ticks = niceTicks(windowStart, windowEnd)
  const interactive = typeof onSelect === 'function'

  return (
    <div className="simple-chart">
      <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label="Таймлайн запусков тестов по потокам">
        <defs>
          <pattern id={RETRY_PATTERN_ID} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--ink-on-bright)" strokeOpacity="0.38" strokeWidth="2" />
          </pattern>
        </defs>

        {ticks.map((tick) => {
          const px = x(tick)
          return (
            <g key={tick}>
              <line x1={px} x2={px} y1={MARGIN.top} y2={MARGIN.top + plotHeight} className="chart-grid" />
              <text x={px} y={MARGIN.top + plotHeight + 22} textAnchor="middle" className="chart-axis">
                {axisLabel(tick, windowEnd - windowStart)}
              </text>
            </g>
          )
        })}

        {lanes.map((lane, laneIndex) => {
          const laneTop = MARGIN.top + laneIndex * ROW_HEIGHT
          return (
            <g key={laneIndex}>
              {laneIndex % 2 === 1 ? (
                <rect x={MARGIN.left} y={laneTop} width={plotWidth} height={ROW_HEIGHT} fill="var(--track)" opacity="0.45" />
              ) : null}
              <text x={MARGIN.left - 8} y={laneTop + ROW_HEIGHT / 2 + 4} textAnchor="end" className="chart-axis timeline-lane-label">
                <title>{lane.title ?? lane.label}</title>
                {truncate(lane.label, 22)}
              </text>
              {lane.items.map((item) => {
                if (item.offsetEnd < windowStart || item.offsetStart >= windowEnd) return null
                const meta = metaByStatus.get(item.status)
                const title = barTitle(item, meta)
                const from = Math.max(item.offsetStart, windowStart)
                const to = Math.min(item.offsetEnd, windowEnd)
                const barX = x(from)
                const barWidth = Math.min(Math.max(x(to) - x(from), MIN_BAR_WIDTH), WIDTH - MARGIN.right - barX)
                const barY = laneTop + (ROW_HEIGHT - BAR_HEIGHT) / 2
                const isRetry = item.attemptIndex < item.attemptTotal - 1
                const activate = () => onSelect(item.resultId)
                return (
                  <g key={`${item.resultId}-${item.attemptIndex}-${laneIndex}`}>
                    <rect
                      className="timeline-bar"
                      x={barX}
                      y={barY}
                      width={barWidth}
                      height={BAR_HEIGHT}
                      rx="3"
                      fill={meta?.color ?? 'var(--chart-skipped)'}
                      stroke="var(--surface)"
                      strokeWidth="1"
                      role={interactive ? 'button' : undefined}
                      tabIndex={interactive ? 0 : undefined}
                      aria-label={interactive
                        ? `${item.name}, ${meta?.label ?? item.status}, ${formatDuration(item.duration)}${lane.label ? `, ${lane.label}` : ''} — открыть детали`
                        : undefined}
                      onClick={interactive ? activate : undefined}
                      onKeyDown={interactive ? (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          activate()
                        }
                      } : undefined}
                    >
                      <title>{title}</title>
                    </rect>
                    {isRetry ? (
                      <rect
                        x={barX}
                        y={barY}
                        width={barWidth}
                        height={BAR_HEIGHT}
                        rx="3"
                        fill={`url(#${RETRY_PATTERN_ID})`}
                        pointerEvents="none"
                      />
                    ) : null}
                  </g>
                )
              })}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
