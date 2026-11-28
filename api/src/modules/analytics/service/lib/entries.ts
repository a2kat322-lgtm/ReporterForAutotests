import { AutomatedTest, Report } from '../../../../common/database/schema'
import { RunSummary } from '../../../results/dto/run-summary'
import { rangeEnd, rangeStart } from '../../../../common/dates/day-range'
import { AnalyticsStatus, StatusCounts } from '../../dto/analytics.types'
import { emptyCounts } from './analytics.utils'

export interface ReportEntry {
  report: Report
  start: Date
  end: Date
  selected: Map<string, RunSummary>
  statusByPath: Map<string, AnalyticsStatus>
  counts: StatusCounts
}

/** Replicates the report-view rule: the latest run wins unless an earlier run passed. */
export function buildEntries(reports: Report[], runs: RunSummary[]): ReportEntry[] {
  return reports.map((report) => {
    const start = rangeStart(report.startDate, report.startTime)
    const end = rangeEnd(report.endDate, report.endTime)
    const selected = new Map<string, RunSummary>()
    for (const run of runs) {
      if (run.startDate > end || run.endDate < start) continue
      const current = selected.get(run.path)
      if (!current || (current.status !== 'passed' && run.status === 'passed')) {
        selected.set(run.path, run)
      }
    }
    return { report, start, end, selected, statusByPath: new Map(), counts: emptyCounts() }
  })
}

export function fillStatus(entry: ReportEntry, catalog: AutomatedTest[]): void {
  for (const test of catalog) {
    const status = (entry.selected.get(test.resultPath)?.status ?? 'no_run') as AnalyticsStatus
    entry.statusByPath.set(test.resultPath, status)
    entry.counts[status] += 1
  }
}
