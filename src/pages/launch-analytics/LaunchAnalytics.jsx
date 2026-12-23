import { useMemo, useState } from 'react'
import { Alert, Button, Card, Col, Row, Space, Tag, Typography } from 'antd'
import { ArrowLeftOutlined, FileTextOutlined, ReloadOutlined } from '@ant-design/icons'
import MetricCard from '../../components/MetricCard'
import ResultDetailsDrawer from '../../components/ResultDetailsDrawer'
import { envColors, runOriginMeta } from '../../constants'
import { formatDate, formatDuration } from '../../utils/format'
import { buildLaunchMetrics } from './metrics'
import TimelineSection from './TimelineSection'
import { showRate } from '../report-dashboard/utils'
import StatusChart from '../report-dashboard/components/StatusChart'
import DurationStats from '../report-dashboard/components/DurationStats'
import SuiteDurationTotals from '../report-dashboard/components/SuiteDurationTotals'
import OwnerSection from '../report-dashboard/components/OwnerSection'
import SuiteTable from '../report-dashboard/components/SuiteTable'
import SlowTests from '../report-dashboard/components/SlowTests'
import SignatureSection from '../report-dashboard/components/SignatureSection'
import AnalysisSection from '../report-dashboard/components/AnalysisSection'
import RetriesTable from './RetriesTable'

const { Title, Text } = Typography

function launchTitle(launch) {
  return launch.fileName || `Прогон ${launch.id.slice(0, 8)}`
}

