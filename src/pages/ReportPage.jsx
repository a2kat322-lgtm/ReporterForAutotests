import { useState } from 'react'
import { Button, Space, Tag, Typography } from 'antd'
import { ArrowLeftOutlined, BarChartOutlined, ReloadOutlined, UploadOutlined } from '@ant-design/icons'
import ResultsExplorer from '../components/ResultsExplorer'
import AllureUploadModal from '../components/AllureUploadModal'
import ResultDetailsDrawer from '../components/ResultDetailsDrawer'
import { APP_TIME_ZONE, envColors } from '../constants'
import { formatBoundary } from '../utils/format'

const { Title, Text } = Typography

export default function ReportPage({ data, period, report, navigate, reload }) {
  const [detailsId, setDetailsId] = useState(null)
  const [uploadOpen, setUploadOpen] = useState(false)

  return (
    <>
      <div className="back-link" onClick={() => navigate({ page: 'reports', periodId: period.id, period })}><ArrowLeftOutlined /> Назад к {period.name}</div>
      <div className="report-header">
        <div>
          <Text className="eyebrow">ОТЧЁТ · {formatBoundary(report.startDate, report.startTime)} — {formatBoundary(report.endDate, report.endTime)} · время в {APP_TIME_ZONE}</Text>
          <Title level={1}>{report.name}</Title>
          <Space>
            <Tag color={envColors[period.environment]}>{period.environment}</Tag>
            <Text type="secondary">{period.name}</Text>
            <span className="dot-separator">·</span>
            <Text type="secondary">Создал {report.author}</Text>
          </Space>
        </div>
        <Space>
          <Button icon={<UploadOutlined />} onClick={() => setUploadOpen(true)}>Импорт allure-results</Button>
          <Button icon={<BarChartOutlined />} onClick={() => navigate({ page: 'analytics', periodId: period.id, reportId: report.id, period, report })}>Открыть аналитику</Button>
          <Button icon={<ReloadOutlined />} onClick={reload}>Обновить результаты</Button>
        </Space>
      </div>
      <ResultsExplorer results={data.results} reload={reload} onOpenDetails={setDetailsId} />

      <AllureUploadModal
        open={uploadOpen}
        workspaceId={period.workspaceId}
        environment={period.environment}
        onClose={() => setUploadOpen(false)}
        onImported={reload}
      />
      <ResultDetailsDrawer resultId={detailsId} open={detailsId != null} onClose={() => setDetailsId(null)} />
    </>
  )
}
