import { AutomatedTest } from '../../../../common/database/schema'
import { latestExecutedRun } from '../../../../common/reports/run-selection'
import { RunSummary } from '../../../results/dto/run-summary'
import { FailureAgeBucket, PeriodFailureAging } from '../../dto/analytics.types'
import { isFailure } from './analytics.utils'

export function buildFailureAging(
  catalog: AutomatedTest[],
  runs: RunSummary[],
  periodStart: Date,
  periodEnd: Date,
): PeriodFailureAging {
  const runsByPath = new Map<string, RunSummary[]>()
  for (const run of runs) {
    const bucket = runsByPath.get(run.path)
    if (bucket) bucket.push(run)
    else runsByPath.set(run.path, [run])
  }

  const definitions = [
    { label: '<1д', maxDays: 1 },
    { label: '1–3д', maxDays: 3 },
    { label: '3–7д', maxDays: 7 },
    { label: '>7д', maxDays: Number.POSITIVE_INFINITY },
  ]
  const counts = definitions.map(() => 0)
  let totalCurrentFailures = 0

  for (const test of catalog) {
    const pathRuns = (runsByPath.get(test.resultPath) ?? [])
      .sort((left, right) => left.startDate.valueOf() - right.startDate.valueOf())
    if (!pathRuns.length) continue

    // A skipped run is not the current result: the failure stays "current"
    // until the test executes again, so a later skip does not close it.
    const latest = latestExecutedRun(pathRuns)
    if (!latest || !isFailure(latest.status)) continue

    totalCurrentFailures += 1
    // Age of the current red streak: first failure since the last pass.
    let streakStart = latest
    for (let index = pathRuns.length - 1; index >= 0; index -= 1) {
      const run = pathRuns[index]
      if (run.status === 'passed') break
      if (isFailure(run.status)) streakStart = run
    }
    // Only the days inside the period count: a streak that started before the
    // period began is measured from the period start, not from its real age.
    const ageStart = Math.max(streakStart.startDate.valueOf(), periodStart.valueOf())
    const ageDays = Math.max(0, periodEnd.valueOf() - ageStart) / 86_400_000
    const bucketIndex = definitions.findIndex((definition) => ageDays < definition.maxDays)
    counts[bucketIndex < 0 ? counts.length - 1 : bucketIndex] += 1
  }

  const buckets: FailureAgeBucket[] = definitions.map((definition, index) => ({
    label: definition.label,
    count: counts[index],
  }))

  return {
    totalCurrentFailures,
    buckets,
  }
}
