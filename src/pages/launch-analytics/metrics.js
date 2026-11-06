import { buildReportMetrics } from '../report-dashboard/metrics'

const FAILURE_STATUSES = new Set(['failed', 'broken'])

function toTime(value) {
  const time = new Date(value).valueOf()
  return Number.isFinite(time) ? time : null
}

/**
 * Metrics of one uploaded archive. The shared report metrics are reused for
 * statuses, durations, suites, owners and failures; on top of them this adds
 * what only makes sense inside a single launch: its wall-clock, parallelism,
 * unique tests and retries of one path.
 */
export function buildLaunchMetrics(results, launch) {
  const base = buildReportMetrics(results)

  // Rows of one launch may repeat a path when the archive contains retries.
  const attemptsByPath = new Map()
  for (const run of results) {
    const key = run.path || `#${run.resultId ?? run.rowKey}`
    const attempts = attemptsByPath.get(key) || []
    attempts.push(run)
    attemptsByPath.set(key, attempts)
  }

  const starts = results.map((run) => toTime(run.startDate)).filter((time) => time != null)
  const ends = results.map((run) => toTime(run.endDate)).filter((time) => time != null)
  const span = starts.length && ends.length ? Math.max(...ends) - Math.min(...starts) : 0
  const declared = Number.isFinite(launch?.durationMs) ? launch.durationMs : null
  const wallClock = declared && declared > 0 ? declared : span
  const parallelism = wallClock > 0 ? base.duration / wallClock : null

  const retryRows = [...attemptsByPath.values()]
    .filter((attempts) => attempts.length > 1)
    .map((attempts) => {
      const ordered = [...attempts].sort((left, right) => (toTime(left.startDate) ?? 0) - (toTime(right.startDate) ?? 0))
      const firstStatus = ordered[0].status
      const lastStatus = ordered[ordered.length - 1].status
      return {
        path: ordered[ordered.length - 1].path,
        name: ordered[ordered.length - 1].name || ordered[ordered.length - 1].caseName || ordered[ordered.length - 1].path,
        attempts: ordered.length,
        statuses: ordered.map((run) => run.status),
        firstStatus,
        lastStatus,
        retryFixed: FAILURE_STATUSES.has(firstStatus) && lastStatus === 'passed',
        regressed: firstStatus === 'passed' && FAILURE_STATUSES.has(lastStatus),
        durationMs: ordered.reduce((sum, run) => sum + Math.max(0, run.durationMs || 0), 0),
      }
    })
    .sort((left, right) => right.attempts - left.attempts || right.durationMs - left.durationMs || left.path.localeCompare(right.path))

  return {
    ...base,
    uniqueTests: attemptsByPath.size,
    retries: results.length - attemptsByPath.size,
    retryRows,
    retryFixed: retryRows.filter((row) => row.retryFixed).length,
    regressed: retryRows.filter((row) => row.regressed).length,
    wallClock,
    parallelism,
    skippedShare: base.executed ? Math.round(base.counts.skipped / base.executed * 100) : null,
  }
}
