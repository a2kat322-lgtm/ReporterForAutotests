import { RunOrigin, TestStatus } from '../../../common/database/enums'

/**
 * Status tallies of the tests a launch ended with. One counter per `path`: the
 * last attempt wins, retries do not inflate the numbers.
 */
export interface LaunchStatusCounts {
  passed: number
  failed: number
  broken: number
  skipped: number
}

/** One row of the «История запусков» page. */
export interface LaunchSummary {
  /** Allure `launchId`; also the value shown in the URL of the launch report. */
  id: string
  workspaceId: bigint
  environment: string
  /** Where the launch ran: `ci`, `local`, or `unknown` (not reported). */
  origin: RunOrigin
  projectName: string
  fileName: string | null
  /** How many archives were attached to this launch (CI may split one run). */
  archives: number
  imported: number
  enriched: number
  duplicates: number
  totalResults: number
  attachments: number
  catalogCreated: number
  warnings: string[]
  startedAt: Date | null
  finishedAt: Date | null
  durationMs: number | null
  createdAt: Date
  updatedAt: Date
  counts: LaunchStatusCounts
  /** Sum of `counts` — the number of unique tests in the launch. */
  total: number
}

/**
 * One attempt of a test. Allure writes a separate `*-result.json` for every
 * retry, so a launch usually contains several rows of the same `path`.
 */
export interface LaunchAttempt {
  resultId: number
  status: TestStatus
  startDate: Date
  endDate: Date
  durationMs: number
  /** Allure `labels.host` / `labels.thread`; the timeline lane of this attempt. */
  host: string | null
  thread: string | null
}

/**
 * One test of a launch, shaped like a report row so the report tables and
 * filters can render it unchanged. Unlike the report view there is no catalog
 * merge and no `no_run`: the page shows exactly what the archive contained.
 *
 * A retried test is one row too: the fields describe the last attempt, and
 * `attempts` keeps the whole retry chain (oldest first) for the «Повторы» tab.
 */
export interface LaunchRunRow {
  rowKey: number
  resultId: number
  path: string
  name: string
  suiteName: string | null
  caseName: string | null
  displayName: string | null
  classDisplayName: string | null
  epic: string | null
  owner: string | null
  circuit: string | null
  /** Worker of the last attempt; the timeline uses the per-attempt values. */
  host: string | null
  thread: string | null
  message: string | null
  failureReason: string | null
  failureComment: string | null
  status: TestStatus
  startDate: Date
  endDate: Date
  durationMs: number
  tags: string[]
  inCatalog: boolean
  /** Every attempt of this test in the launch, oldest first; the row is the last one. */
  attempts: LaunchAttempt[]
}

export interface LaunchDetail {
  launch: LaunchSummary
  results: LaunchRunRow[]
}

/** Metadata the importer writes after a successful upload. */
export interface LaunchImportRecord {
  id: string
  workspaceId: bigint
  environment: string
  origin: RunOrigin
  projectName: string
  fileName: string | null
  imported: number
  enriched: number
  duplicates: number
  totalResults: number
  attachments: number
  catalogCreated: number
  warnings: string[]
  startedAt: Date | null
  finishedAt: Date | null
}
