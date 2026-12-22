import { buildReportMetrics } from '../report-dashboard/metrics'
import { testDisplayName } from '../../utils/reportView'

const FAILURE_STATUSES = new Set(['failed', 'broken'])

function toTime(value) {
  const time = new Date(value).valueOf()
  return Number.isFinite(time) ? time : null
}

/**
 * Attempts of one launch row. The launch endpoint folds retries into a single
 * row per test (the chronologically last attempt) and keeps the chain in
 * `attempts`; a payload without it (older API) still counts as one attempt.
 */
function attemptsOf(run) {
  return Array.isArray(run.attempts) && run.attempts.length ? run.attempts : [run]
}

/**
 * Metrics of one uploaded archive. The shared report metrics are reused for
 * statuses, durations, suites, owners and failures; on top of them this adds
 * what only makes sense inside a single launch: its wall-clock, parallelism,
 * unique tests and retries of one path.
 */
export function buildLaunchMetrics(results, launch) {
  const base = buildReportMetrics(results)

  // Retries are separate results in the archive, but they are attempts of one
  // test, so the launch metrics count tests and attempts separately.
  const attemptLists = results.map(attemptsOf)
  const attemptsTotal = attemptLists.reduce((sum, attempts) => sum + attempts.length, 0)
  const allAttempts = attemptLists.flat()

  const starts = allAttempts.map((run) => toTime(run.startDate)).filter((time) => time != null)
  const ends = allAttempts.map((run) => toTime(run.endDate)).filter((time) => time != null)
  const span = starts.length && ends.length ? Math.max(...ends) - Math.min(...starts) : 0
  const declared = Number.isFinite(launch?.durationMs) ? launch.durationMs : null
  const wallClock = declared && declared > 0 ? declared : span
  const parallelism = wallClock > 0 ? base.duration / wallClock : null

  const retryRows = results
    .map((row, index) => ({ row, attempts: attemptLists[index] }))
    .filter(({ attempts }) => attempts.length > 1)
    .map(({ row, attempts }) => {
      const ordered = [...attempts].sort((left, right) => (toTime(left.startDate) ?? 0) - (toTime(right.startDate) ?? 0))
      const statuses = ordered.map((run) => run.status)
      const firstStatus = statuses[0]
      const lastStatus = statuses[statuses.length - 1]
      return {
        path: row.path,
        name: testDisplayName(row),
        attempts: ordered.length,
        statuses,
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
    attemptTotal: attemptsTotal,
    uniqueTests: results.length,
    retries: attemptsTotal - results.length,
    retryRows,
    retryFixed: retryRows.filter((row) => row.retryFixed).length,
    regressed: retryRows.filter((row) => row.regressed).length,
    wallClock,
    parallelism,
    skippedShare: base.executed ? Math.round(base.counts.skipped / base.executed * 100) : null,
  }
}
