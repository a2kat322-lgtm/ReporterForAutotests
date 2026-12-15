import { useEffect, useMemo, useRef, useState } from 'react'
import { Checkbox, Empty, Select, Typography } from 'antd'
import SuiteTree from './SuiteTree'
import TestDetailsPane from './TestDetailsPane'
import ResultsChart from '../ResultsChart'
import { buildResultsSummary, groupFailuresBySignature, needsAnalysis } from '../../utils/reportView'
import { statusRank } from './meta'

const { Text } = Typography
const fallbackSuite = 'Без набора'

const splitStorageKey = 'reporter-for-autotests-report-split'
const defaultSplit = 42
const minSplit = 20
const maxSplit = 80
const splitterWidth = 10
const minPaneWidth = 280

function readStoredSplit() {
  try {
    const value = Number(localStorage.getItem(splitStorageKey))
    return Number.isFinite(value) && value >= minSplit && value <= maxSplit ? value : defaultSplit
  } catch {
    return defaultSplit
  }
}

function normalize(value) {
  return String(value || '').toLocaleLowerCase('ru')
}

function matchesSearch(row, needle) {
  if (!needle) return true
  return [row.caseName, row.name, row.suiteName, row.path, row.message]
    .some((value) => normalize(value).replace(/\s+/g, ' ').includes(needle))
}

function ownerOf(row) {
  return row.owner || 'Не назначен'
}

function compareTests(sort) {
  const direction = sort.dir === 'asc' ? 1 : -1
  if (sort.key === 'name') {
    return (left, right) => direction * normalize(left.caseName || left.name)
      .localeCompare(normalize(right.caseName || right.name), 'ru')
  }
  if (sort.key === 'duration') {
    return (left, right) => direction * ((left.durationMs ?? -1) - (right.durationMs ?? -1))
  }
  if (sort.key === 'status') {
    return (left, right) => direction * (
      (statusRank[left.status] ?? statusRank.no_run) - (statusRank[right.status] ?? statusRank.no_run)
    )
  }
  return (left, right) => direction * (left.order - right.order)
}

/**
 * Experimental report layout: Allure-like suite tree on the left and a details
 * pane on the right. It replaces the chart + expandable table of
 * `ResultsExplorer` when the setting is on, and reuses the same report rows, so
 * the failure feedback is written through the same API as the regular table.
 */
