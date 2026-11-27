import { useState } from 'react'
import { Button, Card, Empty, Table, Tag, Typography } from 'antd'
import ErrorPareto from './ErrorPareto'
import StatusBadge from './StatusBadge'
import { showRate } from '../utils'

const { Text } = Typography

// Six signature rows fit next to the (now shorter) Pareto chart; the rest of the
// list is opened by the toggle under the table.
const VISIBLE_ROWS = 6

function SignatureTests({ tests }) {
  const columns = [
    {
      title: 'ТЕСТ',
      dataIndex: 'name',
      render: (name, test) => (
        <div className="analytics-test-cell">
          <Text strong ellipsis={{ tooltip: test.name }}>{name}</Text>
          <Text type="secondary" ellipsis={{ tooltip: test.path }}>{test.path}</Text>
        </div>
      ),
    },
    { title: 'СТАТУС', dataIndex: 'status', width: 96, render: (status) => <StatusBadge status={status} /> },
    { title: 'ВЛАДЕЛЕЦ', dataIndex: 'owner', width: 140, ellipsis: true },
  ]
  return (
    <Table
      className="signature-tests-table"
      rowKey="path"
      size="small"
      tableLayout="fixed"
      columns={columns}
      dataSource={tests}
      pagination={false}
    />
  )
}

export default function SignatureSection({ signatures, failedTotal, emptyText = 'В отчёте нет падений' }) {
  const [expandedKeys, setExpandedKeys] = useState([])
  const [showAll, setShowAll] = useState(false)
  const expanded = expandedKeys.length > 0
  const collapsed = !showAll && signatures.length > VISIBLE_ROWS
  const visibleRows = collapsed ? signatures.slice(0, VISIBLE_ROWS) : signatures

  const columns = [
    {
      title: 'ПОДПИСЬ ОШИБКИ',
      dataIndex: 'signature',
      render: (signature, row) => (
        <div className="signature-cell">
          <Text ellipsis={{ tooltip: row.message }}>{signature}</Text>
          <Text type="secondary" ellipsis={{ tooltip: row.message }}>{row.message}</Text>
        </div>
      ),
    },
    { title: 'КОЛ-ВО', dataIndex: 'count', width: 84, align: 'right', sorter: (a, b) => a.count - b.count, render: (value) => <Tag color="red">{value}</Tag> },
    { title: 'ДОЛЯ', dataIndex: 'share', width: 76, align: 'right', sorter: (a, b) => a.share - b.share, render: (value) => showRate(Math.round(value * 100)) },
  ]
  return (
    <Card
      title="Подписи ошибок"
      className="analytics-card"
      extra={<Text type="secondary">Парето: столбцы — частота, линия — накопленная доля · клик по строке — тесты</Text>}
    >
      {failedTotal ? (
        <>
          <ErrorPareto data={signatures} />
          <Table
            className="signature-table"
            rowKey="signature"
            size="small"
            tableLayout="fixed"
            columns={columns}
            dataSource={visibleRows}
            pagination={false}
            scroll={showAll && !expanded ? { y: 520 } : undefined}
            expandable={{
              expandedRowKeys: expandedKeys,
              onExpandedRowsChange: (keys) => setExpandedKeys([...keys]),
              expandedRowRender: (row) => <SignatureTests tests={row.tests || []} />,
              rowExpandable: (row) => (row.tests?.length || 0) > 0,
              expandRowByClick: true,
            }}
          />
          {signatures.length > VISIBLE_ROWS && (
            <div className="signature-more">
              <Button type="link" size="small" style={{ padding: 0, height: 'auto' }} onClick={() => setShowAll((value) => !value)}>
                {showAll ? 'Свернуть' : `Показать все сообщения (${signatures.length})`}
              </Button>
            </div>
          )}
        </>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />}
    </Card>
  )
}
