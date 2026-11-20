/**
 * Enum values shared by the database schema, DTOs and the API contracts.
 *
 * They mirror the PostgreSQL enums `TestStatus` and `RunOrigin`. The `as const`
 * tuples are what `pgEnum` needs; the object forms keep runtime lookups
 * (`TestStatus.failed`) working for the services.
 */

export const TEST_STATUSES = ['passed', 'failed', 'broken', 'skipped'] as const
export type TestStatus = (typeof TEST_STATUSES)[number]
export const TestStatus = {
  passed: 'passed',
  failed: 'failed',
  broken: 'broken',
  skipped: 'skipped',
} as const

export const RUN_ORIGINS = ['ci', 'local', 'unknown'] as const
export type RunOrigin = (typeof RUN_ORIGINS)[number]
export const RunOrigin = {
  ci: 'ci',
  local: 'local',
  unknown: 'unknown',
} as const
