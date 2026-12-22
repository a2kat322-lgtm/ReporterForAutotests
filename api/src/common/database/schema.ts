import { sql } from 'drizzle-orm'
import {
  bigint,
  bigserial,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core'
import { RUN_ORIGINS, TEST_STATUSES } from './enums'

export const testStatusEnum = pgEnum('TestStatus', TEST_STATUSES)
export const runOriginEnum = pgEnum('RunOrigin', RUN_ORIGINS)

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, precision: 3 })

/** Canonical insert value for `@updatedAt`-style columns (no DB default). */
export const now = () => new Date()

/**
 * A workspace isolates periods, reports, catalog entries and runs for one
 * project. Its name is the `projectName` the automation system posts.
 */
export const workspaces = pgTable(
  'Workspace',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    /**
     * Display name as the user (or the automation `projectName`) wrote it:
     * whitespace-trimmed, casing preserved. Lookups are case-insensitive.
     */
    name: varchar('name', { length: 200 }).notNull().unique(),
    createdAt: timestamptz('createdAt').notNull().defaultNow(),
    updatedAt: timestamptz('updatedAt').notNull().$onUpdate(() => new Date()),
  },
  (table) => [index('Workspace_createdAt_idx').on(table.createdAt)],
)

export const periods = pgTable(
  'Period',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    workspaceId: bigint('workspaceId', { mode: 'bigint' })
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 200 }).notNull(),
    /** Canonical form: lowercase and whitespace-trimmed (enforced by a CHECK constraint). */
    environment: text('environment').notNull(),
    startedAt: date('startedAt', { mode: 'date' }).notNull(),
    /** Time of day of the window start (`HH:mm:ss`, `APP_TIME_ZONE`); `NULL` = whole day. */
    startedAtTime: time('startedAtTime'),
    endedAt: date('endedAt', { mode: 'date' }).notNull(),
    /** Time of day of the window end (`HH:mm:ss`, `APP_TIME_ZONE`); `NULL` = whole day. */
    endedAtTime: time('endedAtTime'),
    createdAt: timestamptz('createdAt').notNull().defaultNow(),
    updatedAt: timestamptz('updatedAt').notNull().$onUpdate(() => new Date()),
  },
  (table) => [
    index('Period_createdAt_idx').on(table.createdAt),
    index('Period_workspaceId_idx').on(table.workspaceId),
  ],
)

export const reports = pgTable(
  'Report',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    periodId: bigint('periodId', { mode: 'bigint' })
      .notNull()
      .references(() => periods.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 200 }).notNull(),
    startDate: date('startDate', { mode: 'date' }).notNull(),
    /** Time of day of the window start (`HH:mm:ss`, `APP_TIME_ZONE`); `NULL` = whole day. */
    startTime: time('startTime'),
    endDate: date('endDate', { mode: 'date' }).notNull(),
    /** Time of day of the window end (`HH:mm:ss`, `APP_TIME_ZONE`); `NULL` = whole day. */
    endTime: time('endTime'),
    createdAt: timestamptz('createdAt').notNull().defaultNow(),
    updatedAt: timestamptz('updatedAt').notNull().$onUpdate(() => new Date()),
    author: varchar('author', { length: 120 }).notNull().default('You'),
  },
  (table) => [
    uniqueIndex('Report_periodId_name_key').on(table.periodId, table.name),
    index('Report_periodId_createdAt_idx').on(table.periodId, table.createdAt),
    index('Report_periodId_startDate_endDate_idx').on(table.periodId, table.startDate, table.endDate),
  ],
)

/**
 * Optional automatic report schedule of a period (1:1: the unique `periodId`
 * makes a second schedule impossible). The runner creates a report for the
 * window ending at `nextRunAt`, then moves it to the following occurrence.
 */
