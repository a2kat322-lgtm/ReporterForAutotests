import { AutomatedTest, Report } from '../../../../common/database/schema'
import { RunSummary } from '../../../results/dto/run-summary'
import { rangeEnd, rangeStart } from '../../../../common/dates/day-range'
import { preferRun } from '../../../../common/reports/run-selection'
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

/**
 * Replicates the report-view rule: a pass wins over any failure, a failure wins
 * over a skip, and only then the newer run wins.
 */
export function buildEntries(reports: Report[], runs: RunSummary[]): ReportEntry[] {
  return reports.map((report) => {
    const start = rangeStart(report.startDate, report.startTime)
    const end = rangeEnd(report.endDate, report.endTime)
    const selected = new Map<string, RunSummary>()
    for (const run of runs) {
      if (run.startDate > end || run.endDate < start) continue
      selected.set(run.path, preferRun(selected.get(run.path), run))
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
