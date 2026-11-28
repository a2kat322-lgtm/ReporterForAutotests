import { AutomatedTest } from '../../../../common/database/schema'
import { PeriodSuiteRow, StatusCounts } from '../../dto/analytics.types'
import { ReportEntry } from './entries'
import { bestResult, durationOf, emptyCounts, percentile, ratio } from './analytics.utils'

interface SuiteAccumulator {
  suiteName: string
  counts: StatusCounts
  total: number
  durations: number[]
}

export function buildSuites(catalog: AutomatedTest[], entries: ReportEntry[]): PeriodSuiteRow[] {
  const latest = entries.length ? entries[entries.length - 1] : null
  const accumulators = new Map<string, SuiteAccumulator>()

  for (const test of catalog) {
    // Имя набора берём из последнего отчёта (как в матрице), статус — лучший за период.
    const latestRun = latest?.selected.get(test.resultPath) ?? null
    const suiteName = latestRun?.suiteName?.trim() || test.defaultSuiteName?.trim() || 'Без набора'
    const best = bestResult(entries, test.resultPath)

    const current = accumulators.get(suiteName) ?? {
      suiteName,
      counts: emptyCounts(),
      total: 0,
      durations: [],
    }
    current.counts[best.status] += 1
    current.total += 1
    const duration = durationOf(best.run)
    if (duration != null) current.durations.push(duration)
    accumulators.set(suiteName, current)
  }

  return [...accumulators.values()]
    .map((row) => ({
      suiteName: row.suiteName,
      total: row.total,
      passed: row.counts.passed,
      failed: row.counts.failed,
      broken: row.counts.broken,
      no_run: row.counts.no_run,
      passRate: ratio(row.counts.passed, row.total),
      p90: percentile(row.durations, 0.9),
    }))
    .sort((left, right) => right.failed + right.broken - (left.failed + left.broken) || right.total - left.total)
}