export const reportSchedules = pgTable(
  'ReportSchedule',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    periodId: bigint('periodId', { mode: 'bigint' })
      .notNull()
      .unique()
      .references(() => periods.id, { onDelete: 'cascade' }),
    enabled: boolean('enabled').notNull().default(true),
    /** `daily` | `weekdays` (Mon–Fri); also guarded by a CHECK constraint. */
    frequency: text('frequency').notNull(),
    /** Wall clock of a run (`HH:mm:ss` in `APP_TIME_ZONE`). */
    timeOfDay: time('timeOfDay').notNull(),
    /** Report window length: the report covers the previous N hours up to the run. */
    windowHours: integer('windowHours').notNull(),
    /** Report name template with `{date}`, `{time}` and `{period}` placeholders. */
    nameTemplate: varchar('nameTemplate', { length: 200 }).notNull(),
    nextRunAt: timestamptz('nextRunAt').notNull(),
    lastRunAt: timestamptz('lastRunAt'),
    /** Last report the schedule created; `SET NULL` keeps deleting that report easy. */
    lastReportId: bigint('lastReportId', { mode: 'bigint' }).references(() => reports.id, {
      onDelete: 'set null',
    }),
    lastError: text('lastError'),
    createdAt: timestamptz('createdAt').notNull().defaultNow(),
    updatedAt: timestamptz('updatedAt').notNull().$onUpdate(() => new Date()),
  },
  (table) => [index('ReportSchedule_nextRunAt_idx').on(table.enabled, table.nextRunAt)],
)

/** Catalog of automated tests. `resultPath` is a unique business key, not a row ID. */
export const automatedTests = pgTable(
  'AutomatedTest',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    workspaceId: bigint('workspaceId', { mode: 'bigint' })
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    resultPath: varchar('resultPath', { length: 300 }).notNull(),
    fullResponsibility: varchar('fullResponsibility', { length: 200 }),
    defaultSuiteName: varchar('defaultSuiteName', { length: 200 }),
    defaultCaseName: varchar('defaultCaseName', { length: 300 }),
    defaultOwner: varchar('defaultOwner', { length: 120 }),
    tags: jsonb('tags').notNull().default(sql`'[]'::jsonb`),
    visible: boolean('visible').notNull().default(true),
    source: varchar('source', { length: 30 }).notNull().default('manual'),
    createdAt: timestamptz('createdAt').notNull().defaultNow(),
    updatedAt: timestamptz('updatedAt').notNull().$onUpdate(() => new Date()),
  },
  (table) => [uniqueIndex('AutomatedTest_workspaceId_resultPath_key').on(table.workspaceId, table.resultPath)],
)

/** Canonical environment names are lowercase; composite PK prevents duplicates. */
export const automatedTestEnvironments = pgTable(
  'AutomatedTestEnvironment',
  {
    automatedTestId: bigint('automatedTestId', { mode: 'bigint' })
      .notNull()
      .references(() => automatedTests.id, { onDelete: 'cascade' }),
    environment: text('environment').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.automatedTestId, table.environment] }),
    index('AutomatedTestEnvironment_environment_idx').on(table.environment),
  ],
)

/** One run of an automated test, as posted by the automation system. */
export const testResults = pgTable(
  'TestResult',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    workspaceId: bigint('workspaceId', { mode: 'bigint' })
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    projectName: varchar('projectName', { length: 200 }).notNull(),
    path: varchar('path', { length: 300 }).notNull(),
    suiteName: varchar('suiteName', { length: 200 }),
    caseName: varchar('caseName', { length: 300 }),
    /** Human-readable test title from `@DisplayName`; optional. */
    displayName: varchar('displayName', { length: 300 }),
    /** Human-readable test-class title from `@DisplayName` on the class; optional. */
    classDisplayName: varchar('classDisplayName', { length: 200 }),
    status: testStatusEnum('status').notNull(),
    epic: varchar('epic', { length: 200 }),
    owner: varchar('owner', { length: 120 }),
    circuit: varchar('circuit', { length: 120 }),
    /** Allure `labels.host`; a timeline lane is the `host + thread` pair. */
    host: varchar('host', { length: 200 }),
    /** Allure `labels.thread`; the worker that executed the result. */
    thread: varchar('thread', { length: 200 }),
    failureReason: varchar('failureReason', { length: 120 }),
    failureComment: text('failureComment'),
    startDate: timestamptz('startDate').notNull(),
    endDate: timestamptz('endDate').notNull(),
    tags: jsonb('tags').notNull().default(sql`'[]'::jsonb`),
    externalId: varchar('externalId', { length: 128 }),
    launchId: varchar('launchId', { length: 128 }),
    createdAt: timestamptz('createdAt').notNull().defaultNow(),
    updatedAt: timestamptz('updatedAt').notNull().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('TestResult_workspaceId_externalId_key').on(table.workspaceId, table.externalId),
    index('TestResult_workspaceId_path_startDate_idx').on(table.workspaceId, table.path, table.startDate),
    index('TestResult_workspaceId_startDate_endDate_idx').on(table.workspaceId, table.startDate, table.endDate),
    index('TestResult_workspaceId_circuit_startDate_idx').on(table.workspaceId, table.circuit, table.startDate),
    index('TestResult_workspaceId_launchId_idx').on(table.workspaceId, table.launchId),
  ],
)

