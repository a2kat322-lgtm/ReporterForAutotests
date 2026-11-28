import { App, Button, Input, Popover, Tooltip, Typography } from 'antd'
import {
  CaretDownOutlined,
  CaretUpOutlined,
  CopyOutlined,
  DownOutlined,
  FilterOutlined,
  MinusSquareOutlined,
  PlusSquareOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import { copyText } from '../../utils/clipboard'
import { formatTestDuration, getStatusMeta, statusOrder, StatusIcon } from './meta'

const { Text } = Typography

const columns = [
  { key: 'order', label: 'Порядок', className: 'allure-col-order' },
  { key: 'name', label: 'Название', className: 'allure-col-name' },
  { key: 'duration', label: 'Длительность', className: 'allure-col-duration' },
  { key: 'status', label: 'Статус', className: 'allure-col-status' },
]

function SortButton({ column, sort, onSort }) {
  const active = sort.key === column.key
  return (
    <button
      type="button"
      className={`allure-sort${active ? ' active' : ''} ${column.className}`}
      onClick={() => onSort(column.key)}
      aria-label={`Сортировать по «${column.label}»`}
    >
      {column.label}
      {active
        ? (sort.dir === 'asc' ? <CaretUpOutlined /> : <CaretDownOutlined />)
        : <CaretDownOutlined className="allure-sort-idle" />}
    </button>
  )
}

function suiteCounts(tests) {
  const counts = {}
  for (const test of tests) counts[test.status] = (counts[test.status] || 0) + 1
  return counts
}

/**
 * Left pane of the experimental report: a collapsible suite tree with Allure-ish
 * status chips, search and sorting. Selection is driven by `rowKey`, so it
 * survives data reloads after feedback is saved.
 */
export default function SuiteTree({
  suites,
  total,
  counts,
  statuses,
  onToggleStatus,
  search,
  onSearchChange,
  sort,
  onSort,
  expandedKeys,
  onToggleSuite,
  onExpandAll,
  onCollapseAll,
  selectedKey,
  onSelect,
  filtersContent,
  filtersActive,
}) {
  const { message } = App.useApp()
  // Every case of the filtered tree, not only the expanded rows: the clipboard
  // gets what the current search and filters select, one `class#method` per case.
  const hasTests = suites.some((suite) => suite.tests.length > 0)

  async function copyPaths() {
    const paths = [...new Set(suites.flatMap((suite) => suite.tests.map((test) => test.path)).filter(Boolean))]
    if (!paths.length) return
    const copied = await copyText(paths.join(', '))
    if (copied) message.success(`Скопировано путей: ${paths.length}`)
    else message.error('Не удалось скопировать пути')
  }

  return (
    <>
      <div className="allure-list-head">
        <div className="allure-list-title">
          Наборы <span className="allure-list-total">{total}</span>
        </div>
        <div className="allure-list-actions">
          <Input
            size="small"
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Поиск кейса"
            className="allure-search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
          />
          <Tooltip title={hasTests ? 'Скопировать пути всех тестов из списка' : 'В списке нет тестов'}>
            <span>
              <Button
                size="small"
                type="text"
                icon={<CopyOutlined />}
                disabled={!hasTests}
                onClick={copyPaths}
                aria-label="Скопировать пути всех тестов из списка"
              />
            </span>
          </Tooltip>
          <Popover content={filtersContent} trigger="click" placement="bottomRight">
            <Tooltip title="Фильтры: эпик, владелец, метки, требуют анализа">
              <Button size="small" type={filtersActive ? 'primary' : 'text'} icon={<FilterOutlined />} aria-label="Фильтры: эпик, владелец, метки, требуют анализа" />
            </Tooltip>
          </Popover>
          <Tooltip title="Развернуть все наборы">
            <Button size="small" type="text" icon={<PlusSquareOutlined />} onClick={onExpandAll} aria-label="Развернуть все наборы" />
          </Tooltip>
          <Tooltip title="Свернуть все наборы">
            <Button size="small" type="text" icon={<MinusSquareOutlined />} onClick={onCollapseAll} aria-label="Свернуть все наборы" />
          </Tooltip>
        </div>
      </div>

      <div className="allure-columns">
        {columns.map((column) => <SortButton key={column.key} column={column} sort={sort} onSort={onSort} />)}
      </div>

      <div className="allure-filters">
        <span className="allure-filter-label">Статусы</span>
        <div className="allure-status-filter">
          {statusOrder.map((status) => {
            const meta = getStatusMeta(status)
            const active = !statuses.length || statuses.includes(status)
            return (
              <Tooltip key={status} title={`${meta.label}: ${counts[status] || 0}. ${active ? 'Скрыть' : 'Показать'}`}>
                <button
                  type="button"
                  className={`allure-status-chip${active ? ' on' : ''}`}
                  style={{ background: meta.color, color: meta.contrast }}
                  onClick={() => onToggleStatus(status)}
                  aria-pressed={active}
                  aria-label={`${meta.label}: ${counts[status] || 0}`}
                >
                  {counts[status] || 0}
                </button>
              </Tooltip>
            )
          })}
        </div>
      </div>

      <div className="allure-list" aria-label="Наборы отчёта">
        {suites.length === 0 ? (
          <div className="allure-list-empty">
            <Text type="secondary">Нет кейсов под текущими фильтрами</Text>
          </div>
        ) : suites.map((suite) => {
          const open = expandedKeys.has(suite.key)
          const countsByStatus = suiteCounts(suite.tests)
          return (
            <div key={suite.key} className="allure-suite">
              <button
                type="button"
                className="allure-suite-row"
                aria-expanded={open}
                onClick={() => onToggleSuite(suite.key)}
                title={suite.suiteName}
              >
                <DownOutlined className={`allure-suite-caret${open ? '' : ' is-collapsed'}`} />
                <span className="allure-suite-name">{suite.suiteName}</span>
                <span className="allure-suite-counts">
                  {statusOrder
                    .filter((status) => countsByStatus[status])
                    .map((status) => {
                      const meta = getStatusMeta(status)
                      return (
                        <Tooltip key={status} title={`${meta.label}: ${countsByStatus[status]}`}>
                          <span className="allure-count-chip" style={{ background: meta.color, color: meta.contrast }}>
                            {countsByStatus[status]}
                          </span>
                        </Tooltip>
                      )
                    })}
                </span>
              </button>

              {open ? suite.tests.map((test) => {
                const title = test.caseName || test.name || 'Unknown test'
                const selected = test.rowKey === selectedKey
                // A launch row keeps every attempt of its test; the row itself
                // describes the last one, so `length - 1` is the retry count.
                const retries = Array.isArray(test.attempts) ? test.attempts.length - 1 : 0
                return (
                  <button
                    key={test.rowKey}
                    type="button"
                    className={`allure-test-row${selected ? ' selected' : ''}`}
                    onClick={() => onSelect(test.rowKey)}
                    aria-pressed={selected}
                    title={title}
                  >
                    <span className="allure-test-order">
                      <StatusIcon status={test.status} />
                      <span className="allure-test-order-number">#{test.order}</span>
                    </span>
                    <span className="allure-test-name">{title}</span>
                    {retries > 0 ? (
                      <Tooltip title={`Повторов: ${retries}`}>
                        <span className="allure-test-retries">×{retries}</span>
                      </Tooltip>
                    ) : null}
                    <span className="allure-test-duration">{formatTestDuration(test.durationMs)}</span>
                    <span className="allure-test-status-cell" aria-hidden="true" />
                  </button>
                )
              }) : null}
            </div>
          )
        })}
      </div>
    </>
  )
}
