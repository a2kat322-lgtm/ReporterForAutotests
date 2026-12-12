import { Period } from '../../../common/database/schema'

export type AnalyticsStatus = 'passed' | 'failed' | 'broken' | 'skipped' | 'no_run'

export interface StatusCounts {
  passed: number
  failed: number
  broken: number
  skipped: number
  no_run: number
}

export interface PeriodKpi {
  reports: number
  catalog: number
  executed: number
  passedOnce: number
  neverPassed: number
  alwaysFailed: number
  flaky: number
  passRate: number
  coverage: number
  totalRuns: number
}

export interface ReportComparisonRow {
  reportId: number
  name: string
  startDate: Date
  /** `HH:mm` time of day of the window start; `null` = whole day. */
  startTime: string | null
  endDate: Date
  /** `HH:mm` time of day of the window end; `null` = whole day. */
  endTime: string | null
  counts: StatusCounts
  total: number
  passRate: number
  effectivePassRate: number
  coverage: number
  p90: number | null
  /** Flaky tests of the period (KPI `flaky`) that have a row in this report. */
  flaky: number
  newFailures: number
  fixed: number
  analysisRate: number
}

export interface PeriodOwnerRow extends StatusCounts {
  owner: string
  total: number
  passRate: number
  analysisRate: number
  flaky: number
}

export interface PeriodSuiteRow {
  suiteName: string
  total: number
  /** Tests that passed at least once in the period (accumulated best result). */
  passed: number
  failed: number
  broken: number
  no_run: number
  passRate: number
  p90: number | null
}

export interface FailureSignatureRow {
  signature: string
  message: string
  count: number
  share: number
}

export interface FailureReasonRow {
  reason: string
  count: number
  share: number
}

export interface PeriodFailures {
  totalFailures: number
  signatures: FailureSignatureRow[]
  reasons: FailureReasonRow[]
}

export interface MatrixColumn {
  reportId: number
  name: string
  startDate: Date
  /** `HH:mm` time of day of the window start; `null` = whole day. */
  startTime: string | null
  endDate: Date
  /** `HH:mm` time of day of the window end; `null` = whole day. */
  endTime: string | null
}

export interface MatrixRow {
  path: string
  name: string
  suiteName: string
  owner: string | null
  /** One of p/f/b/s/n, aligned with `columns`. */
  cells: string[]
  /**
   * Any failed/broken run of this test in the period — the same rule as the KPI.
   * It is wider than `cells`: the "earlier pass wins" rule can hide a failure
   * behind a passing run of the same report window.
   */
  failed: boolean
  /**
   * Passed in one report and failed/broken in another — the same rule as the KPI
   * `flaky`. Reruns inside one report window do not count: the report shows the
   * status it selected (`passed` wins).
   */
  flaky: boolean
}

export interface PeriodMatrix {
  columns: MatrixColumn[]
  rows: MatrixRow[]
}

export interface PeriodLifecycle {
  stableGreen: number
  stableRed: number
  recovered: number
  regressed: number
  neverRun: number
  other: number
}

export interface FailureAgeBucket {
  label: string
  count: number
}

export interface PeriodFailureAging {
  /** Paths whose latest run is failed/broken. */
  totalCurrentFailures: number
  /** Current red streaks bucketed by the days they span inside the period. */
  buckets: FailureAgeBucket[]
}

export interface PeriodAnalytics {
  period: Period
  kpi: PeriodKpi
  reports: ReportComparisonRow[]
  matrix: PeriodMatrix
  owners: PeriodOwnerRow[]
  suites: PeriodSuiteRow[]
  failures: PeriodFailures
  lifecycle: PeriodLifecycle
  failureAging: PeriodFailureAging
}
