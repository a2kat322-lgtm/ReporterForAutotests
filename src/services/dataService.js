export const API_BASE = `${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/api`

async function request(path, options = {}) {
  let response
  try {
    response = await fetch(`${API_BASE}${path}`, { headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options })
  } catch {
    throw new Error('Backend is unavailable. Start PostgreSQL and the NestJS API, then try again.')
  }
  let payload
  try { payload = await response.json() } catch { payload = null }
  if (!response.ok) throw new Error(payload?.message || `Request failed (${response.status})`)
  return payload
}

export async function getData(route = { page: 'periods' }) {
  // Static pages must not call the API for data they never show.
  if (route.page === 'help' || route.page === 'settings') return { periods: [], reports: [], results: [] }
  const workspaceId = route.workspaceId
  const params = workspaceId != null ? `?workspaceId=${encodeURIComponent(workspaceId)}` : ''
  if (route.page === 'periods') {
    const periods = await request(`/periods${params}`)
    return { periods, reports: [], results: [] }
  }
  if (route.page === 'runs') {
    const launches = await getLaunches(workspaceId)
    return { periods: [], reports: [], results: [], launches }
  }
  if (route.page === 'launch' || route.page === 'launchAnalytics') {
    const launch = await getLaunch(route.launchId)
    return { periods: [], reports: [], results: launch.results, launch: launch.launch }
  }
  const periodId = route.periodId || route.period?.id
  if (route.page === 'periodAnalytics') {
    const [reportList, analytics] = await Promise.all([
      request(`/periods/${periodId}/reports`),
      getPeriodAnalytics(periodId),
    ])
    return {
      periods: [analytics.period],
      reports: reportList,
      analytics,
    }
  }
  if (route.page === 'reports') {
    const [period, reports, reportSummaries] = await Promise.all([
      request(`/periods/${periodId}`),
      request(`/periods/${periodId}/reports`),
      request(`/periods/${periodId}/reports/results-summary`),
    ])
    return {
      periods: [period], reports,
      reportSummaries: reportSummaries.reportSummaries || reportSummaries,
      cumulative: reportSummaries.cumulative || null,
      results: [],
    }
  }
  const reportId = route.reportId || route.report?.id
  const [report, results] = await Promise.all([
    request(`/reports/${reportId}`),
    request(`/reports/${reportId}/results`),
  ])
  return { periods: [report.period], reports: [report], results }
}

export async function getWorkspaces() {
  return request('/workspaces')
}

/** Uploaded allure-results archives of a workspace, newest first. */
export function getLaunches(workspaceId) {
  const params = workspaceId != null ? `?workspaceId=${encodeURIComponent(workspaceId)}` : ''
  return request(`/launches${params}`)
}

/** One launch with the runs shown on its report page. */
export function getLaunch(launchId) {
  return request(`/launches/${encodeURIComponent(launchId)}`)
}

export function getPeriodAnalytics(periodId) {
  return request(`/periods/${periodId}/analytics`)
}

/** Automatic report schedule of a period (`null` when it is not configured). */
export function getReportSchedule(periodId) {
  return request(`/periods/${periodId}/schedule`)
}

/** Creates or replaces the single schedule of a period; the API computes `nextRunAt`. */
export function upsertReportSchedule(periodId, values) {
  return request(`/periods/${periodId}/schedule`, { method: 'PUT', body: JSON.stringify(values) })
}

export function deleteReportSchedule(periodId) {
  return request(`/periods/${periodId}/schedule`, { method: 'DELETE' })
}

/** Creates the report of the current window right away, without moving the schedule. */
export function runReportScheduleNow(periodId) {
  return request(`/periods/${periodId}/schedule/run`, { method: 'POST' })
}

/**
 * Estimated PostgreSQL usage of one workspace: runs, the Allure detail payload
 * and the attachment files on disk. `beforeDate` adds the counters for runs
 * older than that date, which the cleanup dialog shows before it deletes.
 */
export function getStorageUsage(workspaceId, beforeDate) {
  const params = new URLSearchParams({ workspaceId })
  if (beforeDate) params.set('beforeDate', beforeDate)
  return request(`/storage/usage?${params.toString()}`)
}

/**
 * Irreversible cleanup. `scope: 'details'` strips steps, attachments,
 * parameters, links and traces but keeps runs and failure texts;
 * `scope: 'runs'` deletes the runs themselves.
 */
