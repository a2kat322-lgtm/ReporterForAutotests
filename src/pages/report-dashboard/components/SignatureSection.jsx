import { useEffect, useRef, useState } from 'react'
import { App, Button, Card, Empty, Table, Tag, Tooltip, Typography } from 'antd'
import { CopyOutlined } from '@ant-design/icons'
import TableMore from '../../../components/TableMore'
import { copyText } from '../../../utils/clipboard'
import ErrorPareto from './ErrorPareto'
import StatusBadge from './StatusBadge'
import { showRate } from '../utils'

const { Text } = Typography

// Столько строк помещается в прокрутку 520 px рядом с графиком Парето; если
// подписей больше, появляется переключатель «Показать все».
const SCROLL_ROWS = 10

/** Unique test paths of one error signature; retries of the same test appear once. */
function signaturePaths(row) {
  return [...new Set((row.tests || []).map((test) => test.path).filter(Boolean))]
}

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
  const { message } = App.useApp()
  const [expandedKeys, setExpandedKeys] = useState([])
  // Режим отображения: по умолчанию список прокручивается, «Показать все» снимает высоту.
  const [expanded, setExpanded] = useState(false)
  const tableRef = useRef(null)

  // A click on a Pareto column opens the same drill-down the table row does.
  const selectSignature = (signature) => {
    setExpandedKeys((keys) => (keys.length === 1 && keys[0] === signature ? [] : [signature]))
  }

  const copySignaturePaths = async (row) => {
    const paths = signaturePaths(row)
    if (!paths.length) return
    const copied = await copyText(paths.join(','))
    if (copied) message.success(`Скопировано путей: ${paths.length}`)
    else message.error('Не удалось скопировать пути')
  }

  useEffect(() => {
    const key = expandedKeys[0]
    if (!key || !tableRef.current) return
    const rows = tableRef.current.querySelectorAll('tr.ant-table-row')
    const row = [...rows].find((element) => element.dataset.rowKey === key)
    row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [expandedKeys])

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
    {
      title: '',
      key: 'actions',
      width: 44,
      align: 'center',
      render: (_, row) => {
        const paths = signaturePaths(row)
        return (
          <Tooltip title={paths.length ? `Скопировать пути тестов (${paths.length})` : 'Нет тестов для копирования'}>
            <span onClick={(event) => event.stopPropagation()}>
              <Button
                type="text"
                size="small"
                icon={<CopyOutlined />}
                disabled={!paths.length}
                onClick={() => copySignaturePaths(row)}
                aria-label={`Скопировать пути тестов для ошибки «${row.signature}»`}
              />
            </span>
          </Tooltip>
        )
      },
    },
  ]
  return (
    <Card
      title="Подписи ошибок"
      className="analytics-card"
      extra={<Text type="secondary">Парето: столбцы — частота, линия — накопленная доля · клик по столбцу или строке — тесты</Text>}
    >
      {failedTotal ? (
        <>
          <ErrorPareto data={signatures} onSelect={selectSignature} />
          <div ref={tableRef}>
            <Table
              className="signature-table"
              rowKey="signature"
              size="small"
              tableLayout="fixed"
              columns={columns}
              dataSource={signatures}
              pagination={false}
              // Открытый drill-down не должен терять высоту под своей областью прокрутки.
              scroll={expanded || expandedKeys.length ? undefined : { y: 520 }}
              expandable={{
                expandedRowKeys: expandedKeys,
                onExpandedRowsChange: (keys) => setExpandedKeys([...keys]),
                expandedRowRender: (row) => <SignatureTests tests={row.tests || []} />,
                rowExpandable: (row) => (row.tests?.length || 0) > 0,
                expandRowByClick: true,
              }}
            />
          </div>
          {signatures.length > SCROLL_ROWS && (
            <TableMore
              expanded={expanded}
              onToggle={() => setExpanded((value) => !value)}
              showLabel={`Показать все (${signatures.length})`}
            />
          )}
        </>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />}
    </Card>
  )
}
