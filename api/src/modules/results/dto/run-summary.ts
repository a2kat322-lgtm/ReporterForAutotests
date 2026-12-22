import { testResults, TestResult } from '../../../common/database/schema'

/**
 * Columns needed to build report rows and analytics.
 *
 * `message` and the Allure detail (`steps`, `attachments`, `parameters`,
 * `links`, `statusDetails`) live in `TestResultDetail` and are deliberately
 * excluded: list queries select thousands of run rows, while the detail is read
 * for a single run (detail drawer) or for failed runs only (failure analytics).
 * Selecting it here multiplies the pages the database must read by an order of
 * magnitude for big suites.
 *
 * Keep this selection in sync with the raw SQL in `ResultsRepository`.
 */
export const runSummarySelect = {
  id: testResults.id,
  workspaceId: testResults.workspaceId,
  projectName: testResults.projectName,
  path: testResults.path,
  suiteName: testResults.suiteName,
  caseName: testResults.caseName,
  displayName: testResults.displayName,
  classDisplayName: testResults.classDisplayName,
  status: testResults.status,
  epic: testResults.epic,
  owner: testResults.owner,
  circuit: testResults.circuit,
  failureReason: testResults.failureReason,
  failureComment: testResults.failureComment,
  startDate: testResults.startDate,
  endDate: testResults.endDate,
  tags: testResults.tags,
  externalId: testResults.externalId,
  launchId: testResults.launchId,
  createdAt: testResults.createdAt,
  updatedAt: testResults.updatedAt,
}

export type RunSummary = Pick<TestResult, keyof typeof runSummarySelect>

/**
 * A run summary whose failure text was loaded separately from `TestResultDetail`
 * (report rows need it for the selected and the latest run; analytics needs it
 * for failed runs). The property is optional because most rows never load it.
 */
export type RunSummaryWithMessage = RunSummary & { message?: string | null }