export default function ExperimentalReportView({ results, reload }) {
  const [search, setSearch] = useState('')
  // The report opens on the cases that need attention: failed and broken.
  const [statuses, setStatuses] = useState(['failed', 'broken'])
  const [analysisOnly, setAnalysisOnly] = useState(false)
  const [tags, setTags] = useState([])
  const [epics, setEpics] = useState([])
  const [owners, setOwners] = useState([])
  const [sort, setSort] = useState({ key: 'order', dir: 'asc' })
  // Suites start collapsed; the set holds the ones the user opened.
  const [expanded, setExpanded] = useState(() => new Set())
  const [selectedKey, setSelectedKey] = useState(null)

  const containerRef = useRef(null)
  const [split, setSplit] = useState(readStoredSplit)
  const splitRef = useRef(split)
  const [resizing, setResizing] = useState(false)
  const resizingRef = useRef(false)

  const persistSplit = (value) => {
    try { localStorage.setItem(splitStorageKey, String(Math.round(value))) } catch { /* Storage may be unavailable. */ }
  }

  const applySplit = (value) => {
    splitRef.current = value
    setSplit(value)
  }

  // The splitter stores a percentage of the report width, so the panel keeps
  // its proportion when the window (or the sidebar) changes size.
  const setSplitFromClientX = (clientX) => {
    const container = containerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    if (!rect.width) return
    const maxRight = rect.width - minPaneWidth - splitterWidth
    const right = Math.min(
      Math.max(rect.right - clientX - splitterWidth / 2, minPaneWidth),
      Math.max(minPaneWidth, maxRight),
    )
    applySplit((right / rect.width) * 100)
  }

  const startResize = (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    resizingRef.current = true
    setResizing(true)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const moveResize = (event) => {
    if (!resizingRef.current) return
    setSplitFromClientX(event.clientX)
  }

  const finishResize = (event) => {
    if (!resizingRef.current) return
    resizingRef.current = false
    setResizing(false)
    try { event.currentTarget.releasePointerCapture?.(event.pointerId) } catch { /* pointer already released */ }
    persistSplit(splitRef.current)
  }

  const resetSplit = () => {
    applySplit(defaultSplit)
    persistSplit(defaultSplit)
  }

  const nudgeSplit = (delta) => {
    const next = Math.min(maxSplit, Math.max(minSplit, splitRef.current + delta))
    applySplit(next)
    persistSplit(next)
  }

  const handleSplitterKeyDown = (event) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      nudgeSplit(2)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      nudgeSplit(-2)
    }
  }

  const needle = normalize(search).replace(/\s+/g, ' ').trim()

  const base = useMemo(() => results.filter((row) => {
    if (!matchesSearch(row, needle)) return false
    if (epics.length && !epics.includes(row.epic)) return false
    if (owners.length && !owners.includes(ownerOf(row))) return false
    if (tags.length && !tags.some((tag) => (row.tags || []).includes(tag))) return false
    return true
  }), [results, needle, epics, owners, tags])

  const counts = useMemo(() => {
    const tally = { passed: 0, failed: 0, broken: 0, skipped: 0, no_run: 0 }
    for (const row of base) {
      if (Object.prototype.hasOwnProperty.call(tally, row.status)) tally[row.status] += 1
    }
    return tally
  }, [base])

  // Numbers in the "order" column are stable per suite: they are assigned from
  // the unwrapped row list, so hiding statuses does not renumber the rows.
  const orderByKey = useMemo(() => {
    const counters = new Map()
    const numbers = new Map()
    for (const row of base) {
      const suiteName = row.suiteName || fallbackSuite
      const next = (counters.get(suiteName) || 0) + 1
      counters.set(suiteName, next)
      numbers.set(row.rowKey, next)
    }
    return numbers
  }, [base])

  const suites = useMemo(() => {
    // Status chips and "требуют анализа" narrow the tree only; the ring above
    // keeps showing the whole report. The open case stays in the tree while it
    // is selected, so saving a failure reason does not make it vanish under the
    // cursor — it leaves the filtered list once another case is selected.
    const visible = base.filter((row) => {
      if (row.rowKey === selectedKey) return true
      if (statuses.length && !statuses.includes(row.status)) return false
      if (analysisOnly && !needsAnalysis(row)) return false
      return true
    })
    const groups = new Map()
    for (const row of visible) {
      const suiteName = row.suiteName || fallbackSuite
      let group = groups.get(suiteName)
      if (!group) {
        group = { key: `suite-${suiteName}`, suiteName, tests: [] }
        groups.set(suiteName, group)
      }
      group.tests.push({ ...row, order: orderByKey.get(row.rowKey) ?? 0 })
    }

    const list = [...groups.values()].sort((left, right) => left.suiteName.localeCompare(right.suiteName, 'ru'))
    const compare = compareTests(sort)
    for (const group of list) group.tests.sort(compare)
    return list
  }, [base, statuses, analysisOnly, selectedKey, orderByKey, sort])

  const wasSearching = useRef(false)
  useEffect(() => {
    const searching = needle.length > 0
    if (searching && !wasSearching.current) {
      setExpanded(new Set(suites.map((suite) => suite.key)))
    }
    wasSearching.current = searching
  }, [needle, suites])

  const visibleTests = useMemo(() => suites.flatMap((suite) => suite.tests), [suites])
  // The ring and the failure reasons describe the whole report: the filters and
  // the status chips only narrow the tree and the details pane, not the summary.
  const summary = useMemo(() => buildResultsSummary(results), [results])
  // Error groups of the whole report: the feedback form applies one reason and
  // comment to every case with the same normalized message.
  const signatureGroups = useMemo(() => groupFailuresBySignature(results), [results])
  // No fallback selection: the details pane stays empty until a case is clicked.
  const selectedTest = useMemo(() => (
    selectedKey == null ? null : visibleTests.find((test) => test.rowKey === selectedKey) ?? null
  ), [visibleTests, selectedKey])

  const tagOptions = useMemo(() => [...new Set(results.flatMap((row) => (Array.isArray(row.tags) ? row.tags : [])))]
    .sort((left, right) => left.localeCompare(right, 'ru'))
    .map((value) => ({ value, label: value })), [results])

  const epicOptions = useMemo(() => [...new Set(results.map((row) => row.epic).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, 'ru'))
    .map((value) => ({ value, label: value })), [results])

  const ownerOptions = useMemo(() => [...new Set(results.map(ownerOf))]
    .sort((left, right) => left.localeCompare(right, 'ru'))
    .map((value) => ({ value, label: value })), [results])

  const toggleStatus = (status) => setStatuses((previous) => (
    previous.includes(status) ? previous.filter((item) => item !== status) : [...previous, status]
  ))

  const toggleSuite = (key) => setExpanded((previous) => {
    const next = new Set(previous)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })

  const expandAll = () => setExpanded(new Set(suites.map((suite) => suite.key)))
  const collapseAll = () => setExpanded(new Set())
  const changeSort = (key) => setSort((previous) => (
    previous.key === key ? { key, dir: previous.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }
  ))

  const filtersActive = epics.length + owners.length + tags.length > 0 || analysisOnly
  const filtersContent = (
    <div className="allure-filter-popover">
      <Text type="secondary">Эпик</Text>
      <Select
        mode="multiple"
        allowClear
        maxTagCount="responsive"
        placeholder="Все эпики"
        options={epicOptions}
        value={epics}
        onChange={setEpics}
        style={{ width: '100%' }}
      />
      <Text type="secondary">Владелец</Text>
      <Select
        mode="multiple"
        allowClear
        maxTagCount="responsive"
        placeholder="Все владельцы"
        options={ownerOptions}
        value={owners}
        onChange={setOwners}
        style={{ width: '100%' }}
      />
      <Text type="secondary">Метки</Text>
      <Select
        mode="multiple"
        allowClear
        maxTagCount="responsive"
        placeholder="Все метки"
        options={tagOptions}
        value={tags}
        onChange={setTags}
        style={{ width: '100%' }}
      />
      <Checkbox checked={analysisOnly} onChange={(event) => setAnalysisOnly(event.target.checked)}>
        Требуют анализа
      </Checkbox>
      <Text type="secondary" className="allure-filter-hint">Упавшие и сломанные без причины падения</Text>
    </div>
  )

  if (!results.length) {
    return <Empty description="В отчёте нет кейсов" />
  }

  return (
    <div className="allure-view">
      <ResultsChart counts={summary.counts} total={summary.total} reasons={summary.reasons} />
      <div
        className={`allure-report${resizing ? ' is-resizing' : ''}`}
        ref={containerRef}
        style={{ '--allure-split': `${split}%` }}
      >
        <section className="allure-pane allure-pane-list">
          <SuiteTree
            suites={suites}
            total={base.length}
            counts={counts}
            statuses={statuses}
            onToggleStatus={toggleStatus}
            search={search}
            onSearchChange={setSearch}
            sort={sort}
            onSort={changeSort}
            expandedKeys={expanded}
            onToggleSuite={toggleSuite}
            onExpandAll={expandAll}
            onCollapseAll={collapseAll}
            selectedKey={selectedTest?.rowKey ?? null}
            onSelect={setSelectedKey}
            filtersContent={filtersContent}
            filtersActive={filtersActive}
          />
        </section>
        {selectedTest ? (
          <>
            <div
              className="allure-splitter"
              role="separator"
              aria-orientation="vertical"
              aria-label="Ширина панели с деталями"
              aria-valuemin={minSplit}
              aria-valuemax={maxSplit}
              aria-valuenow={Math.round(split)}
              tabIndex={0}
              title="Потяните, чтобы изменить ширину панели. Двойной клик — сбросить"
              onPointerDown={startResize}
              onPointerMove={moveResize}
              onPointerUp={finishResize}
              onPointerCancel={finishResize}
              onDoubleClick={resetSplit}
              onKeyDown={handleSplitterKeyDown}
            />
            <section className="allure-pane allure-pane-detail">
              <TestDetailsPane test={selectedTest} reload={reload} signatureGroups={signatureGroups} />
            </section>
          </>
        ) : null}
      </div>
    </div>
  )
}