export default function LaunchAnalytics({ launch, results, navigate, reload }) {
  // A fresh `[]` literal on every render would invalidate the metrics memo below.
  const rows = useMemo(() => results || [], [results])
  const metrics = useMemo(() => buildLaunchMetrics(rows, launch), [rows, launch])
  const [detailsId, setDetailsId] = useState(null)
  const showLaunch = () => navigate({ page: 'launch', launchId: launch.id })
  const origin = runOriginMeta[launch.origin] ?? runOriginMeta.unknown

  const header = (
    <>
      <div className="back-link" onClick={showLaunch}><ArrowLeftOutlined /> Назад к прогону</div>
      <div className="report-header analytics-header">
        <div>
          <Text className="eyebrow">АНАЛИТИКА ПРОГОНА · {String(launch.environment || '').toUpperCase()}</Text>
          <Title level={1}>{launchTitle(launch)}</Title>
          <Space wrap>
            <Tag color={envColors[launch.environment]}>{launch.environment}</Tag>
            <Tag color={origin.color}>{origin.label}</Tag>
            <Text type="secondary">{launch.projectName}</Text>
            <span className="dot-separator">·</span>
            <Text type="secondary">{formatDate(launch.startedAt || launch.createdAt, true)}</Text>
            <span className="dot-separator">·</span>
            <Text type="secondary">{metrics.attemptTotal} запусков · {metrics.suites.length} наборов</Text>
          </Space>
          <div className="launch-import-summary">
            <Text type="secondary">Сводка по результатам этого архива: история других прогонов не учитывается.</Text>
          </div>
        </div>
        <Space>
          <Button icon={<FileTextOutlined />} onClick={showLaunch}>Показать результаты</Button>
          <Button icon={<ReloadOutlined />} onClick={reload}>Обновить</Button>
        </Space>
      </div>
    </>
  )

  if (!metrics.total) {
    return (
      <>
        {header}
        <Alert
          type="info"
          showIcon
          message="В этом прогоне нет запусков"
          description="Аналитика появится, когда архив allure-results будет содержать новые результаты."
        />
      </>
    )
  }

  return (
    <>
      {header}

      <Row gutter={[12, 12]} className="analytics-metrics">
        <Col xs={24} sm={12} xl={6}><MetricCard label="Запусков" value={metrics.attemptTotal} note={`${metrics.uniqueTests} уникальных тестов · ${metrics.suites.length} наборов`} /></Col>
        <Col xs={24} sm={12} xl={6}><MetricCard label="Процент прохождения" value={showRate(metrics.passRate)} note={`${metrics.passed} из ${metrics.total}`} color="var(--success)" /></Col>
        <Col xs={24} sm={12} xl={6}><MetricCard label="Эффективный pass rate" value={showRate(metrics.effectivePassRate)} note={`${metrics.passed} из ${metrics.executed} прогнанных`} color="var(--success)" /></Col>
        <Col xs={24} sm={12} xl={6}><MetricCard label="Упавшие / сломанные" value={metrics.counts.failed + metrics.counts.broken} note={`${metrics.counts.failed} упало · ${metrics.counts.broken} сломано`} color="var(--failed)" /></Col>
        <Col xs={24} sm={12} xl={6}>
          <MetricCard
            label="Wall-clock"
            value={formatDuration(metrics.wallClock || null)}
            note={metrics.parallelism == null
              ? `сумма тестов ${formatDuration(metrics.duration)}`
              : `сумма тестов ${formatDuration(metrics.duration)} · параллелизм ×${metrics.parallelism.toFixed(1)}`}
          />
        </Col>
        <Col xs={24} sm={12} xl={6}><MetricCard label="p90 времени" value={formatDuration(metrics.p90)} note={`p50 ${formatDuration(metrics.p50)} · всего ${formatDuration(metrics.duration)}`} /></Col>
        <Col xs={24} sm={12} xl={6}>
          <MetricCard
            label="Повторы"
            value={metrics.retries}
            note={metrics.retryRows.length ? `${metrics.retryRows.length} тестов с повторами` : 'каждый тест запущен один раз'}
            color={metrics.retries ? 'var(--broken)' : undefined}
          />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <MetricCard
            label="Пропущено"
            value={metrics.counts.skipped}
            note={metrics.skippedShare == null ? 'нет прогнанных тестов' : `${metrics.skippedShare}% прогнанных`}
            color={metrics.counts.skipped ? 'var(--broken)' : undefined}
          />
        </Col>
      </Row>

      <AnalysisSection metrics={metrics} />

      <Row gutter={[12, 12]} className="analytics-charts" style={{ marginTop: 12 }}>
        <Col xs={24}><SignatureSection signatures={metrics.signatures} failedTotal={metrics.failedTotal} emptyText="В прогоне нет падений" /></Col>
      </Row>

      <Row gutter={[12, 12]} className="analytics-charts" style={{ marginTop: 12 }}>
        <Col xs={24} lg={8}><StatusChart counts={metrics.counts} total={metrics.total} showNoRun={false} /></Col>
        <Col xs={24} lg={16}><DurationStats metrics={metrics} /></Col>
      </Row>

      <Row gutter={[12, 12]} className="analytics-charts" style={{ marginTop: 12 }}>
        <Col xs={24}><OwnerSection owners={metrics.owners} showHistory={false} /></Col>
      </Row>

      <Row gutter={[12, 12]} className="analytics-charts" style={{ marginTop: 12 }}>
        <Col xs={24}><Card title="Наборы" className="analytics-card"><SuiteTable suites={metrics.suites} showNoRun={false} /></Card></Col>
      </Row>

      <Row gutter={[12, 12]} className="analytics-charts" style={{ marginTop: 12 }}>
        <Col xs={24}><TimelineSection results={rows} onOpenDetails={setDetailsId} /></Col>
      </Row>

      <Row gutter={[12, 12]} className="analytics-charts" style={{ marginTop: 12 }}>
        <Col xs={24}><SuiteDurationTotals suites={metrics.suites} scopeLabel="прогона" /></Col>
      </Row>

      <Row gutter={[12, 12]} className="analytics-charts" style={{ marginTop: 12 }}>
        <Col xs={24}><SlowTests tests={metrics.slowTests} /></Col>
      </Row>

      <Row gutter={[12, 12]} className="analytics-charts" style={{ marginTop: 12 }}>
        <Col xs={24}><RetriesTable rows={metrics.retryRows} retryFixed={metrics.retryFixed} regressed={metrics.regressed} /></Col>
      </Row>

      <ResultDetailsDrawer resultId={detailsId} open={detailsId != null} onClose={() => setDetailsId(null)} />
    </>
  )
}
