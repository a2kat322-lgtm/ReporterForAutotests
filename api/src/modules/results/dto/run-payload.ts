import { TestStatus } from '../../../common/database/enums'
import { testResults } from '../../../common/database/schema'

/**
 * Payload posted by the automation system as `application/x-www-form-urlencoded`.
 * Validated manually in ResultsService: the contract is external and evolving,
 * so unknown fields are ignored rather than rejected.
 */
export interface RunPayload {
  path: string
  suiteName?: string
  caseName?: string
  /** Method-level `@DisplayName` (or the Allure result `name`). */
  displayName?: string
  /** Class-level `@DisplayName` (the Allure `suite` label when it is not the raw class name). */
  classDisplayName?: string
  status: TestStatus
  /** Allure behaviour hierarchy; imported runs take it from `labels.epic`. */
  epic?: string
  owner?: string
  circuit?: string
  message?: string
  startDate: string
  endDate: string
  tag?: unknown
  /** Project identity posted by the automation system; resolves to a workspace. */
  projectName?: string
}

export interface NormalizedRun {
  workspaceId: bigint
  projectName: string
  path: string
  suiteName: string | null
  caseName: string | null
  displayName: string | null
  classDisplayName: string | null
  status: TestStatus
  epic: string | null
  owner: string | null
  circuit: string | null
  message: string | null
  startDate: Date
  endDate: Date
  tags: string[]
}

/** One accepted run in the `POST /results/batch` response. */
export interface BatchRunReceipt {
  /** Position of the run in the request array. */
  index: number
  id: bigint
  path: string
  status: TestStatus
  workspaceId: bigint
  projectName: string
}

/** One run rejected by validation; the rest of the batch may still be stored. */
export interface BatchRunError {
  index: number
  message: string
}

export interface BatchIngestResult {
  received: number
  rejected: number
  results: BatchRunReceipt[]
  errors: BatchRunError[]
}

export type NewRunRow = Omit<typeof testResults.$inferInsert, 'updatedAt'>

export interface ReportResultRow {
  rowKey: string | number
  path: string
  name: string
  suiteName: string | null
  caseName: string | null
  displayName: string | null
  classDisplayName: string | null
  epic: string | null
  owner: string | null
  circuit: string | null
  message: string | null
  failureReason: string | null
  failureComment: string | null
  status: TestStatus | 'no_run'
  startDate: Date | null
  endDate: Date | null
  durationMs: number | null
  tags: string[]
  inCatalog: boolean
  catalogId: number | null
  fullResponsibility: string | null
  resultId: number | null
  runCount: number
  firstStatus: TestStatus | null
  latestStatus: TestStatus | null
  firstStartDate: Date | null
  latestStartDate: Date | null
  firstFailedStartDate: Date | null
  latestFailedStartDate: Date | null
  latestResultId: number | null
  /** Run counters used for stability and retry analytics. */
  passedRuns: number
  failedRuns: number
  everPassed: boolean
  everFailed: boolean
  flaky: boolean
  staleGreen: boolean
  retryFixed: boolean
  regressed: boolean
  /** Latest statuses, newest first (up to five). */
  recentStatuses: TestStatus[]
  latestMessage: string | null
  latestFailureReason: string | null
}
