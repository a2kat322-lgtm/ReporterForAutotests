import { PurgeScope } from './purge-storage.dto'

/** Runs (or detail rows) older than the requested cutoff date. */
export interface StorageCutoffUsage {
  count: number
  bytes: number
}

export interface StorageRunUsage extends StorageCutoffUsage {
  oldestStart: Date | null
  newestStart: Date | null
  /** Filled only when the request carried `beforeDate`. */
  older: StorageCutoffUsage | null
}

/**
 * `bytes` covers the failure text plus the payload that a `details` purge
 * reclaims (empty JSON arrays are not counted), while `payloadBytes` is
 * exactly the reclaimable part.
 */
export interface StorageDetailUsage extends StorageCutoffUsage {
  /** Detail rows that carry a payload and would be rewritten by a purge. */
  payloadCount: number
  /** Detail rows with a non-empty Allure step tree. */
  withSteps: number
  messageBytes: number
  payloadBytes: number
  breakdown: {
    stepsBytes: number
    attachmentsBytes: number
    parametersBytes: number
    linksBytes: number
    statusDetailsBytes: number
  }
  older: (StorageCutoffUsage & { payloadCount: number; payloadBytes: number }) | null
}

/**
 * Attachment bytes live outside PostgreSQL, in `ATTACHMENTS_DIR`, and the
 * directory is shared by every workspace; the size cannot be attributed to
 * one of them without reading every step tree.
 */
export interface StorageAttachmentsUsage {
  files: number
  bytes: number
  ttlHours: number
  retentionEnabled: boolean
  shared: true
}

/**
 * Physical relation sizes. They cover every workspace, include indexes and
 * TOAST, and do not shrink after a purge until the tables are rewritten
 * (`VACUUM FULL`, `pg_repack`). `bytes` is the whole database.
 */
export interface StorageDatabaseUsage {
  name: string
  bytes: number
  runsTableBytes: number
  detailsTableBytes: number
  launchesTableBytes: number
}

/**
 * Byte figures are an estimate: `pg_column_size` sums the stored row values
 * and does not include table pages, TOAST compression or indexes.
 */
export interface StorageUsage {
  workspace: { id: bigint; name: string }
  runs: StorageRunUsage
  details: StorageDetailUsage
  attachments: StorageAttachmentsUsage
  database: StorageDatabaseUsage
  beforeDate: string | null
  measuredAt: string
}

export interface PurgeStorageResult {
  scope: PurgeScope
  beforeDate: string | null
  /** Number of detail rows whose payload was cleared (`details` scope). */
  clearedDetails: number
  /** Number of run rows deleted (`runs` scope; detail rows cascade). */
  deletedRuns: number
  /** Launch-history rows removed because no run of them is left. */
  deletedLaunches: number
}

/** Tables rewritten by the physical compaction, in order (child first). */
export const COMPACTION_TABLES = ['TestResultDetail', 'TestResult'] as const

export type StorageCompactionState = 'idle' | 'running' | 'done' | 'error'

/**
 * In-process state of the `VACUUM FULL` job. It lives in the API process, not in
 * the database: a restart cancels the job (PostgreSQL rolls the rewrite back)
 * and resets the state to `idle`.
 */
export interface StorageCompactionStatus {
  state: StorageCompactionState
  startedAt: string | null
  finishedAt: string | null
  /** `pg_database_size` before and after the rewrite. */
  beforeBytes: number | null
  afterBytes: number | null
  freedBytes: number | null
  error: string | null
  tables: string[]
}
