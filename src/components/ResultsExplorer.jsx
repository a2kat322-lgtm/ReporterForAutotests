import { useMemo, useState } from 'react'
import { Card, Checkbox, Select, Typography } from 'antd'
import ResultsChart from './ResultsChart'
import { SuiteTable } from './ReportTables'
import ExperimentalReportView from './report-experimental/ExperimentalReportView'
import { buildReportView, buildResultsSummary, groupFailuresBySignature } from '../utils/reportView'
import { useSettings } from '../settings/SettingsContext'

const { Text } = Typography

const cardBody = { padding: 0 }

const statusOptions = [
  { value: 'passed', label: 'Passed' },
  { value: 'failed', label: 'Failed' },
  { value: 'broken', label: 'Broken' },
  { value: 'skipped', label: 'Skipped' },
  { value: 'no_run', label: 'No run' },
]

/**
 * The chart, filters and suite table shared by the report page and the launch
 * report page. Filters are local to the explorer so both pages get the same
 * behaviour without duplicating the wiring.
 */
export default function ResultsExplorer({ results, reload, onOpenDetails }) {
  const { settings } = useSettings()
  // The report opens on the cases that need attention: failed and broken.
  const [statuses, setStatuses] = useState(['failed', 'broken'])
  const [epics, setEpics] = useState([])
  const [owners, setOwners] = useState([])
  const [tags, setTags] = useState([])
  const [analysisOnly, setAnalysisOnly] = useState(false)

  const filters = useMemo(() => ({ statuses, epics, owners, tags, analysisOnly }), [statuses, epics, owners, tags, analysisOnly])
  const { tests, suites } = useMemo(() => buildReportView(results, filters), [results, filters])
  // The ring and the failure reasons stay independent of the filters: they
  // describe the whole report, while the filters narrow the table below.
  const summary = useMemo(() => buildResultsSummary(results), [results])
  // Error groups of the whole report: the feedback form applies one reason and
  // comment to every case with the same normalized message.
  const signatureGroups = useMemo(() => groupFailuresBySignature(results), [results])

  const ownerOptions = useMemo(() => [...new Set(results.map((row) => row.owner || 'Не назначен'))]
    .sort((a, b) => a.localeCompare(b, 'ru')).map((value) => ({ value, label: value })), [results])
  const epicOptions = useMemo(() => [...new Set(results.map((row) => row.epic).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ru')).map((value) => ({ value, label: value })), [results])
  const tagOptions = useMemo(() => [...new Set(results.flatMap((row) => Array.isArray(row.tags) ? row.tags : []))]
    .sort((a, b) => a.localeCompare(b, 'ru')).map((value) => ({ value, label: value })), [results])

  // The experimental layout has its own filters and details pane; the setting is
  // read here so both the report page and the launch report get it for free.
  if (settings.experimentalTables) return <ExperimentalReportView results={results} reload={reload} />

  return (
    <>
      <ResultsChart counts={summary.counts} total={summary.total} reasons={summary.reasons} />
      <div className="toolbar report-toolbar" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr)) auto auto', width: '100%' }}>
        <Select
          mode="multiple"
          allowClear
          maxTagCount="responsive"
          placeholder="Результат прохождения"
          options={statusOptions}
          value={statuses}
          onChange={setStatuses}
          className="report-filter-select"
          style={{ width: '100%', minWidth: 0 }}
        />
        <Select
          mode="multiple"
          allowClear
          maxTagCount="responsive"
          placeholder="Эпик"
          options={epicOptions}
          value={epics}
          onChange={setEpics}
          className="report-filter-select"
          style={{ width: '100%', minWidth: 0 }}
        />
        <Select
          mode="multiple"
          allowClear
          maxTagCount="responsive"
          placeholder="Владелец теста"
          options={ownerOptions}
          value={owners}
          onChange={setOwners}
          className="report-filter-select"
          style={{ width: '100%', minWidth: 0 }}
        />
        <Select
          mode="multiple"
          allowClear
          maxTagCount="responsive"
          placeholder="Теги теста"
          options={tagOptions}
          value={tags}
          onChange={setTags}
          className="report-filter-select"
          style={{ width: '100%', minWidth: 0 }}
        />
        <Checkbox checked={analysisOnly} onChange={(event) => setAnalysisOnly(event.target.checked)}>
          Требуют анализа
        </Checkbox>
        <Text type="secondary">Показано <strong>{tests.length}</strong> кейсов в <strong>{suites.length}</strong> наборах</Text>
      </div>
      <Card className="table-card test-table-card" styles={{ body: cardBody }}>
        <SuiteTable suites={suites} reload={reload} onOpenDetails={onOpenDetails} signatureGroups={signatureGroups} />
      </Card>
    </>
  )
}