export function purgeStorage({ workspaceId, scope, beforeDate }) {
  return request('/storage/purge', {
    method: 'POST',
    body: JSON.stringify(beforeDate ? { workspaceId, scope, beforeDate } : { workspaceId, scope }),
  })
}

/** State of the background `VACUUM FULL` (`idle` | `running` | `done` | `error`). */
export function getStorageCompaction() {
  return request('/storage/compact')
}

/** Starts `VACUUM FULL` on the result tables; returns `202` and the initial state. */
export function startStorageCompaction() {
  return request('/storage/compact', { method: 'POST' })
}

export async function createWorkspace(values) {
  return request('/workspaces', { method: 'POST', body: JSON.stringify(values) })
}

export async function deleteWorkspace(workspaceId) {
  return request(`/workspaces/${workspaceId}`, { method: 'DELETE' })
}

export async function createPeriod(values) {
  return request('/periods', { method: 'POST', body: JSON.stringify(values) })
}

export async function updatePeriod(periodId, values) {
  return request(`/periods/${periodId}`, { method: 'PATCH', body: JSON.stringify(values) })
}

export async function deletePeriod(periodId) {
  return request(`/periods/${periodId}`, { method: 'DELETE' })
}

export async function createReport(values) {
  const { periodId, ...payload } = values
  return request(`/periods/${periodId}/reports`, { method: 'POST', body: JSON.stringify(payload) })
}

export async function updateReport(reportId, values) {
  return request(`/reports/${reportId}`, { method: 'PATCH', body: JSON.stringify(values) })
}

export async function deleteReport(reportId) {
  return request(`/reports/${reportId}`, { method: 'DELETE' })
}

export async function updateResultFeedback(resultId, values) {
  return request(`/reports/results/${resultId}/feedback`, { method: 'PATCH', body: JSON.stringify(values) })
}

/** Same reason and comment for a whole error group in one request. */
export async function updateResultsFeedback(resultIds, values) {
  return request('/reports/results/feedback', { method: 'PATCH', body: JSON.stringify({ resultIds, ...values }) })
}

export function getAutomatedTests(environment, workspaceId, startDate, endDate) {
  const params = new URLSearchParams()
  if (environment) params.set('environment', environment)
  if (workspaceId != null) params.set('workspaceId', workspaceId)
  if (startDate) params.set('startDate', startDate)
  if (endDate) params.set('endDate', endDate)
  const query = params.toString()
  return request(`/tests${query ? `?${query}` : ''}`)
}

export async function createAutomatedTest(values) {
  return request('/tests', { method: 'POST', body: JSON.stringify(values) })
}

export async function updateAutomatedTestsVisibility(resultPaths, visible, workspaceId) {
  return request('/tests/visibility', { method: 'POST', body: JSON.stringify({ resultPaths, visible, workspaceId }) })
}

export async function deleteAutomatedTest(testId) {
  return request(`/tests/${testId}`, { method: 'DELETE' })
}

export async function harvestAutomatedTests(startDate, endDate, environment, workspaceId) {
  const params = new URLSearchParams({ startDate, endDate })
  if (environment) params.set('environment', environment)
  if (workspaceId != null) params.set('workspaceId', workspaceId)
  return request(`/tests/harvest?${params}`, { method: 'POST' })
}

/**
 * Uploads an `allure-results` archive (one CI run) as a raw ZIP body.
 * `environment` becomes the run circuit and must match the period environment,
 * otherwise the imported runs will not appear in that period's reports.
 */
export async function importAllureResults({ file, environment, workspaceId, projectName, launchId, fileName, origin }) {
  const params = new URLSearchParams({ environment })
  if (workspaceId != null) params.set('workspaceId', workspaceId)
  if (projectName) params.set('projectName', projectName)
  if (launchId) params.set('launchId', launchId)
  if (fileName) params.set('fileName', fileName)
  if (origin) params.set('origin', origin)

  let response
  try {
    response = await fetch(`${API_BASE}/allure/import?${params.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip' },
      body: file,
    })
  } catch {
    throw new Error('Backend is unavailable. Start PostgreSQL and the NestJS API, then try again.')
  }

  let payload = null
  try { payload = await response.json() } catch { payload = null }
  if (!response.ok) throw new Error(payload?.message || `Import failed (${response.status})`)
  return payload
}

export function getResultDetails(resultId) {
  return request(`/results/${resultId}/details`)
}

export function getAttachmentUrl(key) {
  return `${API_BASE}/attachments/${encodeURIComponent(key)}`
}
