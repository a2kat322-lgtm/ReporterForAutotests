import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Checkbox, Empty, Input, Select, Space, Tag, Typography } from 'antd'
import { formatBoundary } from '../../../utils/format'
import { CELL_META } from '../constants'

const { Text } = Typography

/** Строк набора, которые рендерим сразу; остальные подгружаются при прокрутке вниз. */
const PAGE_SIZE = 10

const isFailureCell = (code) => code === 'f' || code === 'b'

/** В каком-то отчёте тест не прошёл (failed/broken) — база предфильтра «Не прошедшие». */
const hasFailureCell = (cells) => cells.some(isFailureCell)

/** Тест в периоде и проходил, и падал. */
const isFlakyRow = (cells) => cells.includes('p') && cells.some(isFailureCell)

/**
 * `flaky` приходит с сервера и считается по запускам периода — шире, чем ячейки:
 * правило «прошедший запуск побеждает» может скрыть падение за прошедшим запуском
 * того же окна, поэтому флаки-тест бывает со всеми ячейками `p`. Фолбэк на
 * ячейки — для ответа API без этого поля.
 */
const rowFlaky = (row) => row.flaky ?? isFlakyRow(row.cells)

export default function PeriodMatrix({ matrix }) {
  const [suite, setSuite] = useState(null)
  const [query, setQuery] = useState('')
  // Предфильтр включён по умолчанию: только те тесты, что не прошли хотя бы в одном отчёте.
  const [failedOnly, setFailedOnly] = useState(true)
  const [flakyOnly, setFlakyOnly] = useState(false)
  // По умолчанию все наборы свёрнуты: храним множество РАЗВЁРНУТЫХ наборов.
  const [expanded, setExpanded] = useState(() => new Set())
  // Сколько строк каждого набора уже показано (набор -> количество).
  const [shown, setShown] = useState(() => ({}))
  const scrollRef = useRef(null)
  const sentinels = useRef(new Map())
  const columns = matrix.columns

  const suiteOptions = useMemo(
    () => [...new Set(matrix.rows.map((row) => row.suiteName))]
      .sort((left, right) => left.localeCompare(right, 'ru', { sensitivity: 'base' }))
      .map((value) => ({ value, label: value })),
    [matrix.rows],
  )

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return matrix.rows.filter((row) => {
      if (suite && row.suiteName !== suite) return false
      // Фильтры складываются: «Не прошедшие» — по ячейкам отчётов,
      // «Флаки» — по запускам периода (шире ячеек, см. `rowFlaky`).
      if (failedOnly && !hasFailureCell(row.cells)) return false
      if (flakyOnly && !rowFlaky(row)) return false
      if (!needle) return true
      return `${row.name} ${row.path} ${row.suiteName} ${row.owner || ''}`.toLowerCase().includes(needle)
    })
  }, [matrix.rows, query, suite, failedOnly, flakyOnly])

  // Флаки, которые прошли во всех отчётах: «Не прошедшие» их скрывает, и без
  // подсказки счётчик KPI «Флаки» снова выглядит противоречащим фильтру.
  const flakyFilteredOut = useMemo(
    () => (flakyOnly && failedOnly
      ? matrix.rows.filter((row) => rowFlaky(row) && !hasFailureCell(row.cells)).length
      : 0),
    [matrix.rows, failedOnly, flakyOnly],
  )

  const groups = useMemo(() => {
    const bySuite = new Map()
    for (const row of rows) {
      const group = bySuite.get(row.suiteName)
      if (group) group.push(row)
      else bySuite.set(row.suiteName, [row])
    }
    return [...bySuite.entries()].map(([suiteName, items]) => ({ suiteName, items }))
  }, [rows])

  const groupTotals = useMemo(
    () => new Map(groups.map((group) => [group.suiteName, group.items.length])),
    [groups],
  )

  const toggleSuite = (suiteName) => setExpanded((previous) => {
    const next = new Set(previous)
    if (next.has(suiteName)) next.delete(suiteName)
    else next.add(suiteName)
    return next
  })

  const showMore = (suiteName) => setShown((previous) => {
    const total = groupTotals.get(suiteName) ?? 0
    const current = Math.min(previous[suiteName] ?? PAGE_SIZE, total)
    if (current >= total) return previous
    return { ...previous, [suiteName]: Math.min(current + PAGE_SIZE, total) }
  })

  // Догрузка следующей порции, когда пользователь доскроллил до конца набора.
  useEffect(() => {
    const container = scrollRef.current
    if (!container || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver((entries) => {
      const visibleSuites = entries
        .filter((entry) => entry.isIntersecting)
        .map((entry) => entry.target.dataset.suite)
        .filter((value) => value && groupTotals.has(value))
      if (!visibleSuites.length) return
      setShown((previous) => {
        let next = previous
        for (const suiteName of visibleSuites) {
          const total = groupTotals.get(suiteName) ?? 0
          const current = Math.min(previous[suiteName] ?? PAGE_SIZE, total)
          if (current >= total) continue
          if (next === previous) next = { ...previous }
          next[suiteName] = Math.min(current + PAGE_SIZE, total)
        }
        return next
      })
    }, { root: container, rootMargin: '240px 0px' })
    for (const node of sentinels.current.values()) observer.observe(node)
    return () => observer.disconnect()
  }, [groupTotals, shown, expanded])

  if (!columns.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Матрица появится после создания отчётов" />
  }

  return (
    <div className="period-matrix">
      <div className="period-matrix-toolbar">
        <Space wrap>
          <Select
            allowClear
            placeholder="Набор"
            options={suiteOptions}
            value={suite}
            onChange={setSuite}
            style={{ minWidth: 200 }}
            showSearch
            optionFilterProp="label"
          />
          <Input
            allowClear
            placeholder="Тест, путь или владелец"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            style={{ width: 260 }}
          />
          <Checkbox
            checked={failedOnly}
            onChange={(event) => setFailedOnly(event.target.checked)}
            title="Тесты, которые хотя бы в одном отчёте не прошли (failed/broken). Флаки, прошедшие во всех отчётах, сюда не попадают"
          >
            Не прошедшие
          </Checkbox>
          <Checkbox
            checked={flakyOnly}
            onChange={(event) => setFlakyOnly(event.target.checked)}
            title="Тесты, которые в периоде и проходили, и падали — как KPI «Флаки». Фильтр складывается с «Не прошедшими»"
          >
            Флаки
          </Checkbox>
          <Button size="small" onClick={() => setExpanded(new Set())}>Свернуть все</Button>
          <Button size="small" onClick={() => setExpanded(new Set(suiteOptions.map((option) => option.value)))}>Развернуть все</Button>
        </Space>
        <Text type="secondary">
          Показано <strong>{rows.length}</strong> из {matrix.rows.length}
          {flakyFilteredOut ? ` · ещё ${flakyFilteredOut} флаки прошли все отчёты и скрыты «Не прошедшими»` : ''}
        </Text>
      </div>
      {rows.length ? (
        <div className="period-matrix-scroll" ref={scrollRef}>
          <div
            className="period-matrix-grid"
            role="grid"
            aria-label="Матрица статусов тестов по отчётам"
            style={{ gridTemplateColumns: `minmax(240px, 280px) repeat(${columns.length}, 44px)` }}
          >
            <div className="period-matrix-corner">ТЕСТ</div>
            {columns.map((column) => (
              <div
                className="period-matrix-head"
                key={`head-${column.reportId}`}
                title={`${column.name} · ${formatBoundary(column.startDate, column.startTime)} — ${formatBoundary(column.endDate, column.endTime)}`}
              >
                <span>{column.name}</span>
              </div>
            ))}
            {groups.map((group) => {
              const isCollapsed = !expanded.has(group.suiteName)
              const limit = Math.min(shown[group.suiteName] ?? PAGE_SIZE, group.items.length)
              const rest = group.items.length - limit
              return (
                <Fragment key={group.suiteName}>
                  <button
                    type="button"
                    className="period-matrix-suite"
                    style={{ gridColumn: '1 / -1' }}
                    onClick={() => toggleSuite(group.suiteName)}
                    aria-expanded={!isCollapsed}
                  >
                    <span>{group.suiteName}</span>
                    <span>
                      {group.items.length} в наборе
                      {rest > 0 ? ` · ${limit} показано` : ''}
                      {' · '}
                      {isCollapsed ? 'показать' : 'скрыть'}
                    </span>
                  </button>
                  {!isCollapsed && group.items.slice(0, limit).map((row) => {
                    const flaky = rowFlaky(row)
                    return (
                      <Fragment key={row.path}>
                        <div className="period-matrix-test" title={row.path}>
                          <Text ellipsis={{ tooltip: row.path }}>{row.name}</Text>
                          <span>
                            <Text type="secondary">{row.suiteName}</Text>
                            {row.owner ? <Text type="secondary"> · {row.owner}</Text> : null}
                            {flaky && !isFlakyRow(row.cells) ? (
                              <Tag color="orange" title="В периоде были и прошедшие, и упавшие запуски — в каждом отчёте выбран прошедший запуск">
                                флаки
                              </Tag>
                            ) : null}
                            {row.failed && !flaky && !hasFailureCell(row.cells) ? (
                              <Tag color="red" title="Падал в периоде, но не попал в окна отчётов">падал</Tag>
                            ) : null}
                          </span>
                        </div>
                        {row.cells.map((code, index) => {
                          const meta = CELL_META[code] || CELL_META.n
                          const column = columns[index]
                          return (
                            <div
                              className={`period-matrix-status ${meta.className}`}
                              key={`${row.path}-${column.reportId}`}
                              title={`${column.name} (${formatBoundary(column.startDate, column.startTime)} — ${formatBoundary(column.endDate, column.endTime)}): ${meta.label}`}
                              aria-label={`${column.name}: ${meta.label}`}
                            >
                              {meta.symbol}
                            </div>
                          )
                        })}
                      </Fragment>
                    )
                  })}
                  {!isCollapsed && rest > 0 && (
                    <button
                      type="button"
                      className="period-matrix-more"
                      data-suite={group.suiteName}
                      ref={(node) => {
                        if (node) sentinels.current.set(group.suiteName, node)
                        else sentinels.current.delete(group.suiteName)
                      }}
                      onClick={() => showMore(group.suiteName)}
                    >
                      Показать ещё (осталось {rest}) — подгружается при прокрутке
                    </button>
                  )}
                </Fragment>
              )
            })}
          </div>
        </div>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Нет тестов по выбранным фильтрам" />}
      <div className="period-matrix-legend">
        {Object.entries(CELL_META).map(([key, meta]) => (
          <span key={key}><i className={`period-matrix-status ${meta.className}`}>{meta.symbol}</i>{meta.label}</span>
        ))}
      </div>
    </div>
  )
}
