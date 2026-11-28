import { Card, Empty, Typography } from 'antd'
import { DonutChart } from '../../../components/charts'
import { LIFECYCLE_META } from '../constants'

const { Text } = Typography

export default function LifecycleChart({ lifecycle, total }) {
  // Цвет берётся из метаданных категории и едет вместе со строкой: отбрасывание
  // нулевых категорий не сдвигает цвета на соседние значения.
  const data = LIFECYCLE_META
    .map((item) => ({ type: item.label, value: lifecycle[item.key] || 0, color: item.color }))
    .filter((item) => item.value > 0)
  return (
    <Card title="Lifecycle тестов" className="analytics-card" extra={<Text type="secondary">тестов в каталоге: {total}</Text>}>
      {data.length ? (
        <DonutChart
          rows={data}
          labelKey="type"
          valueKey="value"
          height={280}
          centerLabel="Тестов"
        />
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Нет данных о lifecycle" />}
    </Card>
  )
}
