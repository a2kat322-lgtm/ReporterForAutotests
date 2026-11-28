import { AutomatedTest } from '../../../../common/database/schema'
import { PeriodOwnerRow, StatusCounts } from '../../dto/analytics.types'
import { ReportEntry } from './entries'
import { bestResult, emptyCounts, isFailure, ratio } from './analytics.utils'

interface OwnerAccumulator extends StatusCounts {
  owner: string
  total: number
  analyzed: number
  failures: number
  flaky: number
}

export function buildOwners(
  catalog: AutomatedTest[],
  entries: ReportEntry[],
  flakyPaths: Set<string>,
): PeriodOwnerRow[] {
  const latest = entries.length ? entries[entries.length - 1] : null
  const accumulators = new Map<string, OwnerAccumulator>()

  for (const test of catalog) {
    // Владелец — из последнего отчёта (как в матрице), статус — лучший за период.
    const latestRun = latest?.selected.get(test.resultPath) ?? null
    const owner = latestRun?.owner?.trim() || test.defaultOwner?.trim() || 'Не назначен'
    const best = bestResult(entries, test.resultPath)
    const current = accumulators.get(owner) ?? {
      owner,
      ...emptyCounts(),
      total: 0,
      analyzed: 0,
      failures: 0,
      flaky: 0,
    }
    current[best.status] += 1
    current.total += 1
    if (isFailure(best.status)) {
      current.failures += 1
      if (best.run?.failureReason?.trim()) current.analyzed += 1
    }
    if (flakyPaths.has(test.resultPath)) current.flaky += 1
    accumulators.set(owner, current)
  }

  return [...accumulators.values()]
    .map((row) => ({
      owner: row.owner,
      passed: row.passed,
      failed: row.failed,
      broken: row.broken,
      skipped: row.skipped,
      no_run: row.no_run,
      total: row.total,
      passRate: ratio(row.passed, row.total),
      analysisRate: ratio(row.analyzed, row.failures),
      flaky: row.flaky,
    }))
    .sort((left, right) => right.failed + right.broken - (left.failed + left.broken) || right.total - left.total)
}
