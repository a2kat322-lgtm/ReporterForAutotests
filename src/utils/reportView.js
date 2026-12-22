import { normalizeErrorMessage } from './errorSignature'

const suiteFallback = 'Без набора'

/**
 * Human-readable test title shared by every report view. `@DisplayName` wins;
 * older rows and API clients fall back to the pre-existing case/name fields.
 */
export function testDisplayName(row, fallback = 'Unknown test') {
  return row?.displayName || row?.caseName || row?.name || row?.path || fallback
}

/**
 * A failed/broken case still needs analysis while nobody has put a failure
 * reason on it. `passed`, `skipped` and `no_run` rows never need it.
 */
export function needsAnalysis(row) {
  return (row.status === 'failed' || row.status === 'broken') && !row.failureReason?.trim()
}

/**
 * Failed/broken result ids of the report grouped by normalized error message,
 * so the feedback form can apply one reason and comment to the whole error
 * group. Rows without a message are skipped: they cannot be told apart.
 */
export function groupFailuresBySignature(results) {
  const groups = new Map()
  for (const row of results) {
    if (row.status !== 'failed' && row.status !== 'broken') continue
    if (row.resultId == null || !row.message?.trim()) continue
    const signature = normalizeErrorMessage(row.message)
    const ids = groups.get(signature)
    if (ids) ids.push(row.resultId)
    else groups.set(signature, [row.resultId])
  }
  return groups
}

/**
 * Summary of the whole report for the ring chart and the failure reasons next
 * to it. It deliberately ignores the page filters: the ring describes the
 * report itself, while the filters only narrow the suite list below it. Each
 * failed/broken row contributes one reason, so the reason counts add up to
 * `failureTotal`.
 */
export function buildResultsSummary(results) {
  const counts = { passed: 0, failed: 0, broken: 0, skipped: 0, no_run: 0 }
  const reasons = new Map()
  for (const row of results) {
    if (counts[row.status] !== undefined) counts[row.status] += 1
    if (row.status !== 'failed' && row.status !== 'broken') continue
    const reason = row.failureReason?.trim() || '(null)'
    reasons.set(reason, (reasons.get(reason) || 0) + 1)
  }
  return {
    counts,
    total: results.length,
    failureTotal: counts.failed + counts.broken,
    reasons: [...reasons.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((left, right) => right.count - left.count || left.reason.localeCompare(right.reason)),
  }
}

/**
 * Turns flat report rows (catalog tests with their latest run, or runs of a
 * single launch) into the suite grouping and status tally shown by the report
 * pages. Filters are applied before grouping, so the counter above the table
 * and the table itself always describe the same set of cases.
 */
export function buildReportView(results, filters) {
  const matched = []
  const tally = { passed: 0, failed: 0, broken: 0, skipped: 0, no_run: 0 }
  for (const row of results) {
    const owner = row.owner || 'Не назначен'
    const tags = Array.isArray(row.tags) ? row.tags : []
    if (filters.statuses.length && !filters.statuses.includes(row.status)) continue
    if (filters.epics.length && !filters.epics.includes(row.epic)) continue
    if (filters.owners.length && !filters.owners.includes(owner)) continue
    if (filters.tags.length && !filters.tags.some((tag) => tags.includes(tag))) continue
    if (filters.analysisOnly && !needsAnalysis(row)) continue
    matched.push(row)
    if (tally[row.status] !== undefined) tally[row.status] += 1
  }
  const suites = []
  const suitesByName = new Map()
  for (const test of matched) {
    const suiteName = test.suiteName || suiteFallback
    let suite = suitesByName.get(suiteName)
    if (!suite) {
      suite = { key: `suite-${suites.length}`, suiteName, tests: [] }
      suitesByName.set(suiteName, suite)
      suites.push(suite)
    }
    suite.tests.push(test)
  }
  for (const suite of suites) {
    suite.tests.sort((a, b) => testDisplayName(a, '').localeCompare(testDisplayName(b, ''), undefined, { sensitivity: 'base' }))
  }
  suites.sort((a, b) => a.suiteName.localeCompare(b.suiteName, undefined, { sensitivity: 'base' }))
  return { tests: matched, suites, counts: tally }
}
