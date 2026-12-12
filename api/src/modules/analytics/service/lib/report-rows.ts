import { AutomatedTest } from '../../../../common/database/schema'
import { RunSummary } from '../../../results/dto/run-summary'
import { AnalyticsStatus, ReportComparisonRow } from '../../dto/analytics.types'
import { ReportEntry } from './entries'
import { durationOf, isFailure, percentile, ratio } from './analytics.utils'

export function buildReportRows(
  entries: ReportEntry[],
  catalog: AutomatedTest[],
  flakyPaths: Set<string>,
): ReportComparisonRow[] {
  const rows: ReportComparisonRow[] = []
  let previous = new Map<string, AnalyticsStatus>()

  for (const entry of entries) {
    const durations: number[] = []
    let failedTotal = 0
    let analyzed = 0

    for (const test of catalog) {
      const status = entry.statusByPath.get(test.resultPath) ?? 'no_run'
      const run = entry.selected.get(test.resultPath)
      const duration = durationOf(run)
      if (duration != null) durations.push(duration)
      if (isFailure(status)) {
        failedTotal += 1
        if (run?.failureReason?.trim()) analyzed += 1
      }
    }

    let newFailures = 0
    let fixed = 0
    for (const [path, status] of entry.statusByPath) {
      const before = previous.get(path)
      if (before == null) continue
      if (before === 'passed' && isFailure(status)) newFailures += 1
      if (isFailure(before) && status === 'passed') fixed += 1
    }

    const executed = entry.counts.passed + entry.counts.failed + entry.counts.broken + entry.counts.skipped
    rows.push({
      reportId: Number(entry.report.id),
      name: entry.report.name,
      startDate: entry.report.startDate,
      startTime: entry.report.startTime,
      endDate: entry.report.endDate,
      endTime: entry.report.endTime,
      counts: entry.counts,
      total: catalog.length,
      passRate: ratio(entry.counts.passed, catalog.length),
      effectivePassRate: ratio(entry.counts.passed, executed),
      coverage: ratio(executed, catalog.length),
      p90: percentile(durations, 0.9),
      flaky: countFlaky(entry, flakyPaths),
      newFailures,
      fixed,
      analysisRate: ratio(analyzed, failedTotal),
    })
    previous = entry.statusByPath
  }
  return rows
}

/**
 * Flaky paths by the report results: the test passed in one report and
 * failed/broken in another. Reruns inside one report window do not count — the
 * report selects a single status per test (`passed` wins), so a failure that a
 * retry fixed never makes the test flaky in the period.
 */
export function collectFlakyPaths(entries: ReportEntry[], visiblePaths: Set<string>): Set<string> {
  const flags = new Map<string, { passed: boolean; failed: boolean }>()
  for (const entry of entries) {
    for (const [path, status] of entry.statusByPath) {
      if (!visiblePaths.has(path)) continue
      const current = flags.get(path) ?? { passed: false, failed: false }
      if (status === 'passed') current.passed = true
      else if (isFailure(status)) current.failed = true
      flags.set(path, current)
    }
  }
  const flaky = new Set<string>()
  for (const [path, flag] of flags) {
    if (flag.passed && flag.failed) flaky.add(path)
  }
  return flaky
}

/**
 * Paths with at least one failed/broken run in the period. This is the run-level
 * counterpart of the matrix cells: a test can fail and still show `passed` in
 * every report, because the "earlier pass wins" rule selects the passing run.
 */
export function collectFailurePaths(runs: RunSummary[], visiblePaths: Set<string>): Set<string> {
  const failed = new Set<string>()
  for (const [path, flag] of runFlags(runs, visiblePaths)) {
    if (flag.failed) failed.add(path)
  }
  return failed
}

/** Passed/failed flags per visible path over the given runs, ignoring `skipped`/no-run. */
function runFlags(runs: RunSummary[], visiblePaths: Set<string>) {
  const flags = new Map<string, { passed: boolean; failed: boolean }>()
  for (const run of runs) {
    if (!visiblePaths.has(run.path)) continue
    const current = flags.get(run.path) ?? { passed: false, failed: false }
    if (run.status === 'passed') current.passed = true
    else if (isFailure(run.status)) current.failed = true
    flags.set(run.path, current)
  }
  return flags
}

/** Flaky tests of the period that have a row (`no_run` is not shown) in the report. */
export function countFlaky(entry: ReportEntry, flakyPaths: Set<string>): number {
  if (!flakyPaths.size) return 0
  let count = 0
  for (const [path, status] of entry.statusByPath) {
    if (status !== 'no_run' && flakyPaths.has(path)) count += 1
  }
  return count
}
