import { useEffect, useMemo, useState } from 'react'
import { Card, Empty, Slider, Typography } from 'antd'
import { TimelineChart } from '../../components/charts'
import { Legend } from '../../components/charts/ChartPrimitives'
import { formatSeconds } from '../../components/charts/chartUtils'
import { formatDuration } from '../../utils/format'
import { statuses } from '../report-dashboard/constants'
import { buildTimeline, collectTimelineItems } from './timeline'

const { Text } = Typography
const STATUS_SERIES = statuses.filter(({ key }) => key !== 'no_run')

/**
 * Allure-style timeline of one launch: one bar per test execution, one row per
 * reconstructed worker lane. The threshold slider hides short executions, the
 * range slider zooms into a time interval (labels show time since the first
 * start), clicking a bar opens the run detail drawer.
 */
export default function TimelineSection({ results, onOpenDetails }) {
  const items = useMemo(() => collectTimelineItems(results), [results])
  const bounds = useMemo(() => buildTimeline(items), [items])
  const [minDuration, setMinDuration] = useState(0)
  const [zoom, setZoom] = useState([0, bounds.span])

  // A reloaded launch is a different timeline: filters start from the full run.
  useEffect(() => {
    setMinDuration(0)
    setZoom([0, bounds.span])
  }, [bounds])

  const visible = useMemo(
    () => (minDuration > 0 ? items.filter((item) => item.duration >= minDuration) : items),
    [items, minDuration],
  )
  const layout = useMemo(() => buildTimeline(visible, bounds.origin), [visible, bounds.origin])

  const maxSpan = Math.max(1, bounds.span)
  const windowStart = Math.min(Math.max(zoom[0], 0), maxSpan - 1)
  const windowEnd = Math.min(Math.max(zoom[1], windowStart + 1), maxSpan)
  const thresholdMax = Math.max(1, Math.round(bounds.maxDuration))
  const hint = bounds.workerLanes > 0
    ? (bounds.unkeyed > 0
      ? `Дорожки — потоки из Allure (host/thread). Для ${bounds.unkeyed} запусков без этих меток дорожки восстановлены по интервалам.`
      : 'Дорожки — потоки из Allure (host/thread): на одной дорожке выполнялись запуски одного воркера.')
    : 'В этом прогоне нет host/thread: дорожки восстановлены по интервалам старт–финиш.'

  if (!items.length) {
    return (
      <Card title="Таймлайн прогона" className="analytics-card">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="В прогоне нет запусков с временем старта и окончания" />
      </Card>
    )
  }

  return (
    <Card
      title="Таймлайн прогона"
      className="analytics-card"
      extra={(
        <Text type="secondary">
          Потоки: {layout.lanes.length} · Запуски: {visible.length}{minDuration > 0 ? ` из ${items.length}` : ''}
        </Text>
      )}
    >
      <div className="timeline-control">
        <Text type="secondary">Только дольше</Text>
        <Slider
          min={0}
          max={thresholdMax}
          step={1}
          value={minDuration}
          disabled={bounds.maxDuration <= 0}
          tooltip={{ formatter: formatDuration }}
          onChange={setMinDuration}
        />
        <Text type="secondary">{minDuration > 0 ? formatDuration(minDuration) : 'все'}</Text>
      </div>

      {layout.lanes.length ? (
        <TimelineChart
          lanes={layout.lanes}
          zoomStart={windowStart}
          zoomEnd={windowEnd}
          series={STATUS_SERIES}
          onSelect={onOpenDetails}
        />
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={`Нет запусков дольше ${formatDuration(minDuration)}`}
        />
      )}

      <div className="timeline-control timeline-zoom">
        <Text type="secondary">Масштаб</Text>
        <Slider
          range
          min={0}
          max={maxSpan}
          step={1}
          value={zoom}
          tooltip={{ formatter: (value) => formatSeconds(value / 1000) }}
          onChange={setZoom}
        />
        <Text type="secondary">{formatSeconds(windowStart / 1000)} — {formatSeconds(windowEnd / 1000)}</Text>
      </div>

      <div className="timeline-footer">
        <Legend series={STATUS_SERIES} />
        <Text type="secondary">
          {hint} Время на оси — от старта первого запуска, ретраи выделены штриховкой.
        </Text>
      </div>
    </Card>
  )
}