/**
 * Cold part of a run: the failure text and the Allure detail. It lives in its
 * own table so the hot run row stays narrow.
 */
export const testResultDetails = pgTable('TestResultDetail', {
  resultId: bigint('resultId', { mode: 'bigint' })
    .primaryKey()
    .references(() => testResults.id, { onDelete: 'cascade' }),
  message: text('message'),
  steps: jsonb('steps').notNull().default(sql`'[]'::jsonb`),
  /**
   * Allure `before`/`after` fixtures: setup and teardown step trees from the
   * containers a result references. Kept apart from `steps` (the test body), so
   * the detail card can show them as separate sections.
   */
  beforeSteps: jsonb('beforeSteps').notNull().default(sql`'[]'::jsonb`),
  afterSteps: jsonb('afterSteps').notNull().default(sql`'[]'::jsonb`),
  attachments: jsonb('attachments').notNull().default(sql`'[]'::jsonb`),
  parameters: jsonb('parameters').notNull().default(sql`'[]'::jsonb`),
  links: jsonb('links').notNull().default(sql`'[]'::jsonb`),
  statusDetails: jsonb('statusDetails'),
})

/** One uploaded `allure-results` archive, as shown on the «История запусков» page. */
export const allureLaunches = pgTable(
  'AllureLaunch',
  {
    /** Allure `launchId`; also `TestResult.launchId` of every run in this launch. */
    id: varchar('id', { length: 128 }).primaryKey(),
    workspaceId: bigint('workspaceId', { mode: 'bigint' })
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    environment: varchar('environment', { length: 120 }).notNull(),
    origin: runOriginEnum('origin').notNull().default('unknown'),
    projectName: varchar('projectName', { length: 200 }).notNull(),
    fileName: varchar('fileName', { length: 255 }),
    archives: integer('archives').notNull().default(1),
    imported: integer('imported').notNull().default(0),
    enriched: integer('enriched').notNull().default(0),
    duplicates: integer('duplicates').notNull().default(0),
    totalResults: integer('totalResults').notNull().default(0),
    attachments: integer('attachments').notNull().default(0),
    catalogCreated: integer('catalogCreated').notNull().default(0),
    warnings: jsonb('warnings').notNull().default(sql`'[]'::jsonb`),
    startedAt: timestamptz('startedAt'),
    finishedAt: timestamptz('finishedAt'),
    createdAt: timestamptz('createdAt').notNull().defaultNow(),
    updatedAt: timestamptz('updatedAt').notNull().$onUpdate(() => new Date()),
  },
  (table) => [index('AllureLaunch_workspaceId_createdAt_idx').on(table.workspaceId, table.createdAt)],
)

export type Workspace = typeof workspaces.$inferSelect
export type Period = typeof periods.$inferSelect
export type Report = typeof reports.$inferSelect
export type ReportSchedule = typeof reportSchedules.$inferSelect
export type AutomatedTest = typeof automatedTests.$inferSelect
export type AutomatedTestEnvironment = typeof automatedTestEnvironments.$inferSelect
export type TestResult = typeof testResults.$inferSelect
export type TestResultDetail = typeof testResultDetails.$inferSelect
export type AllureLaunch = typeof allureLaunches.$inferSelect

export type NewWorkspace = typeof workspaces.$inferInsert
export type NewPeriod = typeof periods.$inferInsert
export type NewReport = typeof reports.$inferInsert
export type NewReportSchedule = typeof reportSchedules.$inferInsert
export type NewAutomatedTest = typeof automatedTests.$inferInsert
export type NewAutomatedTestEnvironment = typeof automatedTestEnvironments.$inferInsert
export type NewTestResult = typeof testResults.$inferInsert
export type NewTestResultDetail = typeof testResultDetails.$inferInsert
export type NewAllureLaunch = typeof allureLaunches.$inferInsert

export type TestResultUpdate = Partial<Omit<NewTestResult, 'id' | 'workspaceId' | 'createdAt'>>
export type AutomatedTestUpdate = Partial<Omit<NewAutomatedTest, 'id' | 'workspaceId' | 'createdAt'>>
