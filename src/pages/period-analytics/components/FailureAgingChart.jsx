import { Card, Empty, Typography } from 'antd'
import { ColumnChart } from '../../../components/charts'

const { Text } = Typography

export default function FailureAgingChart({ aging }) {
  const data = aging.buckets || []
  return (
    <Card
      title="Возраст текущих падений"
      className="analytics-card"
      extra={<Text type="secondary">дни внутри периода</Text>}
    >
      {aging.totalCurrentFailures ? (
        <ColumnChart rows={data} labelKey="label" valueKey="count" color="var(--chart-failed)" height={280} />
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Нет текущих падений" />}
    </Card>
  )
}
